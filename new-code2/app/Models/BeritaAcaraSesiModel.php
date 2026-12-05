<?php

namespace App\Models;

use CodeIgniter\Model;

class BeritaAcaraSesiModel extends Model
{
    protected $table         = 'berita_acara_sesi';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'ba_id', 'jadwal_id', 'kegiatan_key', 'tanggal', 'jam', 'dosen_snapshot', 'peserta_count', 'sumber', 'urutan', 'created_at', 'updated_at'];
    protected $useTimestamps = false;
}
