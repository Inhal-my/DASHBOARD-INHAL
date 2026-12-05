<?php

namespace App\Libraries;

class BaRepairService
{
    private $db;

    public function __construct()
    {
        $this->db = db_connect();
    }

    public function findings(array $filter): array
    {
        $bagian          = trim((string) ($filter['bagian'] ?? ''));
        $blok            = trim((string) ($filter['blok'] ?? ''));
        $q               = nama_key($filter['q'] ?? '');
        $includeArchived = ! empty($filter['includeArchived']);

        $baRows   = $this->db->table('berita_acara')->orderBy('tanggal_pelaksanaan', 'ASC')->get()->getResultArray();
        $sesiRows = $this->db->table('berita_acara_sesi')->orderBy('urutan', 'ASC')->get()->getResultArray();
        $jadwal   = [];
        foreach ($this->db->table('jadwal_pelaksanaan')->get()->getResultArray() as $r) {
            $jadwal[$r['jadwal_id']] = $r;
        }
        $baPeserta = [];
        foreach ($this->db->table('berita_acara_peserta')->get()->getResultArray() as $r) {
            $baPeserta[$r['ba_id']][] = $r;
        }
        $sesiByBa   = [];
        $baByJadwal = [];
        foreach ($sesiRows as $r) {
            $sesiByBa[$r['ba_id']][]     = $r;
            $baByJadwal[$r['jadwal_id']] = $r['ba_id'];
        }
        $bpsByBa = [];
        foreach ($this->db->table('ba_peserta_sesi')->get()->getResultArray() as $r) {
            $bpsByBa[$r['ba_id']] = ($bpsByBa[$r['ba_id']] ?? 0) + (int) $r['hadir'];
        }

        $accByKey = $this->accByKey();
        $groups   = [];
        foreach ($baRows as $ba) {
            if (! $includeArchived && ! empty($ba['archived_at'])) {
                continue;
            }
            if ($bagian !== '' && $ba['bagian'] !== $bagian) {
                continue;
            }
            if ($blok !== '' && $ba['blok'] !== $blok) {
                continue;
            }
            if ($q !== '' && strpos(nama_key($ba['nama_kegiatan'] . ' ' . $ba['bagian'] . ' ' . $ba['blok']), $q) === false) {
                continue;
            }
            $key                     = ($ba['kegiatan_key'] ?? '') !== '' ? $ba['kegiatan_key'] : kegiatan_key($ba['bagian'], $ba['blok'], $ba['nama_kegiatan']);
            $groups[$key]['bagian']  = $ba['bagian'];
            $groups[$key]['blok']    = $ba['blok'];
            $groups[$key]['nama']    = $ba['nama_kegiatan'];
            $groups[$key]['ba'][]    = $ba;
        }
        foreach ($accByKey as $key => $info) {
            if (! isset($groups[$key])) {
                $groups[$key]       = $info;
                $groups[$key]['ba'] = [];
            }
        }

        $out = [];
        foreach ($groups as $key => $g) {
            $acc = (int) ($accByKey[$key]['accCount'] ?? 0);
            foreach ($g['ba'] as $ba) {
                $linked = $sesiByBa[$ba['ba_id']] ?? [];
                if (empty($ba['file_path'])) {
                    $out[] = $this->finding('draft', $ba['ba_id'], $key, $g, 'BA belum punya file yang diunggah.', 'Lengkapi dokumen BA.');
                }
                if ($linked === []) {
                    $out[] = $this->finding('sesi', $ba['ba_id'], $key, $g, 'BA belum terhubung ke sesi jadwal; realisasi dihitung 1 sesi.', 'Tautkan sesi jadwal.', ['jadwalIds' => []]);
                }
                foreach ($linked as $s) {
                    $j = $jadwal[$s['jadwal_id']] ?? null;
                    if (! $j) {
                        $out[] = $this->finding('sesi', $ba['ba_id'], $key, $g, 'Sesi ' . $s['jadwal_id'] . ' menunjuk jadwal yang hilang.', 'Perbaiki tautan sesi.', ['jadwalIds' => array_column($linked, 'jadwal_id')]);
                        continue;
                    }
                    $count = $this->db->table('jadwal_peserta')->where('jadwal_id', $s['jadwal_id'])->countAllResults();
                    if ((int) $s['peserta_count'] !== $count) {
                        $out[] = $this->finding('pesertaSesi', $ba['ba_id'], $key, $g, 'Jumlah peserta sesi ' . $s['jadwal_id'] . ' tidak sinkron (' . $s['peserta_count'] . ' vs ' . $count . ').', 'Sinkronkan peserta sesi.', ['jadwalId' => $s['jadwal_id']]);
                    }
                    $bpsHadir = $bpsByBa[$ba['ba_id']] ?? 0;
                    if ($count > 0 && $bpsHadir === 0) {
                        $out[] = $this->finding('pesertaSesi', $ba['ba_id'], $key, $g, 'Ceklis kehadiran sesi ' . $s['jadwal_id'] . ' masih kosong.', 'Atur kehadiran peserta sesi.', ['jadwalId' => $s['jadwal_id']]);
                    }
                }
                $rosterCount = count($baPeserta[$ba['ba_id']] ?? []);
                if ($rosterCount === 0) {
                    $out[] = $this->finding('baPenKosong', $ba['ba_id'], $key, $g, 'BA belum punya peserta sama sekali.', 'Tambahkan peserta BA.', []);
                }
                if ($acc > 0 && $rosterCount < $acc) {
                    $out[] = $this->finding('pesertaKurang', $ba['ba_id'], $key, $g, 'Peserta BA (' . $rosterCount . ') kurang dari ACC (' . $acc . ').', 'Tambahkan peserta yang kurang.', ['kurang' => $acc - $rosterCount]);
                }
            }
            if (empty($g['ba']) && $acc > 0) {
                $out[] = $this->finding('tanpaBa', null, $key, $g, 'Kegiatan ACC belum punya BA.', 'Buat BA baru.', ['accCount' => $acc]);
            }
            if ($acc === 0) {
                $out[] = $this->finding('tanpaAcc', null, $key, $g, 'Kegiatan belum punya peserta ACC.', 'Periksa pengajuan.', []);
            }
        }

        return $out;
    }

    public function apply(array $payload, array $session): array
    {
        $action = trim((string) ($payload['action'] ?? ''));
        $baId   = trim((string) ($payload['baId'] ?? ''));

        if ($action === 'link-sesi') {
            return (new BaSesiService())->setSessions($baId, $payload['jadwalIds'] ?? []);
        }
        if ($action === 'add-peserta') {
            return $this->addPeserta($baId, $payload['peserta'] ?? []);
        }
        if ($action === 'remove-peserta') {
            return $this->removePeserta($baId, $payload['npm'] ?? []);
        }

        return ['ok' => false, 'code' => 422, 'errors' => ['action' => 'Aksi tidak didukung.']];
    }

    public function createJadwalFromBa(string $baId, array $payload, array $session): array
    {
        $ba = $this->db->table('berita_acara')->where('ba_id', $baId)->get()->getRowArray();
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'Berita acara tidak ditemukan.'];
        }
        $peserta = [];
        foreach ($this->db->table('berita_acara_peserta')->where('ba_id', $baId)->get()->getResultArray() as $p) {
            $peserta[] = [
                'idPengajuan'     => $p['id_pengajuan'] ?? '',
                'npm'             => $p['npm'],
                'namaLengkap'     => $p['nama_lengkap'],
                'blok'            => $p['blok'],
                'statusPengajuan' => $p['status_pengajuan'],
            ];
        }
        $dosen = array_column($this->db->table('ba_dosen')->where('ba_id', $baId)->orderBy('urutan', 'ASC')->get()->getResultArray(), 'nama');
        if ($dosen === []) {
            $dosen = split_dosen($ba['dosen'] ?? '');
        }

        $body = [
            'bagian'       => $payload['bagian'] ?? $ba['bagian'],
            'blok'         => $payload['blok'] ?? $ba['blok'],
            'namaKegiatan' => $payload['namaKegiatan'] ?? $ba['nama_kegiatan'],
            'tanggal'      => $payload['tanggal'] ?? (substr(trim((string) $ba['tanggal_pelaksanaan']), 0, 10) ?: date('Y-m-d')),
            'jam'          => $payload['jam'] ?? ($ba['jam'] ?? ''),
            'catatan'      => 'Dibuat dari BA ' . $baId,
            'peserta'      => $peserta,
            'dosenList'    => $dosen,
            'override'     => true,
            'alasan'       => 'Buat jadwal dari BA ' . $baId,
        ];
        $created = (new JadwalService())->create($body, $session);
        if (empty($created['ok'])) {
            return $created;
        }
        $jadwalId = $created['data']['jadwalId'];
        $linked   = (new BaSesiService())->setSessions($baId, [$jadwalId]);
        if (empty($linked['ok'])) {
            return $linked;
        }

        return ['ok' => true, 'data' => ['jadwalId' => $jadwalId]];
    }

    private function addPeserta(string $baId, array $peserta): array
    {
        $ba = $this->db->table('berita_acara')->where('ba_id', $baId)->get()->getRowArray();
        if (! $ba) {
            return ['ok' => false, 'code' => 404, 'message' => 'BA tidak ditemukan.'];
        }
        $now = date('Y-m-d H:i:s');
        $this->db->transBegin();
        foreach ($peserta as $p) {
            $npm = trim((string) ($p['npm'] ?? ''));
            if ($npm === '') {
                continue;
            }
            $exists = $this->db->table('berita_acara_peserta')->where(['ba_id' => $baId, 'npm' => $npm])->countAllResults() > 0;
            if (! $exists) {
                $this->db->table('berita_acara_peserta')->insert([
                    'timestamp'        => $now,
                    'ba_id'            => $baId,
                    'id_pengajuan'     => trim((string) ($p['idPengajuan'] ?? '')),
                    'npm'              => $npm,
                    'nama_lengkap'     => trim((string) ($p['namaLengkap'] ?? '')),
                    'blok'             => trim((string) ($p['blok'] ?? $ba['blok'])),
                    'bagian'           => $ba['bagian'],
                    'status_pengajuan' => trim((string) ($p['statusPengajuan'] ?? '')),
                    'hadir'            => ! empty($p['hadir']) ? 1 : 0,
                ]);
            }
        }
        foreach (array_column($this->db->table('berita_acara_sesi')->select('jadwal_id')->where('ba_id', $baId)->get()->getResultArray(), 'jadwal_id') as $jadwalId) {
            foreach ($peserta as $p) {
                $npm = trim((string) ($p['npm'] ?? ''));
                if ($npm === '') {
                    continue;
                }
                if ($this->db->table('ba_peserta_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId, 'npm' => $npm])->countAllResults() === 0) {
                    $this->db->table('ba_peserta_sesi')->insert([
                        'timestamp'  => $now,
                        'ba_id'      => $baId,
                        'jadwal_id'  => $jadwalId,
                        'npm'        => $npm,
                        'hadir'      => ! empty($p['hadir']) ? 1 : 0,
                        'sumber'     => 'manual',
                        'updated_at' => $now,
                    ]);
                }
            }
            $count = $this->db->table('berita_acara_peserta')->where('ba_id', $baId)->countAllResults();
            $this->db->table('berita_acara_sesi')->where(['ba_id' => $baId, 'jadwal_id' => $jadwalId])->update(['peserta_count' => $count, 'updated_at' => $now]);
        }
        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menambah peserta.'];
        }
        $this->db->transCommit();
        audit_log_add('system', 'BA_ADD_PESERTA', $baId, json_encode($peserta));

        return ['ok' => true, 'data' => ['baId' => $baId]];
    }

    private function removePeserta(string $baId, array $npms): array
    {
        $npms = array_values(array_filter(array_map(static fn ($v) => trim((string) $v), $npms)));
        if ($npms === []) {
            return ['ok' => true, 'data' => ['baId' => $baId]];
        }
        $this->db->transBegin();
        $this->db->table('berita_acara_peserta')->where('ba_id', $baId)->whereIn('npm', $npms)->delete();
        $this->db->table('ba_peserta_sesi')->where('ba_id', $baId)->whereIn('npm', $npms)->delete();
        $count = $this->db->table('berita_acara_peserta')->where('ba_id', $baId)->countAllResults();
        $this->db->table('berita_acara_sesi')->where('ba_id', $baId)->update(['peserta_count' => $count, 'updated_at' => date('Y-m-d H:i:s')]);
        if ($this->db->transStatus() === false) {
            $this->db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menghapus peserta.'];
        }
        $this->db->transCommit();
        audit_log_add('system', 'BA_REMOVE_PESERTA', $baId, implode(', ', $npms));

        return ['ok' => true, 'data' => ['baId' => $baId]];
    }

    private function accByKey(): array
    {
        $details   = $this->db->table('detail_kegiatan')->get()->getResultArray();
        $pengajuan = [];
        foreach ($this->db->table('pengajuan')->get()->getResultArray() as $p) {
            $pengajuan[$p['id_pengajuan']] = $p;
        }
        $out = [];
        foreach ($details as $d) {
            $p = $pengajuan[$d['id_pengajuan']] ?? null;
            if (! $p) {
                continue;
            }
            $status = strtoupper(trim((string) ($p['status'] ?? '')));
            if (! in_array($status, ['ACC', 'DITERIMA', 'APPROVED'], true)) {
                continue;
            }
            $jenis = trim((string) ($d['jenis_kegiatan'] ?? ''));
            $label = $jenis;
            if (nama_key($jenis) === 'praktikum' && trim((string) ($d['bagian'] ?? '')) !== '') {
                $label = trim((string) $d['bagian']);
            }
            $nama = trim((string) ($d['pilihan'] ?? ''));
            if (trim((string) ($d['detail'] ?? '')) !== '') {
                $nama .= ' - ' . trim((string) $d['detail']);
            }
            $blok = trim((string) ($p['blok'] ?? ''));
            $key  = kegiatan_key($label, $blok, $nama);
            if (! isset($out[$key])) {
                $out[$key] = ['bagian' => $label, 'blok' => $blok, 'nama' => $nama, 'accCount' => 0];
            }
            $out[$key]['accCount']++;
        }

        return $out;
    }

    private function finding(string $type, ?string $baId, string $key, array $group, string $message, string $saran, array $meta = []): array
    {
        return [
            'type'         => $type,
            'baId'         => $baId,
            'kegiatanKey'  => $key,
            'bagian'       => $group['bagian'] ?? '',
            'blok'         => $group['blok'] ?? '',
            'namaKegiatan' => $group['nama'] ?? '',
            'pesan'        => $message,
            'saran'        => $saran,
            'meta'         => $meta,
        ];
    }
}
