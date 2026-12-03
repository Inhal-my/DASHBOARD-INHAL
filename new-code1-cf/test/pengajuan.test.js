import { describe, it, expect, vi, afterEach } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { registerPengajuan } from '../src/pengajuan.js';

afterEach(() => { vi.unstubAllGlobals(); });

async function post(body) {
  return SELF.fetch('http://example.com/api/pengajuan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

const validBody = {
  npm: '2201010001', namaLengkap: 'Aisyah Putri', email: 'aisyah@contoh.com',
  noHp: '08123456789', blok: 'A', jenisKegiatan: 'Ujian',
  detailKegiatan: 'UAS', tanggalKegiatan: '2026-09-20',
  keterangan: 'Pengajuan untuk keperluan ujian susulan.'
};

describe('POST /api/pengajuan', () => {
  it('rejects missing name', async () => {
    const res = await post({ npm: '1', email: 'a@b.com', noHp: '08123456789' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('NPM dan Nama Lengkap wajib diisi.');
  });

  it('rejects bad email', async () => {
    const res = await post({ ...validBody, email: 'bukan-email' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Email aktif wajib diisi dengan format yang benar.');
  });

  it('rejects an empty keterangan from the portal', async () => {
    const res = await post({ ...validBody, keterangan: '   ' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Keterangan wajib diisi.');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pengajuan WHERE npm = ?1').bind('2201010001').first();
    expect(n.n).toBe(0);
  });

  it('stores pengajuan, detail, and status history', async () => {
    const res = await post(validBody);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.idPengajuan).toMatch(/^INHAL-/);

    const p = await env.DB.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(p.npm).toBe('2201010001');
    expect(p.status).toBe('Menunggu');
    expect(p.updated_at).toBe(p.timestamp);

    const d = await env.DB.prepare('SELECT COUNT(*) AS n FROM detail_kegiatan WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(d.n).toBe(1);

    const h = await env.DB.prepare('SELECT * FROM status_history WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(h.status).toBe('Menunggu');
    expect(h.catatan).toBe('Pengajuan dibuat.');
  });

  it('mengganti nama placeholder dengan nama master mahasiswa', async () => {
    const res = await post({ ...validBody, namaLengkap: 'Mahasiswa' });
    expect(res.status).toBe(200);
    const body = await res.json();
    const p = await env.DB.prepare('SELECT nama_lengkap FROM pengajuan WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(p.nama_lengkap).toBe('Aisyah Putri');
  });

  it('menolak nama placeholder tanpa data master', async () => {
    const res = await post({ ...validBody, npm: '9999999999', namaLengkap: 'Mahasiswa' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/Nama lengkap tidak valid/);
  });

  it('rejects an identical duplicate', async () => {
    await post(validBody);
    const res = await post(validBody);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Data identik sudah pernah diajukan. Silakan cek status pengajuan Anda.');
  });

  it('allows resubmission after the previous pengajuan was rejected', async () => {
    const first = await post(validBody);
    expect(first.status).toBe(200);
    const id = (await first.json()).idPengajuan;
    await env.DB.prepare(
      "UPDATE pengajuan SET status = 'Ditolak', form_key = NULL WHERE id_pengajuan = ?1"
    ).bind(id).run();
    const res = await post(validBody);
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pengajuan WHERE npm = ?1').bind('2201010001').first();
    expect(n.n).toBe(2);
  });

  it('allows the same ujian pilihan/tanggal in a different blok', async () => {
    const first = await post(validBody);
    expect(first.status).toBe(200);
    const res = await post({ ...validBody, blok: 'Pancasila' });
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pengajuan WHERE npm = ?1').bind('2201010001').first();
    expect(n.n).toBe(2);
  });

  it('mengisi Detail KKD/SGD kosong dengan Inhal', async () => {
    const res = await post({
      npm: '2201010002', namaLengkap: 'Budi', email: 'budi@contoh.com', noHp: '08123456780',
      blok: 'A', jenisKegiatan: 'KKD', pilihanKkd: 'KKD 1', detailKkd: '',
      tanggalKegiatan: '2026-09-20', keterangan: 'Keperluan KKD.'
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const d = await env.DB.prepare('SELECT * FROM detail_kegiatan WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(d.detail).toBe('Inhal');
  });

  it('menolak Detail Remediasi untuk SGD', async () => {
    const res = await post({
      npm: '2201010003', namaLengkap: 'Citra', email: 'citra@contoh.com', noHp: '08123456781',
      blok: 'A', jenisKegiatan: 'SGD', pilihanSgd: 'SGD 1', detailSgd: 'Remediasi',
      tanggalKegiatan: '2026-09-20', keterangan: 'Keperluan SGD.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/Remediasi/);
  });

  it('menyimpan Detail Ujian pada baris detail', async () => {
    const res = await post({ ...validBody, detailUjian: 'Inhal' });
    expect(res.status).toBe(200);
    const body = await res.json();
    const d = await env.DB.prepare('SELECT * FROM detail_kegiatan WHERE id_pengajuan = ?1').bind(body.idPengajuan).first();
    expect(d.detail).toBe('Inhal');
  });

  it('menolak Ujian tanpa Pilihan Ujian', async () => {
    const res = await post({ ...validBody, detailKegiatan: '' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Pilihan Ujian wajib dipilih.');
  });

  it('menolak Ujian dengan tanggal tidak valid', async () => {
    const res = await post({ ...validBody, tanggalKegiatan: '2026-02-30' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Tanggal Ujian wajib diisi dengan tanggal yang valid.');
  });

  it('menolak SGD tanpa Pilihan SGD', async () => {
    const res = await post({
      npm: '2201010004', namaLengkap: 'Dewi', email: 'dewi@contoh.com', noHp: '08123456782',
      blok: 'A', jenisKegiatan: 'SGD', pilihanSgd: '', detailSgd: 'Inhal',
      tanggalKegiatan: '2026-09-20', keterangan: 'Keperluan SGD.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Pilihan SGD wajib dipilih.');
  });

  it('menolak KKD tanpa tanggal', async () => {
    const res = await post({
      npm: '2201010005', namaLengkap: 'Eka', email: 'eka@contoh.com', noHp: '08123456783',
      blok: 'A', jenisKegiatan: 'KKD', pilihanKkd: 'KKD 1', detailKkd: 'Inhal',
      tanggalKegiatan: '', keterangan: 'Keperluan KKD.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Tanggal KKD wajib diisi dengan tanggal yang valid.');
  });

  it('menolak Blok kosong', async () => {
    const res = await post({ ...validBody, blok: '' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Blok wajib dipilih.');
  });

  it('menolak Jenis Kegiatan kosong atau tidak dikenal', async () => {
    const res = await post({ ...validBody, jenisKegiatan: '' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Jenis Kegiatan wajib dipilih.');
    const res2 = await post({ ...validBody, jenisKegiatan: 'Lainnya' });
    expect(res2.status).toBe(400);
    expect((await res2.json()).message).toBe('Jenis Kegiatan wajib dipilih.');
  });

  it('menyimpan semua baris Praktikum yang lengkap', async () => {
    const res = await post({
      npm: '2201010006', namaLengkap: 'Fajar', email: 'fajar@contoh.com', noHp: '08123456784',
      blok: 'A', jenisKegiatan: 'Praktikum',
      praktikum: [
        { lab: 'Lab Anatomi', kegiatanLab: 'Praktikum 1', tanggal: '2026-09-20' },
        { lab: 'Lab Anatomi', kegiatanLab: 'PostTest', tanggal: '2026-09-21' }
      ],
      keterangan: 'Keperluan praktikum.'
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const rows = await env.DB.prepare('SELECT * FROM detail_kegiatan WHERE id_pengajuan = ?1 ORDER BY id').bind(body.idPengajuan).all();
    expect(rows.results).toHaveLength(2);
  });

  it('menolak baris Praktikum yang parsial', async () => {
    const res = await post({
      npm: '2201010007', namaLengkap: 'Gita', email: 'gita@contoh.com', noHp: '08123456785',
      blok: 'A', jenisKegiatan: 'Praktikum',
      praktikum: [{ lab: 'Lab Anatomi', kegiatanLab: '', tanggal: '2026-09-20' }],
      keterangan: 'Keperluan praktikum.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Kegiatan Lab wajib dipilih pada setiap baris praktikum.');
  });

  it('menolak Praktikum tanpa tanggal', async () => {
    const res = await post({
      npm: '2201010008', namaLengkap: 'Hana', email: 'hana@contoh.com', noHp: '08123456786',
      blok: 'A', jenisKegiatan: 'Praktikum',
      praktikum: [{ lab: 'Lab Anatomi', kegiatanLab: 'Praktikum 1', tanggal: '' }],
      keterangan: 'Keperluan praktikum.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Tanggal Praktikum wajib diisi dengan tanggal yang valid pada setiap baris.');
  });

  it('menolak baris Praktikum identik', async () => {
    const row = { lab: 'Lab Anatomi', kegiatanLab: 'Praktikum 1', tanggal: '2026-09-20' };
    const res = await post({
      npm: '2201010009', namaLengkap: 'Indah', email: 'indah@contoh.com', noHp: '08123456787',
      blok: 'A', jenisKegiatan: 'Praktikum', praktikum: [row, { ...row }],
      keterangan: 'Keperluan praktikum.'
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Baris praktikum identik tidak boleh diulang.');
  });

  it('enforces the unique form_key atomically when the pre-check misses', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,form_key,npm,nama_lengkap,jenis_kegiatan,status) " +
      "VALUES ('2026-09-10T08:00:00','INHAL-seed','2201010001||ujian||a||uas||2026-09-20','2201010001','Aisyah','Ujian','Menunggu')"
    ).run();
    const res = await post(validBody);
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain('Data identik sudah pernah diajukan');
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM pengajuan WHERE id_pengajuan != 'INHAL-seed'").first();
    expect(n.n).toBe(0);
  });

  it('uploads the surat keterangan through the drive bridge', async () => {
    const f = vi.fn(async () => new Response(
      JSON.stringify({ success: true, url: 'https://drive.google.com/file/d/SURAT1234567890ABCDEF/view' }),
      { status: 200 }
    ));
    vi.stubGlobal('fetch', f);
    const driveEnv = { GAS_DRIVE_URL: 'https://script.example/exec', GAS_DRIVE_TOKEN: 'tok' };
    const res = await registerPengajuan(env.DB, {
      ...validBody,
      fileSurat: { data: 'aGVsbG8=', mimeType: 'application/pdf', name: 'surat.pdf' }
    }, driveEnv);
    expect(res.success).toBe(true);
    const p = await env.DB.prepare('SELECT link_surat_keterangan FROM pengajuan WHERE id_pengajuan = ?1').bind(res.idPengajuan).first();
    expect(p.link_surat_keterangan).toContain('SURAT1234567890ABCDEF');
  });

  it('fails registration when the drive bridge is not configured', async () => {
    const res = await registerPengajuan(env.DB, {
      ...validBody,
      fileSurat: { data: 'aGVsbG8=', mimeType: 'application/pdf', name: 'surat.pdf' }
    }, {});
    expect(res.success).toBe(false);
    expect(res.message).toContain('belum dikonfigurasi');
  });
});
