<?php

namespace App\Models;

use CodeIgniter\Model;

class BaDosenModel extends Model
{
    protected $table         = 'ba_dosen';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'ba_id', 'nama', 'nama_key', 'urutan'];
    protected $useTimestamps = false;
}
