<?php

namespace App\Models;

use CodeIgniter\Model;

class IdSequenceModel extends Model
{
    protected $table         = 'id_sequence';
    protected $primaryKey    = 'scope';
    protected $returnType    = 'array';
    protected $allowedFields = ['scope', 'last_number'];
    protected $useTimestamps = false;
}
