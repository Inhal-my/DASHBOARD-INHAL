<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

class BackfillLegacyBaSessions extends Migration
{
    public function up()
    {
        $now  = date('Y-m-d H:i:s');
        $rows = $this->db->query(<<<'SQL'
SELECT ba.*
FROM berita_acara ba
LEFT JOIN berita_acara_sesi s ON s.ba_id = ba.ba_id
WHERE s.ba_id IS NULL AND ba.jadwal_id = ''
SQL)->getResultArray();

        foreach ($rows as $row) {
            $baId     = (string) $row['ba_id'];
            $jadwalId = 'JDW-LEGACY-' . $baId;
            $tanggal  = $row['tanggal_pelaksanaan'] ?: null;
            $jam      = (string) ($row['jam'] ?? '');
            $dosen    = trim((string) ($row['dosen'] ?? ''));
            $nama     = (string) ($row['nama_kegiatan'] ?? '');
            $key      = kegiatan_key($row['bagian'] ?? '', $row['blok'] ?? '', $nama);

            $peserta = $this->db->table('berita_acara_peserta')
                ->where('ba_id', $baId)
                ->get()
                ->getResultArray();

            $this->db->table('jadwal_pelaksanaan')->insert([
                'timestamp'      => $row['timestamp'] ?: $now,
                'jadwal_id'      => $jadwalId,
                'bagian'         => (string) ($row['bagian'] ?? ''),
                'blok'           => (string) ($row['blok'] ?? ''),
                'nama_kegiatan'  => $nama,
                'kegiatan_key'   => $key,
                'tanggal'        => $tanggal ?: substr((string) ($row['timestamp'] ?? ''), 0, 10) ?: date('Y-m-d'),
                'jam'            => $jam,
                'dosen'          => $dosen,
                'catatan'        => $row['catatan'] ?? null,
                'active'         => 1,
                'created_by'     => 'migration',
                'updated_at'     => $now,
            ]);

            $this->db->table('berita_acara_sesi')->insert([
                'timestamp'       => $now,
                'ba_id'           => $baId,
                'jadwal_id'       => $jadwalId,
                'kegiatan_key'    => $key,
                'tanggal'         => $tanggal,
                'jam'             => $jam,
                'dosen_snapshot'  => $dosen,
                'peserta_count'   => count($peserta),
                'sumber'          => 'legacy',
                'urutan'          => 0,
                'created_at'      => $now,
                'updated_at'      => $now,
            ]);

            $names = split_dosen($dosen);
            if ($names !== []) {
                $sesiDosen = [];
                foreach ($names as $i => $namaDosen) {
                    $sesiDosen[] = [
                        'timestamp' => $now,
                        'ba_id'     => $baId,
                        'jadwal_id' => $jadwalId,
                        'nama'      => $namaDosen,
                        'nama_key'  => nama_key($namaDosen),
                        'urutan'    => $i,
                    ];
                }
                $this->db->table('ba_sesi_dosen')->insertBatch($sesiDosen);

                $exists = $this->db->table('ba_dosen')
                    ->where('ba_id', $baId)
                    ->get()
                    ->getResultArray();
                $seen = [];
                foreach ($exists as $e) {
                    $seen[$e['nama_key']] = true;
                }
                $baDosen = [];
                foreach ($names as $i => $namaDosen) {
                    $nk = nama_key($namaDosen);
                    if (isset($seen[$nk])) {
                        continue;
                    }
                    $seen[$nk]  = true;
                    $baDosen[]  = [
                        'timestamp' => $now,
                        'ba_id'     => $baId,
                        'nama'      => $namaDosen,
                        'nama_key'  => $nk,
                        'urutan'    => $i,
                    ];
                }
                if ($baDosen !== []) {
                    $this->db->table('ba_dosen')->insertBatch($baDosen);
                }
            }

            $pesertaRows = [];
            foreach ($peserta as $p) {
                $pesertaRows[] = [
                    'timestamp' => $now,
                    'ba_id'     => $baId,
                    'jadwal_id' => $jadwalId,
                    'npm'       => (string) ($p['npm'] ?? ''),
                    'hadir'     => 1,
                    'sumber'    => 'legacy',
                    'updated_at'=> $now,
                ];
            }
            if ($pesertaRows !== []) {
                $this->db->table('ba_peserta_sesi')->insertBatch($pesertaRows);
            }

            $this->db->table('berita_acara')->where('ba_id', $baId)->update([
                'jadwal_id'     => $jadwalId,
                'kegiatan_key'  => $key,
                'label'         => (string) ($row['label'] ?? '') !== '' ? $row['label'] : $nama,
                'legacy_sesi'   => 1,
                'legacy_reason' => 'Backfill otomatis dari BA lama',
                'legacy_at'     => $now,
                'legacy_by'     => 'migration',
                'updated_at'    => $now,
            ]);
        }
    }

    public function down()
    {
        $this->db->table('ba_peserta_sesi')->like('jadwal_id', 'JDW-LEGACY-')->delete();
        $this->db->table('ba_sesi_dosen')->like('jadwal_id', 'JDW-LEGACY-')->delete();
        $this->db->query("DELETE FROM ba_dosen WHERE ba_id IN (SELECT ba_id FROM berita_acara WHERE jadwal_id LIKE 'JDW-LEGACY-%')");
        $this->db->table('jadwal_pelaksanaan')->like('jadwal_id', 'JDW-LEGACY-')->delete();
        $this->db->table('berita_acara')->like('jadwal_id', 'JDW-LEGACY-')->update([
            'jadwal_id'     => '',
            'legacy_sesi'   => 0,
            'legacy_reason' => null,
            'legacy_at'     => null,
            'legacy_by'     => '',
        ]);
    }
}
