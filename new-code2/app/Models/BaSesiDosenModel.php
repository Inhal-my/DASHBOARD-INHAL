<?php

namespace App\Models;

use CodeIgniter\Model;

class BaSesiDosenModel extends Model
{
    protected $table         = 'ba_sesi_dosen';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'ba_id', 'jadwal_id', 'nama', 'nama_key', 'urutan'];
    protected $useTimestamps = false;
}
