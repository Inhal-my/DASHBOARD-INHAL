<?php

namespace App\Libraries;

class LaporanService
{
    private $db;

    public function __construct()
    {
        $this->db = db_connect();
    }

    public function extras(): array
    {
        $sesiByBa     = [];
        $baIdByJadwal = [];
        foreach ($this->db->table('berita_acara_sesi')->orderBy('urutan', 'ASC')->get()->getResultArray() as $s) {
            $sesiByBa[$s['ba_id']][] = [
                'jadwalId'      => $s['jadwal_id'],
                'tanggal'       => $s['tanggal'],
                'jam'           => $s['jam'],
                'dosenSnapshot' => $s['dosen_snapshot'],
                'pesertaCount'  => (int) $s['peserta_count'],
                'sumber'        => $s['sumber'],
            ];
            $baIdByJadwal[$s['jadwal_id']] = $s['ba_id'];
        }

        return [
            'jadwal'        => (new JadwalService())->list([]),
            'perbaikan'     => (new BaRepairService())->findings([]),
            'baSesi'        => $sesiByBa,
            'baIdByJadwal'  => $baIdByJadwal,
        ];
    }
}
