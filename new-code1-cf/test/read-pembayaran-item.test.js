import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createSession } from '../src/session.js';
import { getPembayaranItem } from '../src/read/pembayaranItem.js';
import { getLaporanBootstrap } from '../src/read/laporan.js';

const LINK_A = 'https://drive.google.com/file/d/ABCDEFGHIJKLMNOPQRSTUV/file';
const LINK_OLD = 'https://drive.google.com/file/d/OLDOLDOLDOLDOLDOLDOLDOLD/file';

async function adminCtx() {
  return { token: await createSession(env.DB, { role: 'admin', nama: 'Admin' }), env: {} };
}

async function seedPengajuan(opts) {
  const o = opts || {};
  await env.DB.prepare(
    "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status," +
    'status_pembayaran,link_bukti_bayar,kesesuaian_pembayaran,nominal_dibayar,tanggal_bayar,metode_bayar,' +
    'catatan_verifikasi,verified_at,verified_by,payment_revision,upload_reset_at) ' +
    "VALUES ('2026-09-10T08:00:00',?1,'2201010001','Nama Lama','A','Praktikum','ACC'," +
    '?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)'
  ).bind(
    o.id, o.statusPembayaran || 'valid', o.linkBukti || LINK_A, o.kesesuaian || 'pas',
    o.nominal == null ? 250000 : o.nominal, o.tanggalBayar || '2026-09-11', o.metode || 'Transfer',
    o.catatan || 'ok', o.verifiedAt || '2026-09-12T10:00:00', o.verifiedBy || 'Admin',
    o.revision == null ? 2 : o.revision, o.uploadResetAt || ''
  ).run();
  await env.DB.prepare(
    "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) " +
    "VALUES ('2026-09-10T08:00:00',?1,'Praktikum','Pat. Anatomi','PostTest','2026-09-20','Pat. Anatomi')"
  ).bind(o.id).run();
  await env.DB.prepare("INSERT INTO master_biaya (kegiatan,biaya) VALUES ('PostTest','Rp. 250.000')").run();
}

describe('getPembayaranItem', () => {
  it('mengembalikan item pembayaran segar + riwayat + waktu unggah', async () => {
    await seedPengajuan({ id: 'INHAL-P1' });
    await env.DB.prepare("INSERT INTO log_upload (timestamp,id_pengajuan,link_bukti_bayar) VALUES ('2026-09-01T01:00:00','INHAL-P1',?1)").bind(LINK_OLD).run();
    await env.DB.prepare("INSERT INTO log_upload (timestamp,id_pengajuan,link_bukti_bayar) VALUES ('2026-09-10T09:30:00','INHAL-P1',?1)").bind(LINK_A).run();
    await env.DB.prepare(
      'INSERT INTO pembayaran_revisi (id_pengajuan,revision,mode,status_lama,status_baru,kesesuaian_lama,kesesuaian_baru,' +
      'nominal_lama,nominal_baru,tanggal_lama,tanggal_baru,metode_lama,metode_baru,alasan,catatan,actor,created_at) ' +
      "VALUES ('INHAL-P1',1,'verifikasi','menunggu','valid','','pas',NULL,250000,'','2026-09-11','','Transfer','','ok','Admin','2026-09-12T10:00:00')"
    ).run();

    const res = await getPembayaranItem(env.DB, 'INHAL-P1', await adminCtx());

    expect(res).toBeTruthy();
    expect(res.item).toMatchObject({
      id: 'INHAL-P1',
      npm: '2201010001',
      nama: 'Aisyah Putri',
      jenis: 'Praktikum',
      detail: 'Pat. Anatomi - PostTest',
      status: 'ACC',
      statusPembayaran: 'valid',
      kesesuaian: 'pas',
      nominal: 250000,
      biaya: 250000,
      revision: 2,
      linkBukti: LINK_A,
      hasBukti: true,
      waktuUploadBukti: '2026-09-10T09:30:00',
      sumberUpload: 'Portal Mahasiswa'
    });
    expect(res.pembayaranRevisi).toHaveLength(1);
    expect(res.pembayaranRevisi[0]).toMatchObject({
      idPengajuan: 'INHAL-P1', revision: 1, mode: 'verifikasi',
      statusLama: 'menunggu', statusBaru: 'valid', nominalBaru: 250000
    });
  });

  it('mengabaikan unggahan sebelum reset', async () => {
    await seedPengajuan({ id: 'INHAL-P2', uploadResetAt: '2026-09-05T00:00:00' });
    await env.DB.prepare("INSERT INTO log_upload (timestamp,id_pengajuan,link_bukti_bayar) VALUES ('2026-09-01T01:00:00','INHAL-P2',?1)").bind(LINK_A).run();

    const res = await getPembayaranItem(env.DB, 'INHAL-P2', await adminCtx());
    expect(res.item.waktuUploadBukti).toBe('');
    expect(res.item.sumberUpload).toBe('');
  });

  it('paritas waktu unggah dengan getLaporanBootstrap', async () => {
    await seedPengajuan({ id: 'INHAL-P3' });
    await env.DB.prepare("INSERT INTO log_upload (timestamp,id_pengajuan,link_bukti_bayar) VALUES ('2026-09-10T09:30:00','INHAL-P3',?1)").bind(LINK_A).run();

    const item = await getPembayaranItem(env.DB, 'INHAL-P3', await adminCtx());
    const boot = await getLaporanBootstrap(env.DB, await adminCtx());
    const upload = boot.uploadBukti.find((u) => u.idPengajuan === 'INHAL-P3');

    expect(upload).toBeTruthy();
    expect(item.item.waktuUploadBukti).toBe(upload.waktuUploadBukti);
    expect(item.item.sumberUpload).toBe(upload.sumberUpload);
    expect(boot.pembayaranRevisi).toEqual([]);
  });

  it('menolak tanpa sesi admin dan mengembalikan null bila tidak ditemukan', async () => {
    await expect(getPembayaranItem(env.DB, 'INHAL-P3', {})).rejects.toThrow();
    const res = await getPembayaranItem(env.DB, 'TIDAK-ADA', await adminCtx());
    expect(res).toBeNull();
  });
});
