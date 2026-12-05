<?php

namespace App\Models;

use CodeIgniter\Model;

class JadwalPesertaModel extends Model
{
    protected $table         = 'jadwal_peserta';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'jadwal_id', 'id_pengajuan', 'npm', 'nama_lengkap', 'blok', 'bagian', 'status_pengajuan'];
    protected $useTimestamps = false;
}
