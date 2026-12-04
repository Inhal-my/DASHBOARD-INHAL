import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import migrationSql from '../migrations/2026-12-04-laporan-multisesi.sql?raw';
import { createSession } from '../src/session.js';
import { getLaporanBootstrap } from '../src/read/laporan.js';
import { buildPesertaSesiTemuan } from '../src/read/laporanVerifikasi.js';

function splitStatements(sql) {
  const text = String(sql).split('\n').map((line) => line.replace(/--.*$/, '')).join('\n');
  const out = [];
  let cur = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === "'") quoted = !quoted;
    if (ch === ';' && !quoted) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const statements = splitStatements(migrationSql);

async function simulatePreMigration() {
  await env.DB.batch([
    env.DB.prepare('DROP TABLE IF EXISTS ba_peserta_sesi'),
    env.DB.prepare('ALTER TABLE berita_acara_sesi DROP COLUMN tanggal_snapshot'),
    env.DB.prepare('ALTER TABLE berita_acara_sesi DROP COLUMN jam_snapshot'),
    env.DB.prepare('ALTER TABLE berita_acara_sesi DROP COLUMN dosen_snapshot'),
    env.DB.prepare('ALTER TABLE berita_acara_sesi DROP COLUMN jumlah_peserta_snapshot')
  ]);
}

async function runMigration() {
  for (const stmt of statements) await env.DB.prepare(stmt).run();
}

async function insertJadwal(jadwalId, tanggal, jam, dosen) {
  await env.DB.prepare(
    'INSERT INTO jadwal_pelaksanaan (timestamp,jadwal_id,bagian,blok,nama_kegiatan,kegiatan_key,tanggal,jam,dosen,active) ' +
      "VALUES ('2026-09-10T08:00:00',?1,'SGD','A','SGD 1','sgd|a|sgd 1',?2,?3,?4,1)"
  ).bind(jadwalId, tanggal, jam, dosen).run();
}

async function insertBa(baId, jumlahPeserta, extra = {}) {
  await env.DB.prepare(
    'INSERT INTO berita_acara (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jam,dosen,jumlah_peserta,file_url,sumber,kegiatan_key,legacy_sesi) ' +
      "VALUES ('2026-09-11T08:00:00',?1,'SGD','A','SGD 1','2026-09-20','08:00','dr. Andi',?2,'http://ba','Bagian','sgd|a|sgd 1',?3)"
  ).bind(baId, jumlahPeserta, Number(extra.legacySesi) || 0).run();
}

async function insertBaSesi(baId, jadwalId, urutan) {
  await env.DB.prepare(
    "INSERT INTO berita_acara_sesi (timestamp,ba_id,jadwal_id,urutan) VALUES ('2026-09-11T08:00:00',?1,?2,?3)"
  ).bind(baId, jadwalId, urutan).run();
}

async function insertBaPeserta(baId, npm, nama) {
  await env.DB.prepare(
    'INSERT INTO berita_acara_peserta (timestamp,ba_id,id_pengajuan,npm,nama_lengkap,blok) ' +
      "VALUES ('2026-09-11T08:00:00',?1,?2,?2,?3,'A')"
  ).bind(baId, npm, nama).run();
}

async function token() {
  return createSession(env.DB, { role: 'admin', nama: 'Admin' });
}

async function seedPengajuan() {
  await env.DB.prepare(
    "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status) VALUES ('2026-09-10T08:00:00','INHAL-1','2201010001','Aisyah','A','SGD','ACC')"
  ).run();
  await env.DB.prepare(
    "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) VALUES ('2026-09-10T08:00:00','INHAL-1','SGD','SGD 1','','2026-09-20','')"
  ).run();
}

describe('migrasi laporan multi-sesi', () => {
  it('menyiapkan snapshot sesi dan backfill peserta', async () => {
    await simulatePreMigration();
    await insertJadwal('J-1', '2026-10-01', '08:00', 'dr. Andi');
    await env.DB.prepare(
      "INSERT INTO jadwal_dosen (timestamp,jadwal_id,nama,nama_key) VALUES ('2026-10-01T08:00:00','J-1','dr. Andi','dr. andi')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO jadwal_peserta (timestamp,jadwal_id,npm,nama_lengkap) VALUES ('2026-10-01T08:00:00','J-1','2201010001','Aisyah')"
    ).run();
    await insertBa('BA-MIG-1', '1.0');
    await insertBaSesi('BA-MIG-1', 'J-1', 1);
    await insertBaPeserta('BA-MIG-1', '2201010001', 'Aisyah');

    await runMigration();

    const sesi = await env.DB.prepare(
      'SELECT tanggal_snapshot,jam_snapshot,dosen_snapshot,jumlah_peserta_snapshot FROM berita_acara_sesi WHERE ba_id = ?1'
    ).bind('BA-MIG-1').first();
    expect(sesi.tanggal_snapshot).toBe('2026-10-01');
    expect(sesi.jam_snapshot).toBe('08:00');
    expect(sesi.dosen_snapshot).toBe('dr. Andi');
    expect(sesi.jumlah_peserta_snapshot).toBe(1);

    const peserta = await env.DB.prepare(
      'SELECT npm,status_hadir,sumber FROM ba_peserta_sesi WHERE ba_id = ?1 AND jadwal_id = ?2'
    ).bind('BA-MIG-1', 'J-1').first();
    expect(peserta).toEqual({ npm: '2201010001', status_hadir: 'Belum', sumber: 'backfill' });
  });

  it('backfill tidak menggandakan peserta saat diulang', async () => {
    await simulatePreMigration();
    await insertBa('BA-MIG-2', '1');
    await insertBaSesi('BA-MIG-2', 'J-2', 1);
    await insertBaPeserta('BA-MIG-2', '2201010002', 'Budi');

    await runMigration();
    const backfill = statements.find((s) => s.includes('INSERT OR IGNORE INTO ba_peserta_sesi'));
    expect(backfill).toBeTruthy();
    await env.DB.prepare(backfill).run();

    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM ba_peserta_sesi WHERE ba_id = ?1').bind('BA-MIG-2').first();
    expect(rows.n).toBe(1);
  });
});

describe('laporan multi-sesi', () => {
  it('mengirim rincian tiap sesi beserta temuan peserta', async () => {
    await seedPengajuan();
    await insertBa('BA-SESI-2', '2');
    await insertJadwal('J-1', '2026-09-20', '08:00', 'dr. Andi');
    await insertJadwal('J-2', '2026-09-21', '10:00', 'dr. Budi');
    await env.DB.prepare(
      "INSERT INTO jadwal_dosen (timestamp,jadwal_id,nama,nama_key) VALUES ('2026-09-10T08:00:00','J-1','dr. Andi','dr. andi')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO jadwal_dosen (timestamp,jadwal_id,nama,nama_key) VALUES ('2026-09-10T08:00:00','J-2','dr. Budi','dr. budi')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO jadwal_peserta (timestamp,jadwal_id,npm,nama_lengkap) VALUES ('2026-09-10T08:00:00','J-1','2201010001','Aisyah')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO jadwal_peserta (timestamp,jadwal_id,npm,nama_lengkap) VALUES ('2026-09-10T08:00:00','J-2','2201010001','Aisyah')"
    ).run();
    await insertBaSesi('BA-SESI-2', 'J-1', 1);
    await insertBaSesi('BA-SESI-2', 'J-2', 2);
    await insertBaPeserta('BA-SESI-2', '2201010001', 'Aisyah');
    await insertBaPeserta('BA-SESI-2', '2201010002', 'Budi');

    const data = await getLaporanBootstrap(env.DB, { token: await token() });
    const ba = data.beritaAcara.find((x) => x['BA ID'] === 'BA-SESI-2');
    expect(ba.sesi).toHaveLength(2);
    expect(ba.sesi[0].tanggal).toBe('2026-09-20');
    expect(ba.sesi[1].jam).toBe('10:00');
    expect(ba.sesi[0].peserta).toHaveLength(2);
    expect(ba.sesi[0].pesertaJadwalCount).toBe(1);
    expect(ba.pesertaSesiTemuan).toHaveLength(2);
    expect(ba.pesertaSesiTemuan.every((t) => t.jenis === 'Peserta tidak cocok')).toBe(true);
  });

  it('menandai BA tanpa sesi sebagai sesi virtual tanpa temuan peserta', async () => {
    await seedPengajuan();
    await insertBa('BA-VIRTUAL-1', '1');
    await insertBaPeserta('BA-VIRTUAL-1', '2201010001', 'Aisyah');

    const data = await getLaporanBootstrap(env.DB, { token: await token() });
    const ba = data.beritaAcara.find((x) => x['BA ID'] === 'BA-VIRTUAL-1');
    expect(ba.sesi).toHaveLength(1);
    expect(ba.sesi[0].virtual).toBe(true);
    expect(ba.sesi[0].peserta).toHaveLength(1);
    expect(ba.pesertaSesiTemuan).toEqual([]);
  });

});

describe('buildPesertaSesiTemuan', () => {
  it('menandai sesi tanpa peserta jadwal dan peserta tidak cocok', () => {
    const temuan = buildPesertaSesiTemuan([{
      'BA ID': 'BA-X',
      sesi: [
        { jadwalId: 'J-1', virtual: false, source: 'jadwal', pesertaBaCount: 2, pesertaJadwalCount: 0 },
        { jadwalId: 'J-2', virtual: false, source: 'jadwal', pesertaBaCount: 2, pesertaJadwalCount: 3 },
        { jadwalId: '', virtual: true, source: 'ba', pesertaBaCount: 1, pesertaJadwalCount: 0 },
        { jadwalId: 'J-3', virtual: false, source: 'hilang', pesertaBaCount: 1, pesertaJadwalCount: 0 }
      ]
    }]);
    expect(temuan).toHaveLength(2);
    expect(temuan[0].jenis).toBe('Sesi tanpa peserta');
    expect(temuan[1].jenis).toBe('Peserta tidak cocok');
  });

  it('tidak menandai sesi yang pesertanya cocok', () => {
    const temuan = buildPesertaSesiTemuan([{
      'BA ID': 'BA-Y',
      sesi: [{ jadwalId: 'J-1', virtual: false, source: 'jadwal', pesertaBaCount: 2, pesertaJadwalCount: 2 }]
    }]);
    expect(temuan).toEqual([]);
  });
});
