import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getStudentPortalData } from '../src/portal.js';

async function seedPengajuan() {
  await env.DB.prepare(
    'INSERT INTO pengajuan (timestamp, id_pengajuan, npm, nama_lengkap, email, no_hp_wa, blok, jenis_kegiatan, status, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)'
  ).bind('2026-09-10T08:00:00', 'INHAL-a', '2201010001', 'Aisyah Putri', 'aisyah@contoh.com', '08123456789', 'A', 'Ujian', 'Diterima', '2026-09-10T08:00:00').run();
  await env.DB.prepare(
    'INSERT INTO detail_kegiatan (timestamp, id_pengajuan, jenis_kegiatan, pilihan, detail, tanggal_pelaksanaan, bagian) VALUES (?1,?2,?3,?4,?5,?6,?7)'
  ).bind('2026-09-10T08:00:00', 'INHAL-a', 'Ujian', 'UAS', '', '2026-09-20', '').run();
}

describe('getStudentPortalData', () => {
  it('builds history for a known npm', async () => {
    await seedPengajuan();
    const data = await getStudentPortalData(env.DB, '2201010001');
    expect(data.error).toBeUndefined();
    expect(data.nama).toBe('Aisyah Putri');
    expect(data.buktiMode).toBe('strict');
    expect(data.email).toBeUndefined();
    expect(data.noHp).toBeUndefined();
    expect(data.history).toHaveLength(1);
    const h = data.history[0];
    expect(h.idPengajuan).toBe('INHAL-a');
    expect(h.jenis).toBe('Ujian');
    expect(h.detail).toBe('UAS');
    expect(h.tanggalKegiatan).toBe('2026-09-20');
    expect(h.status).toBe('Diterima');
    expect(h.hasUpload).toBe(false);
    expect(h.gratis).toBe(false);
    expect(h.linkFinal).toBe('');
  });

  it('matches npm regardless of non-digit characters', async () => {
    await seedPengajuan();
    const data = await getStudentPortalData(env.DB, ' 2201-010-001 ');
    expect(data.history).toHaveLength(1);
  });

  it('falls back to mahasiswa name when there is no pengajuan', async () => {
    const data = await getStudentPortalData(env.DB, '2201010002');
    expect(data.nama).toBe('Budi Santoso');
    expect(data.history).toEqual([]);
  });

  it('memakai nama master saat pengajuan menyimpan placeholder', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status) VALUES ('2026-09-10T08:00:00','INHAL-ph','2201010002','Mahasiswa','Menunggu')"
    ).run();
    const data = await getStudentPortalData(env.DB, '2201010002');
    expect(data.nama).toBe('Budi Santoso');
    expect(data.history).toHaveLength(1);
  });

  it('memprioritaskan nama master di atas nama pengajuan lama', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status) VALUES ('2026-09-10T08:00:00','INHAL-old','2201010001','Nama Lama','Menunggu')"
    ).run();
    const data = await getStudentPortalData(env.DB, '2201010001');
    expect(data.nama).toBe('Aisyah Putri');
  });

  it('returns error for an unknown npm', async () => {
    const data = await getStudentPortalData(env.DB, '9999999999');
    expect(data.error).toContain('tidak ditemukan');
  });

  it('returns error for an empty npm', async () => {
    const data = await getStudentPortalData(env.DB, '');
    expect(data.error).toBe('NPM tidak boleh kosong');
  });

  it('menampilkan link final hanya saat status ACC', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,link_final) VALUES ('2026-09-10T08:00:00','INHAL-f','2201010001','Aisyah Putri','ACC','https://drive/final.pdf')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,link_final) VALUES ('2026-09-10T08:00:00','INHAL-g','2201010001','Aisyah Putri','Menunggu','https://drive/final.pdf')"
    ).run();
    const data = await getStudentPortalData(env.DB, '2201010001');
    expect(data.history.find((x) => x.idPengajuan === 'INHAL-f').linkFinal).toBe('https://drive/final.pdf');
    expect(data.history.find((x) => x.idPengajuan === 'INHAL-g').linkFinal).toBe('');
  });

  it('menandai pengajuan gratis dan menyediakan link final ACC', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,status_pembayaran,link_final) VALUES ('2026-09-10T08:00:00','INHAL-gr','2201010001','Aisyah Putri','ACC','gratis','https://drive/final-gratis.pdf')"
    ).run();
    const data = await getStudentPortalData(env.DB, '2201010001');
    const h = data.history.find((x) => x.idPengajuan === 'INHAL-gr');
    expect(h.gratis).toBe(true);
    expect(h.hasUpload).toBe(false);
    expect(h.linkFinal).toBe('https://drive/final-gratis.pdf');
  });

  it('exposes upload reset info for the portal banner', async () => {
    await env.DB.prepare(
      "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,status,upload_reset_at,upload_reset_by,upload_reset_note) VALUES ('2026-09-10T08:00:00','INHAL-r','2201010001','Aisyah Putri','Diterima','2026-10-01T10:00:00','Admin','File ACC salah')"
    ).run();
    const data = await getStudentPortalData(env.DB, '2201010001');
    const h = data.history.find((x) => x.idPengajuan === 'INHAL-r');
    expect(h.uploadResetAt).toBe('2026-10-01T10:00:00');
    expect(h.uploadResetBy).toBe('Admin');
    expect(h.uploadResetNote).toBe('File ACC salah');
    expect(h.hasUpload).toBe(false);
  });
});

describe('portal.html lazy pdf.js', () => {
  it('loads pdf.js on demand instead of in the head', async () => {
    const res = await env.ASSETS.fetch(new Request('https://example.com/portal.html'));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('_loadPdfJs()');
    expect(html).toContain('/vendor/pdf.min.js');
    expect(html).not.toContain('<script src="/vendor/pdf.min.js"></script>');
  });

  it('shows an upload reset banner driven by admin reset', async () => {
    const res = await env.ASSETS.fetch(new Request('https://example.com/portal.html'));
    const html = await res.text();
    expect(html).toContain('detailItem.uploadResetAt');
    expect(html).toContain('Admin meminta Anda mengunggah ulang berkas');
    expect(html).toContain('detailItem.uploadResetNote');
  });
});
