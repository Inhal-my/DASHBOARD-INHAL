<?php

namespace Tests\Feature;

use App\Database\Migrations\BackfillLegacyBaSessions;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;

class BackfillMigrationTest extends CIUnitTestCase
{
    use DatabaseTestTrait;

    protected $migrate = false;

    private string $baId;

    private string $jadwalId;

    private string $npmA;

    private string $npmB;

    protected function setUp(): void
    {
        parent::setUp();
        $suffix         = strtoupper(bin2hex(random_bytes(3)));
        $this->baId     = 'BA-BACKFILL-' . $suffix;
        $this->jadwalId = 'JDW-LEGACY-' . $this->baId;
        $this->npmA     = 'NPM-BF-A-' . $suffix;
        $this->npmB     = 'NPM-BF-B-' . $suffix;
        $now            = date('Y-m-d H:i:s');
        $db             = db_connect();

        $db->table('berita_acara')->insert([
            'timestamp'           => $now,
            'ba_id'               => $this->baId,
            'bagian'              => 'Ujian',
            'blok'                => 'Blok Backfill',
            'nama_kegiatan'       => 'Ujian Backfill ' . $suffix,
            'tanggal_pelaksanaan' => '2026-12-10',
            'jumlah_peserta'      => 2,
            'sumber'              => 'Bagian',
            'dosen'               => 'Dr. Alpha, Dr. Beta',
            'jadwal_id'           => '',
        ]);
        $db->table('berita_acara_peserta')->insert([
            'timestamp'   => $now,
            'ba_id'       => $this->baId,
            'npm'         => $this->npmA,
            'nama_lengkap'=> 'Peserta A',
            'blok'        => 'Blok Backfill',
            'bagian'      => 'Ujian',
        ]);
        $db->table('berita_acara_peserta')->insert([
            'timestamp'   => $now,
            'ba_id'       => $this->baId,
            'npm'         => $this->npmB,
            'nama_lengkap'=> 'Peserta B',
            'blok'        => 'Blok Backfill',
            'bagian'      => 'Ujian',
        ]);
    }

    protected function tearDown(): void
    {
        $db = db_connect();
        $db->table('berita_acara')->where('ba_id', $this->baId)->delete();
        $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->delete();
        $db->table('ba_sesi_dosen')->where('ba_id', $this->baId)->delete();
        $db->table('ba_dosen')->where('ba_id', $this->baId)->delete();
        $db->table('ba_peserta_sesi')->where('ba_id', $this->baId)->delete();
        parent::tearDown();
    }

    public function testBackfillCreatesOneLegacySessionAndIsIdempotent(): void
    {
        require_once APPPATH . 'Database/Migrations/2026_12_05_000004_BackfillLegacyBaSessions.php';
        $migration = new BackfillLegacyBaSessions();
        $migration->up();

        $db = db_connect();
        $this->assertSame(1, $db->table('berita_acara_sesi')->where('ba_id', $this->baId)->countAllResults());
        $this->assertSame(1, $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->countAllResults());
        $this->assertSame(2, $db->table('ba_peserta_sesi')->where('ba_id', $this->baId)->countAllResults());
        $this->assertSame(2, $db->table('ba_dosen')->where('ba_id', $this->baId)->countAllResults());

        $sesi = $db->table('berita_acara_sesi')->where('ba_id', $this->baId)->get()->getRowArray();
        $this->assertSame('legacy', $sesi['sumber']);
        $this->assertSame(2, (int) $sesi['peserta_count']);

        $migration->up();

        $this->assertSame(1, $db->table('berita_acara_sesi')->where('ba_id', $this->baId)->countAllResults());
        $this->assertSame(1, $db->table('jadwal_pelaksanaan')->where('jadwal_id', $this->jadwalId)->countAllResults());
        $this->assertSame(0, $db->table('berita_acara_sesi')->groupBy('ba_id')->having('COUNT(*) >', 1)->countAllResults());
    }
}
