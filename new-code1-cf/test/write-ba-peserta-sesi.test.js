import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createSession } from '../src/session.js';
import { saveJadwalPelaksanaan } from '../src/write/jadwal.js';
import { saveBeritaAcaraBagian, setBaPesertaSesi } from '../src/write/beritaAcara.js';

async function bagianCtx() {
  return { token: await createSession(env.DB, { role: 'bagian', nama: 'Bagian', kategoris: ['SGD'] }), env: {} };
}

async function adminCtx() {
  const payload = { role: 'admin', nama: 'Admin' };
  return { token: await createSession(env.DB, payload), session: payload, env: {} };
}

async function seedPeserta(id, npm, nama) {
  await env.DB.prepare(
    "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status) VALUES ('2026-09-10T08:00:00',?1,?2,?3,'A','SGD','ACC')"
  ).bind(id, npm, nama).run();
  await env.DB.prepare(
    "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) VALUES ('2026-09-10T08:00:00',?1,'SGD','SGD 1','','2026-09-20','')"
  ).bind(id).run();
}

function pesertaOf(id, npm, nama) {
  return { idPengajuan: id, npm: npm, namaLengkap: nama, blok: 'A', statusPengajuan: 'ACC' };
}

const AISYAH = ['INHAL-1', '2201010001', 'Aisyah'];
const BUDI = ['INHAL-2', '2201010002', 'Budi'];

async function makeBa(peserta) {
  await seedPeserta(...AISYAH);
  await seedPeserta(...BUDI);
  const ctx = await bagianCtx();
  const jadwalId = (await saveJadwalPelaksanaan(env.DB, {
    bagian: 'SGD', blok: 'A', namaKegiatan: 'SGD 1', tanggal: '2026-09-20', jam: '09:00',
    dosen: 'dr. Andi', catatan: '', peserta: peserta
  }, 'SGD', ctx)).jadwalId;
  const res = await saveBeritaAcaraBagian(env.DB, {
    bagian: 'SGD', blok: 'A', namaKegiatan: 'SGD 1', tanggalPelaksanaan: '2026-09-20',
    jam: '09:00', dosen: 'dr. Andi', catatan: '', jadwalIds: [jadwalId],
    peserta: peserta
  }, 'SGD', ctx);
  expect(res.success).toBe(true);
  return { baId: res.baId, jadwalId: jadwalId };
}

describe('setBaPesertaSesi', () => {
  it('mengisi status kehadiran dan menyinkronkan jadwal_peserta', async () => {
    const { baId, jadwalId } = await makeBa([pesertaOf(...AISYAH), pesertaOf(...BUDI)]);

    const seeded = await env.DB.prepare(
      'SELECT npm,status_hadir,sumber FROM ba_peserta_sesi WHERE ba_id = ?1 ORDER BY npm'
    ).bind(baId).all();
    expect((seeded.results || []).length).toBe(2);
    expect((seeded.results || []).every((r) => r.status_hadir === 'Belum' && r.sumber === 'backfill')).toBe(true);

    const res = await setBaPesertaSesi(env.DB, baId, {
      sessions: [{ jadwalId: jadwalId, peserta: [{ npm: '2201010001', statusHadir: 'Hadir' }] }]
    }, await adminCtx());
    expect(res.success).toBe(true);

    const sesi = await env.DB.prepare(
      "SELECT npm,status_hadir,sumber FROM ba_peserta_sesi WHERE ba_id = ?1 AND npm <> '' ORDER BY npm"
    ).bind(baId).all();
    expect(sesi.results).toEqual([{ npm: '2201010001', status_hadir: 'Hadir', sumber: 'manual' }]);

    const marker = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ba_peserta_sesi WHERE ba_id = ?1 AND npm = '' AND sumber = 'manual'"
    ).bind(baId).first();
    expect(marker.n).toBe(1);

    const jadwal = await env.DB.prepare('SELECT npm FROM jadwal_peserta WHERE jadwal_id = ?1').bind(jadwalId).all();
    expect((jadwal.results || []).map((r) => r.npm)).toEqual(['2201010001']);

    const snap = await env.DB.prepare(
      'SELECT jumlah_peserta_snapshot FROM berita_acara_sesi WHERE ba_id = ?1 AND jadwal_id = ?2'
    ).bind(baId, jadwalId).first();
    expect(snap.jumlah_peserta_snapshot).toBe(1);
  });

  it('menolak peserta di luar roster BA', async () => {
    const { baId, jadwalId } = await makeBa([pesertaOf(...AISYAH)]);
    const res = await setBaPesertaSesi(env.DB, baId, {
      sessions: [{ jadwalId: jadwalId, peserta: [{ npm: '9999999999', statusHadir: 'Hadir' }] }]
    }, await adminCtx());
    expect(res.success).toBe(false);
    expect(res.message).toContain('bukan peserta BA');
  });

  it('menolak selain admin', async () => {
    const { baId, jadwalId } = await makeBa([pesertaOf(...AISYAH)]);
    await expect(setBaPesertaSesi(env.DB, baId, {
      sessions: [{ jadwalId: jadwalId, peserta: [] }]
    }, await bagianCtx())).rejects.toThrow('Sesi tidak valid');
  });
});

