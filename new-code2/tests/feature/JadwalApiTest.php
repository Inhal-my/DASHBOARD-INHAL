<?php

namespace Tests\Feature;

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

class JadwalApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;

    private string $bagian;

    private array $sessionData;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bagian  = 'Bagian Test ' . bin2hex(random_bytes(3));
        $this->sessionData = [
            'auth' => [
                'role'      => 'bagian',
                'nama'      => 'Dosen A',
                'kategori'  => $this->bagian,
                'kategoris' => [$this->bagian],
            ],
        ];
    }

    protected function tearDown(): void
    {
        db_connect()->table('jadwal_pelaksanaan')->where('bagian', $this->bagian)->delete();
        parent::tearDown();
    }

    public function testCreateAndListJadwal(): void
    {
        $payload = [
            'namaKegiatan' => 'Ujian Proposal',
            'blok'         => 'Blok 1',
            'tanggal'      => '2026-12-10',
            'jam'          => '09:00',
            'dosenList'    => ['Dr. A', 'Dr. B'],
            'peserta'      => [['npm' => '001', 'namaLengkap' => 'Mhs 1', 'blok' => 'Blok 1']],
        ];
        $res = $this->withSession($this->sessionData)->withBodyFormat('json')->post('api/jadwal', $payload);
        $res->assertStatus(200);
        $body = json_decode($res->getJSON(), true);
        $this->assertTrue($body['ok']);
        $this->assertStringStartsWith('JDW-', $body['data']['jadwalId']);

        $list = $this->withSession($this->sessionData)->get('api/jadwal');
        $list->assertStatus(200);
        $data = json_decode($list->getJSON(), true)['data'];
        $this->assertCount(1, $data);
        $this->assertCount(2, $data[0]['dosenList']);
        $this->assertCount(1, $data[0]['peserta']);
    }
}
