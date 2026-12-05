<?php

namespace App\Libraries;

class BagianBaService
{
    public function storeValidated(array $session, array $scope, array $input, array $validPeserta, $file): array
    {
        $db          = db_connect();
        $now         = date('Y-m-d H:i:s');
        $bagianLabel = $scope['subBagian'] !== '' ? $scope['subBagian'] : $scope['kategori'];
        $blok        = trim((string) ($input['blok'] ?? ''));
        $namaKeg     = trim((string) ($input['namaKegiatan'] ?? ''));
        $tanggal     = substr(trim((string) ($input['tanggalPelaksanaan'] ?? '')), 0, 10);
        $key         = kegiatan_key($bagianLabel, $blok, $namaKeg);
        $baId        = inhal_id('BA');
        $dosenList   = $this->parseList($input['dosenList'] ?? ($input['dosen'] ?? []));
        $jadwalIds   = $this->parseList($input['jadwalIds'] ?? []);
        $override    = ! empty($input['override']);
        $alasan      = trim((string) ($input['alasan'] ?? ''));

        // Duplicate rule: same kegiatan + tanggal + bagian, unless override.
        $dup = $db->table('berita_acara')
            ->where('bagian', $bagianLabel)
            ->where('blok', $blok)
            ->where('nama_kegiatan', $namaKeg)
            ->where('tanggal_pelaksanaan', $tanggal)
            ->get()->getRowArray();
        if ($dup && ! $override) {
            return ['ok' => false, 'code' => 409, 'message' => 'BA untuk kegiatan dan tanggal ini sudah ada (' . $dup['ba_id'] . '). Kirim override + alasan bila memang terpisah.', 'allowOverride' => true];
        }

        $saved = ['file_name' => null, 'file_path' => null];
        if ($file && $file->isValid()) {
            $upload = (new UploadService())->store('ba', $baId, $file);
            if (empty($upload['ok'])) {
                return ['ok' => false, 'code' => 400, 'message' => $upload['message']];
            }
            $saved = ['file_name' => $upload['file_name'], 'file_path' => $upload['path']];
        }

        $db->transBegin();
        $db->table('berita_acara')->insert([
            'timestamp'           => $now,
            'ba_id'               => $baId,
            'bagian'              => $bagianLabel,
            'blok'                => $blok,
            'nama_kegiatan'       => $namaKeg,
            'kegiatan_key'        => $key,
            'label'               => trim((string) ($input['label'] ?? '')),
            'tanggal_pelaksanaan' => $tanggal,
            'jam'                 => trim((string) ($input['jam'] ?? '')),
            'jumlah_peserta'      => count($validPeserta),
            'file_name'           => $saved['file_name'],
            'file_path'           => $saved['file_path'],
            'catatan'             => trim((string) ($input['catatan'] ?? '')),
            'sumber'              => 'Bagian',
            'dosen'               => implode(', ', $dosenList),
            'revision'            => 1,
            'updated_at'          => $now,
        ]);

        // Roster with checklist + id_pengajuan.
        foreach ($validPeserta as $p) {
            $db->table('berita_acara_peserta')->insert([
                'timestamp'        => $now,
                'ba_id'            => $baId,
                'id_pengajuan'     => trim((string) ($p['idPengajuan'] ?? '')),
                'npm'              => trim((string) ($p['npm'] ?? '')),
                'nama_lengkap'     => trim((string) ($p['namaLengkap'] ?? '')),
                'blok'             => trim((string) ($p['blok'] ?? '')),
                'bagian'           => $bagianLabel,
                'status_pengajuan' => trim((string) ($p['statusPengajuan'] ?? '')),
                'hadir'            => ! empty($p['hadir']) ? 1 : 0,
            ]);
        }

        // Dosen rows.
        foreach ($dosenList as $i => $name) {
            $db->table('ba_dosen')->insert([
                'timestamp' => $now, 'ba_id' => $baId, 'nama' => $name, 'nama_key' => nama_key($name), 'urutan' => $i,
            ]);
        }

        if ($db->transStatus() === false) {
            $db->transRollback();
            return ['ok' => false, 'code' => 500, 'message' => 'Gagal menyimpan BA.'];
        }
        $db->transCommit();

        if ($jadwalIds !== []) {
            $result = (new BaSesiService())->setSessions($baId, $jadwalIds);
            if (empty($result['ok'])) {
                return $result;
            }
        }

        $actor = trim((string) ($session['email'] ?? '')) !== '' ? (string) $session['email'] : (string) ($session['nama'] ?? 'bagian');
        audit_log_add($actor, 'BA_CREATE', $baId, $namaKeg);
        if ($dup && $override) {
            audit_log_add($actor, 'BA_RULE_OVERRIDE', $baId, 'ba_duplicate', 'override: ' . $alasan);
        }

        return ['ok' => true, 'data' => ['baId' => $baId, 'message' => 'Berita acara berhasil diunggah.']];
    }

    private function parseList($value): array
    {
        if (is_string($value)) {
            $decoded = json_decode($value, true);
            $value   = is_array($decoded) ? $decoded : preg_split('/[,;&\n]+/', $value);
        }
        if (! is_array($value)) {
            return [];
        }
        $out = [];
        foreach ($value as $item) {
            if (is_array($item)) {
                $item = $item['nama'] ?? $item['npm'] ?? '';
            }
            foreach (split_dosen($item) as $name) {
                $out[nama_key($name)] = $name;
            }
        }

        return array_values($out);
    }
}
