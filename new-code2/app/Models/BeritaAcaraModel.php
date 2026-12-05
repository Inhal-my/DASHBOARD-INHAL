<?php

namespace App\Models;

use CodeIgniter\Model;

class BeritaAcaraModel extends Model
{
    protected $table            = 'berita_acara';
    protected $primaryKey       = 'id';
    protected $useAutoIncrement = true;
    protected $returnType       = 'array';
    protected $useSoftDeletes   = false;
    protected $allowedFields    = [
        'timestamp', 'ba_id', 'bagian', 'blok', 'nama_kegiatan', 'kegiatan_key', 'label',
        'tanggal_pelaksanaan', 'jam', 'dosen', 'jumlah_peserta', 'file_name', 'file_path',
        'catatan', 'sumber', 'revision', 'updated_at', 'archived_at', 'archived_by',
        'archive_reason', 'merged_into', 'legacy_sesi', 'legacy_reason', 'legacy_at', 'legacy_by',
    ];

    public function findByDuplikatKey($bagian, $blok, $namaKegiatan, $tanggal): ?array
    {
        return $this->where('bagian', $bagian)
            ->where('blok', $blok)
            ->where('nama_kegiatan', $namaKegiatan)
            ->where('tanggal_pelaksanaan', $tanggal)
            ->first();
    }
}
