<?php

namespace Tests\Feature;

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

class BagianBaTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;

    private string $suffix;

    private string $namaKegiatan;

    private string $idPengajuan;

    private string $npm;

    private string $jadwalId;

    private array $bagianSession;

    protected function setUp(): void
    {
        parent::setUp();
        $this->suffix       = strtoupper(bin2hex(random_bytes(3)));
        $this->namaKegiatan = 'Ujian Test ' . $this->suffix;
        $this->idPengajuan  = 'INHAL-BA-' . $this->suffix;
        $this->npm          = '9' . substr((string) hrtime(true), -8);
        $this->jadwalId     = 'JDW-BA-' . $this->suffix;
        $this->bagianSession = [
            'auth' => [
                'role'      => 'bagian',
                'nama'      => 'Bagian A',
                'kategori'  => 'Ujian',
                'kategoris' => ['Ujian'],
            ],
        ];

        $now = date('Y-m-d H:i:s');
        $db  = db_connect();
        $db->table('pengajuan')->insert([
            'id_pengajuan'  => $this->idPengajuan,
            'timestamp'     => $now,
            'npm'           => $this->npm,
            'nama_lengkap'  => 'Mahasiswa BA',
            'email'         => $this->npm . '@inhal.test',
            'no_hp_wa'      => '08123456789',
            'blok'          => 'Blok 1',
            'jenis_kegiatan'=> 'Ujian',
            'status'        => 'ACC',
        ]);
        $pengajuanId = $db->insertID();
        $db->table('detail_kegiatan')->insert([
            'pengajuan_id'        => $pengajuanId,
            'id_pengajuan'        => $this->idPengajuan,
            'timestamp'           => $now,
            'jenis_kegiatan'      => 'Ujian',
            'pilihan'             => $this->namaKegiatan,
            'detail'              => '',
            'tanggal_pelaksanaan' => '2026-12-10',
            'bagian'              => 'Ujian',
        ]);
        $db->table('jadwal_pelaksanaan')->insert([
            'timestamp'     => $now,
            'jadwal_id'     => $this->jadwalId,
            'bagian'        => 'Ujian',
            'blok'          => 'Blok 1',
            'nama_kegiatan' => $this->namaKegiatan,
            'kegiatan_key'  => kegiatan_key('Ujian', 'Blok 1', $this->namaKegiatan),
            'tanggal'       => '2026-12-10',
            'jam'           => '09:00',
            'dosen'         => 'Dr. A, Dr. B',
            'active'        => 1,
            'created_by'    => 'test',
            'updated_at'    => $now,
        ]);
        $db->table('jadwal_peserta')->insert([
            'timestamp'        => $now,
            'jadwal_id'        => $this->jadwalId,
            'npm'              => $this->npm,
            'nama_lengkap'     => 'Mahasiswa BA',
            'blok'             => 'Blok 1',
            'bagian'           => 'Ujian',
            'status_pengajuan' => 'ACC',
        ]);
        foreach (['Dr. A', 'Dr. B'] as $i => $nama) {
            $db->table('jadwal_dosen')->insert([
                'timestamp' => $now,
                'jadwal_id' => $this->jadwalId,
                'nama'      => $nama,
                'nama_key'  => nama_key($nama),
                'urutan'    => $i,
            ]);
        }
    }

    protected function tearDown(): void
    {
        $db = db_connect();
        $db->table('berita_acara')->where('nama_kegiatan', $this->namaKegiatan)->delete();
        $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->delete();
        $db->table('pengajuan')->where('id_pengajuan', $this->idPengajuan)->delete();
        parent::tearDown();
    }

    public function testBootstrapIncludesJadwalAndDosenOptions(): void
    {
        $res = $this->withSession($this->bagianSession)->get('api/bagian/bootstrap');
        $res->assertStatus(200);
        $body = json_decode($res->getJSON(), true)['data'];
        $this->assertArrayHasKey('jadwal', $body);
        $this->assertArrayHasKey('dosenOptions', $body);
    }

    public function testStoreWithAttendanceAndSession(): void
    {
        $res = $this->withSession($this->bagianSession)->post('api/bagian/ba', [
            'namaKegiatan'       => $this->namaKegiatan,
            'blok'               => 'Blok 1',
            'tanggalPelaksanaan' => '2026-12-10',
            'jam'                => '09:00',
            'peserta'            => json_encode([['idPengajuan' => $this->idPengajuan, 'hadir' => true]]),
            'dosenList'          => json_encode(['Dr. A', 'Dr. B']),
            'jadwalIds'          => json_encode([$this->jadwalId]),
        ]);
        $res->assertStatus(200);
        $body = json_decode($res->getJSON(), true);
        $this->assertTrue($body['ok']);
        $baId = $body['data']['baId'];
        $this->assertStringStartsWith('BA-', $baId);

        $this->seeInDatabase('berita_acara_peserta', ['ba_id' => $baId, 'npm' => $this->npm, 'hadir' => 1]);
        $this->seeInDatabase('berita_acara_sesi', ['ba_id' => $baId, 'jadwal_id' => $this->jadwalId]);
        $this->seeInDatabase('ba_dosen', ['ba_id' => $baId, 'nama' => 'Dr. B']);
    }
}
