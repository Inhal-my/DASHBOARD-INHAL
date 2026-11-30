import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { createSession } from '../src/session.js';
import { getDashboardBootstrap, getPengajuanList, getBaUploadOptions, getLabOptions, uploadSuratKeterangan, getBagianAggregation, getUploadMonitor, getBeritaAcaraAdminList } from '../src/read/dashboard.js';

afterEach(() => { vi.unstubAllGlobals(); });

async function adminCtx() {
  return { token: await createSession(env.DB, { role: 'admin', nama: 'Admin' }), env: { GAS_DRIVE_URL: 'https://script.example/exec', GAS_DRIVE_TOKEN: 'tok' } };
}
async function seed() {
  await env.DB.prepare("INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status,link_final) VALUES ('2026-09-10T08:00:00','INHAL-1','2201010001','Aisyah','A','Ujian','ACC','')").run();
  await env.DB.prepare("INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) VALUES ('2026-09-10T08:00:00','INHAL-1','Ujian','UAS','','2026-09-20','')").run();
  await env.DB.prepare("INSERT INTO master_biaya (kegiatan,biaya) VALUES ('Inhal','Rp. 300.000')").run();
}

describe('dashboard read', () => {
  it('builds bootstrap with stats and biaya', async () => {
    await seed();
    const ctx = await adminCtx();
    const boot = await getDashboardBootstrap(env.DB, ctx);
    expect(boot.pengajuan).toHaveLength(1);
    expect(boot.pengajuan[0]['ID Pengajuan']).toBe('INHAL-1');
    expect(boot.pengajuan[0].Biaya).toBe(300000);
    expect(boot.pengajuan[0]['Biaya Rupiah']).toBe('Rp 300.000');
    expect(boot.stats.total).toBe(1);
    expect(boot.detailMap['INHAL-1']).toHaveLength(1);
  });
  it('memetakan PDF BA Pendukung per pengajuan', async () => {
    await seed();
    const ctx = await adminCtx();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jumlah_peserta,file_name,file_url,sumber,kegiatan_key) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0001','Ujian','A','UAS','2026-09-20','1','ba.pdf','https://drive/ba','Admin','ujian|a|uas')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin_peserta (timestamp,ba_id,id_pengajuan,npm,nama_lengkap,blok,bagian,status_pengajuan,urutan,active) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0001','INHAL-1','2201010001','Aisyah','A','Ujian','ACC',1,1)"
    ).run();
    const boot = await getDashboardBootstrap(env.DB, ctx);
    expect(boot.baPendukungByPengajuan['INHAL-1']).toEqual({ baId: 'BA-PEN-2026-0001', fileUrl: 'https://drive/ba' });
  });

  it('memakai dokumen dasar bila PDF BA Pendukung belum dirakit', async () => {
    await seed();
    const ctx = await adminCtx();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jumlah_peserta,file_name,file_url,base_file_url,sumber,kegiatan_key) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0002','Ujian','A','UAS','2026-09-20','1','','','https://drive/base','Admin','ujian|a|uas')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin_peserta (timestamp,ba_id,id_pengajuan,npm,nama_lengkap,blok,bagian,status_pengajuan,urutan,active) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0002','INHAL-1','2201010001','Aisyah','A','Ujian','ACC',1,1)"
    ).run();
    const boot = await getDashboardBootstrap(env.DB, ctx);
    expect(boot.baPendukungByPengajuan['INHAL-1'].fileUrl).toBe('https://drive/base');
  });

  it('hanya menampilkan peserta BA Pendukung yang aktif', async () => {
    await seed();
    const ctx = await adminCtx();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jumlah_peserta,sumber,kegiatan_key) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0003','Ujian','A','UAS','2026-09-20','1','Admin','ujian|a|uas')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin_peserta (timestamp,ba_id,id_pengajuan,npm,nama_lengkap,blok,bagian,status_pengajuan,urutan,active) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0003','INHAL-1','2201010001','Aisyah','A','Ujian','ACC',1,1)"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara_admin_peserta (timestamp,ba_id,id_pengajuan,npm,nama_lengkap,blok,bagian,status_pengajuan,urutan,active) " +
      "VALUES ('2026-09-20T08:00:00','BA-PEN-2026-0003','INHAL-2','2201010002','Budi','A','Ujian','ACC',2,0)"
    ).run();
    const list = await getBeritaAcaraAdminList(env.DB, ctx);
    expect(list[0].peserta.map((p) => p.npm)).toEqual(['2201010001']);
  });

  it('filters pengajuan list by status', async () => {
    await seed();
    const ctx = await adminCtx();
    const rows = await getPengajuanList(env.DB, { status: 'ACC' }, ctx);
    expect(rows).toHaveLength(1);
    const none = await getPengajuanList(env.DB, { status: 'Ditolak' }, ctx);
    expect(none).toHaveLength(0);
  });

  it('memakai nama master mahasiswa pada daftar pengajuan', async () => {
    await seed();
    const ctx = await adminCtx();
    const rows = await getPengajuanList(env.DB, {}, ctx);
    expect(rows[0]['Nama Lengkap']).toBe('Aisyah Putri');
  });

  it('menghitung biaya KKD/SGD dari Detail Inhal, bukan dari jenis', async () => {
    const ctx = await adminCtx();
    await env.DB.prepare("INSERT INTO master_biaya (kegiatan,biaya) VALUES ('Inhal','Rp. 250.000')").run();
    await env.DB.prepare("INSERT INTO master_biaya (kegiatan,biaya) VALUES ('Remediasi','Rp. 300.000')").run();
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status) VALUES ('2026-09-10T08:00:00','INHAL-KKD','2201010001','Aisyah','A','KKD','ACC')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan) VALUES ('2026-09-10T08:00:00','INHAL-KKD','KKD','KKD 1','','2026-09-20')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status) VALUES ('2026-09-11T08:00:00','INHAL-PRK','2201010002','Budi','A','Praktikum','ACC')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan) VALUES ('2026-09-11T08:00:00','INHAL-PRK','Praktikum','Lab A','Remediasi','2026-09-21')"
    ).run();
    const boot = await getDashboardBootstrap(env.DB, ctx);
    const kkd = boot.pengajuan.find((r) => r['ID Pengajuan'] === 'INHAL-KKD');
    const prk = boot.pengajuan.find((r) => r['ID Pengajuan'] === 'INHAL-PRK');
    expect(kkd.Biaya).toBe(250000);
    expect(prk.Biaya).toBe(300000);
    expect(boot.stats.totalBiaya).toBe(550000);
  });
  it('requires admin for lab options', async () => {
    await expect(getLabOptions(env.DB, {})).rejects.toThrow();
    const labs = await getLabOptions(env.DB, await adminCtx());
    expect(Array.isArray(labs)).toBe(true);
  });
  it('builds ba upload options', async () => {
    await seed();
    const ctx = await adminCtx();
    const opts = await getBaUploadOptions(env.DB, ctx);
    expect(opts.blok).toContain('A');
    expect(opts.details[0].jenis).toBe('Ujian');
  });
  it('lists only ACC pengajuan for the upload monitor', async () => {
    await seed();
    await env.DB.prepare("INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,link_acc_inhal,upload_reset_at,upload_reset_by,upload_reset_note) VALUES ('2026-09-11T08:00:00','INHAL-2','2201010002','Budi','Menunggu','','','','')").run();
    await env.DB.prepare("INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,link_acc_inhal,link_bukti_bayar) VALUES ('2026-09-12T08:00:00','INHAL-3','2201010003','Citra','ACC','https://drive/acc','https://drive/bukti')").run();
    await expect(getUploadMonitor(env.DB, {})).rejects.toThrow();
    const ctx = await adminCtx();
    const res = await getUploadMonitor(env.DB, ctx);
    expect(res.rows.map((r) => r['ID Pengajuan']).sort()).toEqual(['INHAL-1', 'INHAL-3']);
    const citra = res.rows.find((r) => r['ID Pengajuan'] === 'INHAL-3');
    expect(citra['Link ACC INHAL']).toBe('https://drive/acc');
    expect(citra['Upload Reset At']).toBe('');
  });
  it('mengembalikan progres dan realisasi per kegiatan', async () => {
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status,link_final) VALUES ('2026-09-10T08:00:00','INHAL-1','2201010001','Aisyah','A','SGD','ACC','http://final')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) VALUES ('2026-09-10T08:00:00','INHAL-1','SGD','SGD 1','','2026-09-20','')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jam,dosen,file_url,kegiatan_key) VALUES ('2026-09-20T08:00:00','BA-2026-0001','SGD','A','SGD 1','2026-09-20','09:00','dr. Andi','https://drive/ba','sgd|a|sgd 1')"
    ).run();
    const res = await getBagianAggregation(env.DB, { token });
    const unit = res.units.find((u) => u.key === 'sgd|a|sgd 1');
    expect(unit).toBeTruthy();
    expect(unit.progress.selesai).toBe('all');
    expect(unit.pelaksanaan[0].jam).toBe('09:00');
    expect(unit.dosenList).toEqual(['dr. Andi']);
  });

  it('menandai pelaksanaan tanpa berkas sebagai belum selesai', async () => {
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,blok,jenis_kegiatan,status,link_final) VALUES ('2026-09-10T08:00:00','INHAL-1','2201010001','Aisyah','A','SGD','ACC','http://final')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO detail_kegiatan (timestamp,id_pengajuan,jenis_kegiatan,pilihan,detail,tanggal_pelaksanaan,bagian) VALUES ('2026-09-10T08:00:00','INHAL-1','SGD','SGD 1','','2026-09-20','')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO berita_acara (timestamp,ba_id,bagian,blok,nama_kegiatan,tanggal_pelaksanaan,jam,dosen,kegiatan_key) VALUES ('2026-09-20T08:00:00','BA-2026-0001','SGD','A','SGD 1','2026-09-20','09:00','dr. Andi','sgd|a|sgd 1')"
    ).run();
    const res = await getBagianAggregation(env.DB, { token });
    const unit = res.units.find((u) => u.key === 'sgd|a|sgd 1');
    expect(unit.progress.pelaksanaan).toBe('all');
    expect(unit.progress.selesai).toBe('none');
  });

  it('allows only admins to upload a surat keterangan', async () => {
    await seed();
    const file = { data: 'aGVsbG8=', mimeType: 'application/pdf', name: 'surat.pdf' };
    await expect(uploadSuratKeterangan(env.DB, 'INHAL-1', file, {})).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ success: true, url: 'https://drive.google.com/file/d/SURAT1234567890ABCDEF/view' }),
      { status: 200 }
    )));
    const res = await uploadSuratKeterangan(env.DB, 'INHAL-1', file, await adminCtx());
    expect(res.success).toBe(true);
    const p = await env.DB.prepare('SELECT link_surat_keterangan FROM pengajuan WHERE id_pengajuan = ?1').bind('INHAL-1').first();
    expect(p.link_surat_keterangan).toContain('SURAT1234567890ABCDEF');
  });
});
