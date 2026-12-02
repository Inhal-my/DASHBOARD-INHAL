import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { createSession } from '../src/session.js';
import { dispatchRpc } from '../src/rpc.js';
import { buildSnapshot } from '../src/semesterSnapshot.js';
import { recordBackupGate } from '../src/semesterReset.js';
import { RESTORE_PHRASE } from '../src/semesterTables.js';

async function seed() {
  await env.DB.prepare(
    "INSERT INTO pengajuan (id_pengajuan, npm, nama_lengkap, status) VALUES ('INHAL-1','123','A','ACC')"
  ).run();
  await env.DB.prepare(
    "INSERT INTO detail_kegiatan (id_pengajuan, jenis_kegiatan, detail) VALUES ('INHAL-1','SGD','x')"
  ).run();
  await env.DB.prepare(
    "INSERT INTO uploads (id, pengajuan_id, kind, file_name, mime_type, size, content, created_at, created_by) VALUES ('U1','INHAL-1','acc','a.pdf','application/pdf',5,'aGVsbG8=','2026-01-01','admin')"
  ).run();
  await env.DB.prepare("INSERT INTO berita_acara (ba_id, bagian) VALUES ('BA-1','Lab')").run();
  await env.DB.prepare("INSERT INTO ba_dosen (ba_id, nama, nama_key) VALUES ('BA-1','dr. X','dr. x')").run();
  await env.DB.prepare("INSERT INTO jadwal_pelaksanaan (jadwal_id, bagian) VALUES ('J-1','Lab')").run();
  await env.DB.prepare("INSERT INTO jadwal_peserta (jadwal_id, id_pengajuan, npm) VALUES ('J-1','INHAL-1','123')").run();
  await env.DB.prepare("INSERT INTO master_kegiatan (kategori, nilai) VALUES ('Blok','Blok 1')").run();
}

async function count(table) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM "' + table + '"').first();
  return Number(row.n);
}

async function rpc(fn, args) {
  return dispatchRpc(env.DB, fn, args, 'ip', env);
}

async function runRestore(token, snapshot, chunkSize = 50) {
  const prep = await rpc('restorePrepare', [snapshot, token]);
  expect(prep.success).toBe(true);
  const begin = await rpc('restoreBegin', [{ sessionId: prep.sessionId, phrase: RESTORE_PHRASE }, token]);
  expect(begin.success).toBe(true);
  for (const table of snapshot.tables) {
    for (let i = 0; i < table.rows.length; i += chunkSize) {
      const out = await rpc('restoreRows', [
        { sessionId: prep.sessionId, table: table.name, rows: table.rows.slice(i, i + chunkSize) },
        token
      ]);
      expect(out.success).toBe(true);
    }
  }
  const fin = await rpc('restoreFinish', [{ sessionId: prep.sessionId }, token]);
  expect(fin.success).toBe(true);
  return { prep, begin, fin };
}

describe('restore semester', () => {
  it('rejects an unknown snapshot format', async () => {
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    const out = await rpc('restorePrepare', [{ format: 'nope', version: 1, tables: [] }, token]);
    expect(out.success).toBe(false);
  });

  it('rejects rows for a table not in the snapshot', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await recordBackupGate(env.DB, null, 'test');
    const snapshot = await buildSnapshot(env.DB);
    const prep = await rpc('restorePrepare', [snapshot, token]);
    expect(prep.success).toBe(true);
    const begin = await rpc('restoreBegin', [{ sessionId: prep.sessionId, phrase: RESTORE_PHRASE }, token]);
    expect(begin.success).toBe(true);
    const out = await rpc('restoreRows', [{ sessionId: prep.sessionId, table: 'master_kegiatan', rows: [['x']] }, token]);
    expect(out.success).toBe(false);
  });

  it('round-trips operational data and preserves master data', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    const snapshot = await buildSnapshot(env.DB);
    const mahasiswaBefore = await count('mahasiswa');
    const masterBefore = await count('master_kegiatan');
    await recordBackupGate(env.DB, null, 'test');
    const { begin } = await runRestore(token, snapshot);

    expect(Object.values(begin.deleted).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(await count('pengajuan')).toBe(1);
    expect(await count('detail_kegiatan')).toBe(1);
    expect(await count('uploads')).toBe(1);
    expect(await count('berita_acara')).toBe(1);
    expect(await count('ba_dosen')).toBe(1);
    expect(await count('jadwal_pelaksanaan')).toBe(1);
    expect(await count('jadwal_peserta')).toBe(1);

    const upload = await env.DB.prepare("SELECT content FROM uploads WHERE id = 'U1'").first();
    expect(upload.content).toBe('aGVsbG8=');
    const p = await env.DB.prepare("SELECT npm, status FROM pengajuan WHERE id_pengajuan = 'INHAL-1'").first();
    expect(p.npm).toBe('123');
    expect(p.status).toBe('ACC');

    expect(await count('master_kegiatan')).toBe(masterBefore);
    expect(await count('mahasiswa')).toBe(mahasiswaBefore);

    const audit = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE aksi = 'RESTORE_SEMESTER'"
    ).first();
    expect(Number(audit.n)).toBe(1);
  });

  it('finish fails when sent rows do not match expected counts', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    const snapshot = await buildSnapshot(env.DB);
    await recordBackupGate(env.DB, null, 'test');
    const prep = await rpc('restorePrepare', [snapshot, token]);
    expect(prep.success).toBe(true);
    const begin = await rpc('restoreBegin', [{ sessionId: prep.sessionId, phrase: RESTORE_PHRASE }, token]);
    expect(begin.success).toBe(true);
    const fin = await rpc('restoreFinish', [{ sessionId: prep.sessionId }, token]);
    expect(fin.success).toBe(false);
    expect(Array.isArray(fin.mismatches)).toBe(true);
    expect(fin.mismatches.length).toBeGreaterThan(0);
  });
});
