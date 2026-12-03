import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import migrationSql from '../migrations/2026-12-03-nomor-surat-unik-reconcile.sql?raw';

const statements = String(migrationSql)
  .split(';')
  .map((s) => s.trim())
  .filter((s) => s.replace(/--[^\n]*/g, '').trim());

async function insertPengajuan(id, nomor) {
  await env.DB.prepare(
    "INSERT INTO pengajuan (timestamp,id_pengajuan,npm,nama_lengkap,jenis_kegiatan,status,nomor_surat,sumber) " +
    "VALUES ('2026-01-01T00:00:00',?1,'2201010009','Uji','Ujian','ACC',?2,'Manual')"
  ).bind(id, nomor).run();
}

describe('migrasi nomor surat unik + rekonsiliasi', () => {
  it('menaikkan counter ke nomor tertinggi dan aman diulang', async () => {
    const year = String(new Date().getFullYear());
    await insertPengajuan('INHAL-mig', '361/INHAL/FKIK-UMSU/XII/' + year);
    await env.DB.prepare(
      'INSERT INTO nomor_surat (type, tahun, last_number, updated_at) VALUES (?1,?2,?3,?4)'
    ).bind('INHAL', year, 344, '2026-01-01T00:00:00').run();
    for (const stmt of statements) await env.DB.prepare(stmt).run();
    for (const stmt of statements) await env.DB.prepare(stmt).run();
    const row = await env.DB.prepare(
      "SELECT last_number FROM nomor_surat WHERE type = 'INHAL' AND tahun = ?1"
    ).bind(year).first();
    expect(row.last_number).toBe(361);
  });

  it('menolak nomor surat non-kosong ganda tetapi mengizinkan kosong', async () => {
    const year = String(new Date().getFullYear());
    const nomor = '010/INHAL/FKIK-UMSU/I/' + year;
    await insertPengajuan('INHAL-a', nomor);
    await expect(insertPengajuan('INHAL-b', nomor)).rejects.toThrow();
    await insertPengajuan('INHAL-c', '');
    await insertPengajuan('INHAL-d', '');
  });
});
