<?php

namespace App\Models;

use CodeIgniter\Model;

class JadwalDosenModel extends Model
{
    protected $table         = 'jadwal_dosen';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'jadwal_id', 'nama', 'nama_key', 'urutan'];
    protected $useTimestamps = false;
}
