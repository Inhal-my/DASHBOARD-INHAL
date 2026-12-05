<?php

namespace App\Libraries;

class JadwalService
{
    private $db;

    public function __construct()
    {
        $this->db = db_connect();
    }

    public function list(array $filter): array
    {
        $builder = $this->db->table('jadwal_pelaksanaan')->where('active', 1);
        if (! empty($filter['bagian'])) {
            $builder->where('bagian', $filter['bagian']);
        }
        if (! empty($filter['blok'])) {
            $builder->where('blok', $filter['blok']);
        }
        if (! empty($filter['from'])) {
            $builder->where('tanggal >=', $filter['from']);
        }
        if (! empty($filter['to'])) {
            $builder->where('tanggal <=', $filter['to']);
        }

        $rows = $builder->orderBy('tanggal', 'ASC')->orderBy('jam', 'ASC')->orderBy('jadwal_id', 'ASC')->get()->getResultArray();
        $ids  = array_column($rows, 'jadwal_id');
        $pesertaMap = [];
        $dosenMap   = [];

        if ($ids !== []) {
            foreach ($this->db->table('jadwal_peserta')->whereIn('jadwal_id', $ids)->orderBy('nama_lengkap', 'ASC')->get()->getResultArray() as $row) {
                $pesertaMap[$row['jadwal_id']][] = [
                    'idPengajuan'     => $row['id_pengajuan'],
                    'npm'             => $row['npm'],
                    'namaLengkap'     => $row['nama_lengkap'],
                    'blok'            => $row['blok'],
                    'statusPengajuan' => $row['status_pengajuan'],
                ];
            }
            foreach ($this->db->table('jadwal_dosen')->whereIn('jadwal_id', $ids)->orderBy('urutan', 'ASC')->get()->getResultArray() as $row) {
                $dosenMap[$row['jadwal_id']][] = $row['nama'];
            }
        }

        $out = [];
        foreach ($rows as $row) {
            $out[] = [
                'jadwalId'     => $row['jadwal_id'],
                'bagian'       => $row['bagian'],
                'blok'         => $row['blok'],
                'namaKegiatan' => $row['nama_kegiatan'],
                'kegiatanKey'  => $row['kegiatan_key'],
                'tanggal'      => $row['tanggal'],
                'jam'          => $row['jam'],
                'catatan'      => $row['catatan'],
                'peserta'      => $pesertaMap[$row['jadwal_id']] ?? [],
                'dosenList'    => $dosenMap[$row['jadwal_id']] ?? [],
            ];
        }

        return $out;
    }

    public function create(array $payload, array $session): array
    {
        $errors = $this->validatePayload($payload);
        if ($errors !== []) {
            return ['ok' => false, 'code' => 422, 'errors' => $errors];
        }

        $bagian  = trim((string) $payload['bagian']);
        $nama    = trim((string) $payload['namaKegiatan']);
        $blok    = trim((string) ($payload['blok'] ?? ''));
        $tanggal = substr(trim((string) $payload['tanggal']), 0, 10);
        $jam     = trim((string) ($payload['jam'] ?? ''));
        $key     = kegiatan_key($bagian, $blok, $nama);
        $peserta = $this->normalizePeserta($payload['peserta'] ?? []);
        $dosen   = $this->normalizeDosen($payload['dosenList'] ?? []);
        $actor   = $this->actor($session);

        $duplicate = $this->findDuplicate($key, $tanggal, $jam, array_column($peserta, 'npm'));
        if ($duplicate !== null && empty($payload['override'])) {
            return [
                'ok'      => false,
                'code'    => 409,
                'message' => 'Jadwal serupa sudah ada (' . $duplicate . '). Isi override dan alasan bila memang jadwal terpisah.',
            ];
        }

        $this->db->transBegin();
        $jadwalId = $this->nextId();
        $now      = date('Y-m-d H:i:s');

        $this->db->table('jadwal_pelaksanaan')->insert([
            'timestamp'     => $now,
            'jadwal_id'     => $jadwalId,
            'bagian'        => $bagian,
            'blok'          => $blok,
            'nama_kegiatan' => $nama,
            'kegiatan_key'  => $key,
            'tanggal'       => $tanggal,
            'jam'           => $jam,
            'dosen'         => implode(', ', array_column($dosen, 'nama')),
            'catatan'       => trim((string) ($payload['catatan'] ?? '')),
            'active'        => 1,
            'created_by'    => $actor,
            'updated_at'    => $now,
        ]);
        $this->replacePeserta($jadwalId, $peserta);
        $this->replaceDosen($jadwalId, $dosen);

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menyimpan jadwal.'];
        }
        $this->db->transCommit();

        audit_log_add($actor, 'JADWAL_CREATE', $jadwalId, $nama . ' | ' . $tanggal . ' ' . $jam);
        if ($duplicate !== null) {
            audit_log_add($actor, 'BA_RULE_OVERRIDE', $jadwalId, 'jadwal_duplicate', 'override: ' . trim((string) ($payload['alasan'] ?? '')));
        }

        return ['ok' => true, 'data' => ['jadwalId' => $jadwalId]];
    }

    public function update(string $jadwalId, array $payload, array $session): array
    {
        $row = $this->db->table('jadwal_pelaksanaan')->where('jadwal_id', $jadwalId)->get()->getRowArray();
        if (! $row) {
            return ['ok' => false, 'code' => 404, 'message' => 'Jadwal tidak ditemukan.'];
        }
        if ((int) $row['active'] !== 1) {
            return ['ok' => false, 'code' => 409, 'message' => 'Jadwal sudah dibatalkan.'];
        }

        $errors = $this->validatePayload($payload);
        if ($errors !== []) {
            return ['ok' => false, 'code' => 422, 'errors' => $errors];
        }

        $bagian  = trim((string) $payload['bagian']);
        $nama    = trim((string) $payload['namaKegiatan']);
        $blok    = trim((string) ($payload['blok'] ?? ''));
        $tanggal = substr(trim((string) $payload['tanggal']), 0, 10);
        $jam     = trim((string) ($payload['jam'] ?? ''));
        $key     = kegiatan_key($bagian, $blok, $nama);
        $peserta = $this->normalizePeserta($payload['peserta'] ?? []);
        $dosen   = $this->normalizeDosen($payload['dosenList'] ?? []);
        $actor   = $this->actor($session);

        $duplicate = $this->findDuplicate($key, $tanggal, $jam, array_column($peserta, 'npm'), $jadwalId);
        if ($duplicate !== null && empty($payload['override'])) {
            return ['ok' => false, 'code' => 409, 'message' => 'Jadwal serupa sudah ada (' . $duplicate . ').'];
        }

        $this->db->transBegin();
        $this->db->table('jadwal_pelaksanaan')->where('jadwal_id', $jadwalId)->update([
            'bagian'        => $bagian,
            'blok'          => $blok,
            'nama_kegiatan' => $nama,
            'kegiatan_key'  => $key,
            'tanggal'       => $tanggal,
            'jam'           => $jam,
            'dosen'         => implode(', ', array_column($dosen, 'nama')),
            'catatan'       => trim((string) ($payload['catatan'] ?? '')),
            'updated_at'    => date('Y-m-d H:i:s'),
        ]);
        $this->replacePeserta($jadwalId, $peserta);
        $this->replaceDosen($jadwalId, $dosen);

        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal memperbarui jadwal.'];
        }
        $this->db->transCommit();

        audit_log_add($actor, 'JADWAL_UPDATE', $jadwalId, $nama . ' | ' . $tanggal . ' ' . $jam);
        if ($duplicate !== null) {
            audit_log_add($actor, 'BA_RULE_OVERRIDE', $jadwalId, 'jadwal_duplicate', 'override: ' . trim((string) ($payload['alasan'] ?? '')));
        }

        return ['ok' => true, 'data' => ['jadwalId' => $jadwalId]];
    }

    public function cancel(string $jadwalId, array $session): array
    {
        $row = $this->db->table('jadwal_pelaksanaan')->where('jadwal_id', $jadwalId)->get()->getRowArray();
        if (! $row) {
            return ['ok' => false, 'code' => 404, 'message' => 'Jadwal tidak ditemukan.'];
        }
        $this->db->table('jadwal_pelaksanaan')->where('jadwal_id', $jadwalId)->update([
            'active'     => 0,
            'updated_at' => date('Y-m-d H:i:s'),
        ]);
        audit_log_add($this->actor($session), 'JADWAL_CANCEL', $jadwalId, (string) $row['nama_kegiatan']);

        return ['ok' => true, 'data' => ['jadwalId' => $jadwalId]];
    }

    private function validatePayload(array $payload): array
    {
        $errors = [];
        if (trim((string) ($payload['bagian'] ?? '')) === '') {
            $errors['bagian'] = 'Bagian wajib diisi.';
        }
        if (trim((string) ($payload['namaKegiatan'] ?? '')) === '') {
            $errors['namaKegiatan'] = 'Nama kegiatan wajib diisi.';
        }
        $tanggal = trim((string) ($payload['tanggal'] ?? ''));
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $tanggal)) {
            $errors['tanggal'] = 'Tanggal harus berformat YYYY-MM-DD.';
        }

        return $errors;
    }

    private function normalizePeserta(array $peserta): array
    {
        $out = [];
        foreach ($peserta as $item) {
            if (! is_array($item)) {
                continue;
            }
            $npm = trim((string) ($item['npm'] ?? ''));
            if ($npm === '' || isset($out[$npm])) {
                continue;
            }
            $out[$npm] = [
                'idPengajuan'     => trim((string) ($item['idPengajuan'] ?? '')),
                'npm'             => $npm,
                'namaLengkap'     => trim((string) ($item['namaLengkap'] ?? '')),
                'blok'            => trim((string) ($item['blok'] ?? '')),
                'statusPengajuan' => trim((string) ($item['statusPengajuan'] ?? '')),
            ];
        }

        return array_values($out);
    }

    private function normalizeDosen(array $dosenList): array
    {
        $out = [];
        foreach ($dosenList as $value) {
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

    private function replacePeserta(string $jadwalId, array $peserta): void
    {
        $this->db->table('jadwal_peserta')->where('jadwal_id', $jadwalId)->delete();

        // Drop per-session attendance for participants no longer in the jadwal.
        $npms    = array_column($peserta, 'npm');
        $builder = $this->db->table('ba_peserta_sesi')->where('jadwal_id', $jadwalId);
        if ($npms !== []) {
            $builder->whereNotIn('npm', $npms);
        }
        $builder->delete();

        $now = date('Y-m-d H:i:s');
        foreach ($peserta as $item) {
            $this->db->table('jadwal_peserta')->insert([
                'timestamp'        => $now,
                'jadwal_id'        => $jadwalId,
                'id_pengajuan'     => $item['idPengajuan'],
                'npm'              => $item['npm'],
                'nama_lengkap'     => $item['namaLengkap'],
                'blok'             => $item['blok'],
                'bagian'           => '',
                'status_pengajuan' => $item['statusPengajuan'],
            ]);
        }
    }

    private function replaceDosen(string $jadwalId, array $dosen): void
    {
        $this->db->table('jadwal_dosen')->where('jadwal_id', $jadwalId)->delete();
        $now = date('Y-m-d H:i:s');
        foreach ($dosen as $i => $item) {
            $this->db->table('jadwal_dosen')->insert([
                'timestamp' => $now,
                'jadwal_id' => $jadwalId,
                'nama'      => $item['nama'],
                'nama_key'  => $item['nama_key'],
                'urutan'    => $i,
            ]);
        }
    }

    private function findDuplicate(string $key, string $tanggal, string $jam, array $npms, ?string $excludeId = null): ?string
    {
        $builder = $this->db->table('jadwal_pelaksanaan')
            ->where('active', 1)
            ->where('kegiatan_key', $key)
            ->where('tanggal', $tanggal);
        if ($jam !== '') {
            $builder->where('jam', $jam);
        }
        if ($excludeId !== null) {
            $builder->where('jadwal_id !=', $excludeId);
        }

        $candidates = $builder->get()->getResultArray();
        if ($candidates === []) {
            return null;
        }
        if ($npms === []) {
            return $candidates[0]['jadwal_id'];
        }

        $candidateIds = array_column($candidates, 'jadwal_id');
        $existing     = $this->db->table('jadwal_peserta')->select('jadwal_id, npm')->whereIn('jadwal_id', $candidateIds)->get()->getResultArray();
        $byJadwal     = [];
        foreach ($existing as $row) {
            $byJadwal[$row['jadwal_id']][$row['npm']] = true;
        }
        foreach ($candidateIds as $id) {
            $have = $byJadwal[$id] ?? [];
            if (array_intersect($npms, array_keys($have)) !== []) {
                return $id;
            }
        }

        return null;
    }

    private function nextId(): string
    {
        $year  = date('Y');
        $scope = 'jadwal-' . $year;

        if ($this->db->table('id_sequence')->where('scope', $scope)->countAllResults() === 0) {
            $this->db->table('id_sequence')->insert(['scope' => $scope, 'last_number' => 0]);
        }
        $row  = $this->db->query('SELECT last_number FROM id_sequence WHERE scope = ? FOR UPDATE', [$scope])->getRow();
        $next = ((int) $row->last_number) + 1;
        $this->db->table('id_sequence')->where('scope', $scope)->update(['last_number' => $next]);

        return 'JDW-' . $year . '-' . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }

    private function actor(array $session): string
    {
        return trim((string) ($session['email'] ?? '')) !== ''
            ? (string) $session['email']
            : (string) ($session['nama'] ?? 'system');
    }
}
