<?php

namespace App\Libraries;

class BaSesiService
{
    private $db;

    public function __construct()
    {
        $this->db = db_connect();
    }

    public function sessions(string $baId): array
    {
        $rows = $this->db->table('berita_acara_sesi')->where('ba_id', $baId)->orderBy('urutan', 'ASC')->get()->getResultArray();
        $out  = [];
        foreach ($rows as $row) {
            $jadwal = $this->jadwal($row['jadwal_id']);
            $dosen  = $this->db->table('ba_sesi_dosen')->where(['ba_id' => $baId, 'jadwal_id' => $row['jadwal_id']])->orderBy('urutan', 'ASC')->get()->getResultArray();
            $out[]  = [
                'jadwalId'      => $row['jadwal_id'],
                'baId'          => $baId,
                'kegiatanKey'   => $row['kegiatan_key'],
                'tanggal'       => $row['tanggal'],
                'jam'           => $row['jam'],
                'dosenSnapshot' => $row['dosen_snapshot'],
                'pesertaCount'  => (int) $row['peserta_count'],
                'sumber'        => $row['sumber'],
                'urutan'        => (int) $row['urutan'],
                'dosenList'     => array_map(static fn ($d) => $d['nama'], $dosen),
                'bagian'        => $jadwal['bagian'] ?? null,
                'blok'          => $jadwal['blok'] ?? null,
                'namaKegiatan'  => $jadwal['nama_kegiatan'] ?? null,
                'active'        => isset($jadwal['active']) ? (int) $jadwal['active'] : null,
            ];
        }

        return $out;
    }

    public function setSessions(string $baId, array $jadwalIds): array
    {
        $ba = $this->ba($baId);
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'Berita acara tidak ditemukan.'];
        }
        if (! empty($ba['archived_at'])) {
            return ['ok' => false, 'code' => 423, 'message' => 'Berita acara sudah diarsipkan.'];
        }

        $ids = $this->normalizeIds($jadwalIds);
        foreach ($ids as $jadwalId) {
            $jadwal = $this->jadwal($jadwalId);
            if (! $jadwal || (int) $jadwal['active'] !== 1) {
                return ['ok' => false, 'code' => 409, 'message' => 'Jadwal tidak aktif: ' . $jadwalId];
            }
            if (($ba['kegiatan_key'] ?? '') !== '' && $jadwal['kegiatan_key'] !== '' && $ba['kegiatan_key'] !== $jadwal['kegiatan_key']) {
                return ['ok' => false, 'code' => 422, 'message' => 'Jadwal ' . $jadwalId . ' berbeda kegiatan dengan BA.'];
            }
            $linked = $this->db->table('berita_acara_sesi')->where('jadwal_id', $jadwalId)->get()->getRowArray();
            if ($linked && $linked['ba_id'] !== $baId) {
                return ['ok' => false, 'code' => 409, 'message' => 'Jadwal ' . $jadwalId . ' sudah terhubung ke BA lain.'];
            }
        }

        $existing = $this->db->table('berita_acara_sesi')->select('jadwal_id')->where('ba_id', $baId)->get()->getResultArray();
        $remove   = array_diff(array_column($existing, 'jadwal_id'), $ids);

        $this->db->transBegin();
        foreach ($remove as $jadwalId) {
            $this->db->table('berita_acara_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->delete();
            $this->db->table('ba_peserta_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->delete();
            $this->db->table('ba_sesi_dosen')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->delete();
        }

        $now = date('Y-m-d H:i:s');
        foreach ($ids as $i => $jadwalId) {
            $jadwal = $this->jadwal($jadwalId);
            $link   = $this->db->table('berita_acara_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->get()->getRowArray();
            if ($link) {
                $this->db->table('berita_acara_sesi')->where('id', $link['id'])->update(['urutan' => $i, 'updated_at' => $now]);
            } else {
                $count = $this->db->table('jadwal_peserta')->where('jadwal_id', $jadwalId)->countAllResults();
                $this->db->table('berita_acara_sesi')->insert([
                    'timestamp'      => $now,
                    'ba_id'          => $baId,
                    'jadwal_id'      => $jadwalId,
                    'kegiatan_key'   => $jadwal['kegiatan_key'],
                    'tanggal'        => $jadwal['tanggal'],
                    'jam'            => $jadwal['jam'],
                    'dosen_snapshot' => $jadwal['dosen'],
                    'peserta_count'  => $count,
                    'sumber'         => 'manual',
                    'urutan'         => $i,
                    'created_at'     => $now,
                    'updated_at'     => $now,
                ]);
            }
            $this->syncAttendance($baId, $jadwalId);
            $this->seedDosenFromJadwal($baId, $jadwalId);
        }

        $first = $ids[0] ?? '';
        $this->db->table('berita_acara')->where('ba_id', $baId)->update(['jadwal_id' => $first, 'updated_at' => $now]);

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menyimpan sesi BA.'];
        }
        $this->db->transCommit();
        $this->rebuildBaDosen($baId);
        audit_log_add('system', 'BA_SET_SESI', $baId, implode(', ', $ids));

        return ['ok' => true, 'data' => $this->sessions($baId)];
    }

    public function setDosen(string $baId, array $sessions): array
    {
        $ba = $this->ba($baId);
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'Berita acara tidak ditemukan.'];
        }
        $linked = array_column($this->db->table('berita_acara_sesi')->select('jadwal_id')->where('ba_id', $baId)->get()->getResultArray(), 'jadwal_id');

        $now = date('Y-m-d H:i:s');
        $this->db->transBegin();
        foreach ($sessions as $item) {
            $jadwalId = trim((string) ($item['jadwalId'] ?? ''));
            if (! in_array($jadwalId, $linked, true)) {
                $this->db->transRollback();
                return ['ok' => false, 'code' => 422, 'message' => 'Sesi bukan milik BA: ' . $jadwalId];
            }
            $this->db->table('ba_sesi_dosen')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->delete();
            $names = [];
            foreach ($this->normalizeDosen($item['dosenList'] ?? []) as $i => $dosen) {
                $names[] = $dosen['nama'];
                $this->db->table('ba_sesi_dosen')->insert([
                    'timestamp' => $now,
                    'ba_id'     => $baId,
                    'jadwal_id' => $jadwalId,
                    'nama'      => $dosen['nama'],
                    'nama_key'  => $dosen['nama_key'],
                    'urutan'    => $i,
                ]);
            }
            $this->db->table('berita_acara_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->update([
                'dosen_snapshot' => implode(', ', $names),
                'updated_at'     => $now,
            ]);
        }

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menyimpan dosen sesi.'];
        }
        $this->db->transCommit();
        $this->rebuildBaDosen($baId);
        audit_log_add('system', 'BA_SET_DOSEN_SESI', $baId, json_encode($sessions));

        return ['ok' => true, 'data' => $this->sessions($baId)];
    }

    public function setPeserta(string $baId, array $sessions): array
    {
        $ba = $this->ba($baId);
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'Berita acara tidak ditemukan.'];
        }
        $linked = array_column($this->db->table('berita_acara_sesi')->select('jadwal_id')->where('ba_id', $baId)->get()->getResultArray(), 'jadwal_id');
        $roster = [];
        foreach ($this->db->table('berita_acara_peserta')->where('ba_id', $baId)->get()->getResultArray() as $row) {
            $roster[$row['npm']] = true;
        }

        $now = date('Y-m-d H:i:s');
        $this->db->transBegin();
        foreach ($sessions as $item) {
            $jadwalId = trim((string) ($item['jadwalId'] ?? ''));
            if (! in_array($jadwalId, $linked, true)) {
                $this->db->transRollback();
                return ['ok' => false, 'code' => 422, 'message' => 'Sesi bukan milik BA: ' . $jadwalId];
            }
            foreach ($item['peserta'] ?? [] as $p) {
                $npm = trim((string) ($p['npm'] ?? ''));
                if ($npm === '' || ! isset($roster[$npm])) {
                    continue;
                }
                $hadir = ! empty($p['hadir']) ? 1 : 0;
                $row   = $this->db->table('ba_peserta_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId, 'npm' => $npm])->get()->getRowArray();
                if ($row) {
                    $this->db->table('ba_peserta_sesi')->where('id', $row['id'])->update(['hadir' => $hadir, 'sumber' => 'manual', 'updated_at' => $now]);
                } else {
                    $this->db->table('ba_peserta_sesi')->insert([
                        'timestamp'  => $now,
                        'ba_id'      => $baId,
                        'jadwal_id'  => $jadwalId,
                        'npm'        => $npm,
                        'hadir'      => $hadir,
                        'sumber'     => 'manual',
                        'updated_at' => $now,
                    ]);
                }
            }
        }

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menyimpan peserta sesi.'];
        }
        $this->db->transCommit();
        audit_log_add('system', 'BA_SET_PESERTA_SESI', $baId, json_encode($sessions));

        return ['ok' => true, 'data' => $this->sessions($baId)];
    }

    public function lengkapi(string $baId, array $payload): array
    {
        $ba = $this->ba($baId);
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'Berita acara tidak ditemukan.'];
        }
        if (! empty($ba['archived_at'])) {
            return ['ok' => false, 'code' => 423, 'message' => 'Berita acara sudah diarsipkan.'];
        }

        $now    = date('Y-m-d H:i:s');
        $update = ['updated_at' => $now];
        foreach (['tanggal_pelaksanaan', 'jam', 'catatan'] as $field) {
            if (array_key_exists($field, $payload)) {
                $update[$field] = trim((string) $payload[$field]);
            }
        }

        $this->db->transBegin();
        if (isset($payload['dosenList'])) {
            $names = $this->normalizeDosen($payload['dosenList']);
            $this->db->table('ba_dosen')->where('ba_id', $baId)->delete();
            foreach ($names as $i => $dosen) {
                $this->db->table('ba_dosen')->insert([
                    'timestamp' => $now,
                    'ba_id'     => $baId,
                    'nama'      => $dosen['nama'],
                    'nama_key'  => $dosen['nama_key'],
                    'urutan'    => $i,
                ]);
            }
            $update['dosen'] = implode(', ', array_column($names, 'nama'));
        }
        foreach ($payload['peserta'] ?? [] as $p) {
            $npm = trim((string) ($p['npm'] ?? ''));
            if ($npm === '') {
                continue;
            }
            $this->db->table('berita_acara_peserta')->where(['ba_id' => $baId, 'npm' => $npm])->update([
                'hadir' => ! empty($p['hadir']) ? 1 : 0,
            ]);
        }
        $update['revision'] = ((int) ($ba['revision'] ?? 1)) + 1;
        $this->db->table('berita_acara')->where('ba_id', $baId)->update($update);

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal melengkapi BA.'];
        }
        $this->db->transCommit();
        audit_log_add('system', 'BA_LENGKAPI', $baId, 'revision ' . $update['revision']);

        return ['ok' => true, 'data' => ['baId' => $baId]];
    }

    private function ba(string $baId): ?array
    {
        return $this->db->table('berita_acara')->where('ba_id', $baId)->get()->getRowArray();
    }

    private function jadwal(string $jadwalId): ?array
    {
        return $this->db->table('jadwal_pelaksanaan')->where('jadwal_id', $jadwalId)->get()->getRowArray();
    }

    private function normalizeIds(array $ids): array
    {
        $out = [];
        foreach ($ids as $id) {
            $id = trim((string) $id);
            if ($id !== '' && ! in_array($id, $out, true)) {
                $out[] = $id;
            }
        }

        return $out;
    }

    private function normalizeDosen(array $list): array
    {
        $out = [];
        foreach ($list as $value) {
            if (is_array($value)) {
                $value = $value['nama'] ?? '';
            }
            foreach (split_dosen($value) as $name) {
                $key = nama_key($name);
                if (! isset($out[$key])) {
                    $out[$key] = ['nama' => $name, 'nama_key' => $key];
                }
            }
        }

        return array_values($out);
    }

    private function syncAttendance(string $baId, string $jadwalId): void
    {
        $now = date('Y-m-d H:i:s');
        foreach ($this->db->table('jadwal_peserta')->where('jadwal_id', $jadwalId)->get()->getResultArray() as $p) {
            $exists = $this->db->table('ba_peserta_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId, 'npm' => $p['npm']])->countAllResults() > 0;
            if (! $exists) {
                $this->db->table('ba_peserta_sesi')->insert([
                    'timestamp'  => $now,
                    'ba_id'      => $baId,
                    'jadwal_id'  => $jadwalId,
                    'npm'        => $p['npm'],
                    'hadir'      => 0,
                    'sumber'     => 'sync',
                    'updated_at' => $now,
                ]);
            }
        }
    }

    private function seedDosenFromJadwal(string $baId, string $jadwalId): void
    {
        $has = $this->db->table('ba_sesi_dosen')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->countAllResults() > 0;
        if ($has) {
            return;
        }
        $now = date('Y-m-d H:i:s');
        foreach ($this->db->table('jadwal_dosen')->where('jadwal_id', $jadwalId)->orderBy('urutan', 'ASC')->get()->getResultArray() as $d) {
            $this->db->table('ba_sesi_dosen')->insert([
                'timestamp' => $now,
                'ba_id'     => $baId,
                'jadwal_id' => $jadwalId,
                'nama'      => $d['nama'],
                'nama_key'  => $d['nama_key'],
                'urutan'    => $d['urutan'],
            ]);
        }
    }

    private function rebuildBaDosen(string $baId): void
    {
        $rows = $this->db->table('ba_sesi_dosen')->where('ba_id', $baId)->orderBy('urutan', 'ASC')->get()->getResultArray();
        if ($rows === []) {
            return;
        }
        $now   = date('Y-m-d H:i:s');
        $names = [];
        $this->db->table('ba_dosen')->where('ba_id', $baId)->delete();
        foreach ($rows as $i => $row) {
            $key = $row['nama_key'];
            if (isset($names[$key])) {
                continue;
            }
            $names[$key] = $row['nama'];
            $this->db->table('ba_dosen')->insert([
                'timestamp' => $now,
                'ba_id'     => $baId,
                'nama'      => $row['nama'],
                'nama_key'  => $key,
                'urutan'    => $i,
            ]);
        }
        $this->db->table('berita_acara')->where('ba_id', $baId)->update([
            'dosen'      => implode(', ', $names),
            'updated_at' => $now,
        ]);
    }
}
