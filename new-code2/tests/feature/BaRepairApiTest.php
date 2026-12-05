<?php

namespace Tests\Feature;

use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

class BaRepairApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;

    private string $suffix;

    private string $baA;

    private string $baB;

    private string $namaA;

    private string $namaB;

    private string $namaC;

    private string $jadwalId;

    /** @var string[] */
    private array $idPengajuan = [];

    private array $adminSession = ['auth' => ['role' => 'admin', 'nama' => 'Admin']];

    protected function setUp(): void
    {
        parent::setUp();
        $this->suffix    = strtoupper(bin2hex(random_bytes(3)));
        $this->baA       = 'BA-REPAIR-A-' . $this->suffix;
        $this->baB       = 'BA-REPAIR-B-' . $this->suffix;
        $this->namaA     = 'Ujian Repair A ' . $this->suffix;
        $this->namaB     = 'Ujian Repair B ' . $this->suffix;
        $this->namaC     = 'Ujian Repair C ' . $this->suffix;
        $this->jadwalId  = 'JDW-REPAIR-' . $this->suffix;
        $now             = date('Y-m-d H:i:s');
        $db              = db_connect();

        $db->table('berita_acara')->insert([
            'timestamp'           => $now,
            'ba_id'               => $this->baA,
            'bagian'              => 'Ujian',
            'blok'                => 'Blok 1',
            'nama_kegiatan'       => $this->namaA,
            'kegiatan_key'        => kegiatan_key('Ujian', 'Blok 1', $this->namaA),
            'tanggal_pelaksanaan' => '2026-12-11',
            'jumlah_peserta'      => 1,
            'sumber'              => 'Bagian',
        ]);
        $db->table('berita_acara_peserta')->insert([
            'timestamp'        => $now,
            'ba_id'            => $this->baA,
            'npm'              => '001',
            'nama_lengkap'     => 'Mhs Repair',
            'blok'             => 'Blok 1',
            'bagian'           => 'Ujian',
            'status_pengajuan' => 'ACC',
            'hadir'            => 1,
        ]);
        $db->table('berita_acara')->insert([
            'timestamp'           => $now,
            'ba_id'               => $this->baB,
            'bagian'              => 'Ujian',
            'blok'                => 'Blok 2',
            'nama_kegiatan'       => $this->namaB,
            'kegiatan_key'        => kegiatan_key('Ujian', 'Blok 2', $this->namaB),
            'tanggal_pelaksanaan' => '2026-12-12',
            'jumlah_peserta'      => 0,
            'sumber'              => 'Bagian',
        ]);

        $this->seedAcc($this->namaA, 'Blok 1', 2);
        $this->seedAcc($this->namaC, 'Blok 3', 1);

        $db->table('jadwal_pelaksanaan')->insert([
            'timestamp'     => $now,
            'jadwal_id'     => $this->jadwalId,
            'bagian'        => 'Ujian',
            'blok'          => 'Blok 1',
            'nama_kegiatan' => $this->namaA,
            'kegiatan_key'  => kegiatan_key('Ujian', 'Blok 1', $this->namaA),
            'tanggal'       => '2026-12-11',
            'jam'           => '08:00',
            'dosen'         => 'Dr. Repair',
            'active'        => 1,
            'created_by'    => 'test',
            'updated_at'    => $now,
        ]);
    }

    protected function tearDown(): void
    {
        $db = db_connect();
        $db->table('berita_acara')->whereIn('ba_id', [$this->baA, $this->baB])->delete();
        $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->delete();
        if ($this->idPengajuan !== []) {
            $db->table('pengajuan')->whereIn('id_pengajuan', $this->idPengajuan)->delete();
        }
        parent::tearDown();
    }

    public function testFindingsCoverMainCategories(): void
    {
        $res = $this->withSession($this->adminSession)->get('api/laporan/perbaikan');
        $res->assertStatus(200);
        $data  = json_decode($res->getJSON(), true)['data'];
        $types = array_column($data, 'type');

        $this->assertContains('sesi', $types);
        $this->assertContains('tanpaBa', $types);
        $this->assertContains('pesertaKurang', $types);
        $this->assertContains('tanpaAcc', $types);
    }

    public function testBootstrapIncludesExtras(): void
    {
        $res = $this->withSession($this->adminSession)->get('api/laporan/bootstrap');
        $res->assertStatus(200);
        $data = json_decode($res->getJSON(), true)['data'];
        $this->assertArrayHasKey('jadwal', $data);
        $this->assertArrayHasKey('perbaikan', $data);
        $this->assertArrayHasKey('baSesi', $data);
        $this->assertArrayHasKey('baIdByJadwal', $data);
    }

    public function testApplyLinkSesi(): void
    {
        $res = $this->withSession($this->adminSession)->withBodyFormat('json')->post('api/laporan/perbaikan/apply', [
            'action'    => 'link-sesi',
            'baId'      => $this->baA,
            'jadwalIds' => [$this->jadwalId],
        ]);
        $res->assertStatus(200);
        $this->seeInDatabase('berita_acara_sesi', ['ba_id' => $this->baA, 'jadwal_id' => $this->jadwalId]);
    }

    private function seedAcc(string $nama, string $blok, int $count): void
    {
        $now = date('Y-m-d H:i:s');
        $db  = db_connect();
        for ($i = 0; $i < $count; $i++) {
            $id = 'INHAL-REPAIR-' . $this->suffix . '-' . $nama . '-' . $i;
            $id = preg_replace('/[^A-Za-z0-9\-]/', '', $id);
            $db->table('pengajuan')->insert([
                'id_pengajuan'   => $id,
                'timestamp'      => $now,
                'npm'            => 'N' . substr((string) hrtime(true), -7) . $i,
                'nama_lengkap'   => 'Mhs ' . $i,
                'email'          => strtolower($id) . '@inhal.test',
                'no_hp_wa'       => '0812345678' . $i,
                'blok'           => $blok,
                'jenis_kegiatan' => 'Ujian',
                'status'         => 'ACC',
            ]);
            $pengajuanId = $db->insertID();
            $db->table('detail_kegiatan')->insert([
                'pengajuan_id'        => $pengajuanId,
                'id_pengajuan'        => $id,
                'timestamp'           => $now,
                'jenis_kegiatan'      => 'Ujian',
                'pilihan'             => $nama,
                'detail'              => '',
                'tanggal_pelaksanaan' => '2026-12-11',
                'bagian'              => 'Ujian',
            ]);
            $this->idPengajuan[] = $id;
        }
    }
}
