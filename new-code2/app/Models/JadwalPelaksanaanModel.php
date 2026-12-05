<?php

namespace App\Models;

use CodeIgniter\Model;

class JadwalPelaksanaanModel extends Model
{
    protected $table         = 'jadwal_pelaksanaan';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'jadwal_id', 'bagian', 'blok', 'nama_kegiatan', 'kegiatan_key', 'tanggal', 'jam', 'dosen', 'catatan', 'active', 'created_by', 'updated_at'];
    protected $useTimestamps = false;
}
