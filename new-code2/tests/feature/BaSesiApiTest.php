<?php

namespace Tests\Feature;

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

class BaSesiApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;

    private string $baId;

    private string $jadwalId;

    private array $adminSession = ['auth' => ['role' => 'admin', 'nama' => 'Admin']];

    protected function setUp(): void
    {
        parent::setUp();
        $suffix         = strtoupper(bin2hex(random_bytes(3)));
        $this->baId     = 'BA-TEST-' . $suffix;
        $this->jadwalId = 'JDW-TEST-' . $suffix;
        $now            = date('Y-m-d H:i:s');

        $db = db_connect();
        $db->table('berita_acara')->insert([
            'timestamp'           => $now,
            'ba_id'               => $this->baId,
            'bagian'              => 'Ujian',
            'blok'                => 'Blok 1',
            'nama_kegiatan'       => 'Ujian Proposal',
            'tanggal_pelaksanaan' => '2026-12-10',
            'jumlah_peserta'      => 1,
            'sumber'              => 'Bagian',
        ]);
        $db->table('berita_acara_peserta')->insert([
            'timestamp'        => $now,
            'ba_id'            => $this->baId,
            'npm'              => '001',
            'nama_lengkap'     => 'Mhs 1',
            'blok'             => 'Blok 1',
            'bagian'           => 'Ujian',
            'status_pengajuan' => 'ACC',
            'hadir'            => 1,
        ]);
        $db->table('jadwal_pelaksanaan')->insert([
            'timestamp'     => $now,
            'jadwal_id'     => $this->jadwalId,
            'bagian'        => 'Ujian',
            'blok'          => 'Blok 1',
            'nama_kegiatan' => 'Ujian Proposal',
            'kegiatan_key'  => kegiatan_key('Ujian', 'Blok 1', 'Ujian Proposal'),
            'tanggal'       => '2026-12-10',
            'jam'           => '09:00',
            'dosen'         => 'Dr. A',
            'active'        => 1,
            'created_by'    => 'test',
            'updated_at'    => $now,
        ]);
        $db->table('jadwal_peserta')->insert([
            'timestamp'        => $now,
            'jadwal_id'        => $this->jadwalId,
            'npm'              => '001',
            'nama_lengkap'     => 'Mhs 1',
            'blok'             => 'Blok 1',
            'bagian'           => 'Ujian',
            'status_pengajuan' => 'ACC',
        ]);
        $db->table('jadwal_dosen')->insert([
            'timestamp' => $now,
            'jadwal_id' => $this->jadwalId,
            'nama'      => 'Dr. A',
            'nama_key'  => nama_key('Dr. A'),
            'urutan'    => 0,
        ]);
    }

    protected function tearDown(): void
    {
        $db = db_connect();
        $db->table('berita_acara')->where('ba_id', $this->baId)->delete();
        $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->delete();
        parent::tearDown();
    }

    public function testSetSessionsAndAttendance(): void
    {
        $res = $this->withSession($this->adminSession)->withBodyFormat('json')
            ->post('api/laporan/ba/' . $this->baId . '/sesi', ['jadwalIds' => [$this->jadwalId]]);
        $res->assertStatus(200);
        $this->seeInDatabase('berita_acara_sesi', ['ba_id' => $this->baId, 'jadwal_id' => $this->jadwalId]);
        $this->seeInDatabase('ba_peserta_sesi', ['ba_id' => $this->baId, 'jadwal_id' => $this->jadwalId, 'npm' => '001', 'hadir' => 0]);

        $this->withSession($this->adminSession)->withBodyFormat('json')
            ->put('api/laporan/ba/' . $this->baId . '/peserta-sesi', [
                'sessions' => [['jadwalId' => $this->jadwalId, 'peserta' => [['npm' => '001', 'hadir' => true]]]],
            ])
            ->assertStatus(200);
        $this->seeInDatabase('ba_peserta_sesi', ['ba_id' => $this->baId, 'npm' => '001', 'hadir' => 1, 'sumber' => 'manual']);
    }
}
