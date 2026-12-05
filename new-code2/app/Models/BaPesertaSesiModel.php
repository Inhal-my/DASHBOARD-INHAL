<?php

namespace App\Models;

use CodeIgniter\Model;

class BaPesertaSesiModel extends Model
{
    protected $table         = 'ba_peserta_sesi';
    protected $primaryKey    = 'id';
    protected $returnType    = 'array';
    protected $allowedFields = ['timestamp', 'ba_id', 'jadwal_id', 'npm', 'hadir', 'sumber', 'updated_at'];
    protected $useTimestamps = false;
}
