import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { createSession } from '../src/session.js';
import { dispatchRpc } from '../src/rpc.js';
import { buildSnapshot } from '../src/semesterSnapshot.js';
import { readConfig } from '../src/semesterReset.js';
import { RESET_GATE_KEY, RESET_PHRASE } from '../src/semesterTables.js';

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
  await env.DB.prepare("INSERT INTO master_kegiatan (kategori, nilai) VALUES ('Blok','Blok 1')").run();
  await env.DB.prepare("INSERT INTO mahasiswa (npm, nama_lengkap) VALUES ('123','A')").run();
  await env.DB.prepare("INSERT INTO audit_log (timestamp, aksi) VALUES ('2026-01-01T00:00:00','SEED')").run();
}

async function count(table) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM "' + table + '"').first();
  return Number(row.n);
}

describe('POST /api/database-snapshot', () => {
  it('rejects missing token', async () => {
    const res = await SELF.fetch('http://example.com/api/database-snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    expect(res.status).toBe(401);
  });

  it('exports operational data with content and checksum, and sets the backup gate', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    const res = await SELF.fetch('http://example.com/api/database-snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('content-disposition')).toMatch(/attachment; filename="inhal-semester-\d{4}-\d{2}-\d{2}\.json"/);
    const snap = await res.json();
    expect(snap.format).toBe('inhal-semester-snapshot');
    expect(snap.version).toBe(1);
    expect(typeof snap.checksum).toBe('string');
    const names = snap.tables.map((t) => t.name);
    expect(names).toContain('pengajuan');
    expect(names).toContain('uploads');
    expect(names).toContain('berita_acara');
    expect(names).not.toContain('mahasiswa');
    expect(names).not.toContain('master_kegiatan');
    expect(names).not.toContain('admin');
    expect(names).not.toContain('audit_log');
    const uploads = snap.tables.find((t) => t.name === 'uploads');
    const contentIdx = uploads.columns.indexOf('content');
    expect(contentIdx).toBeGreaterThanOrEqual(0);
    expect(uploads.rows[0][contentIdx]).toBe('aGVsbG8=');
    const gate = JSON.parse(await readConfig(env.DB, RESET_GATE_KEY));
    expect(gate.source).toBe('snapshot-json');
    expect(Date.now() - gate.at).toBeLessThan(60000);
  });
});

describe('resetSemester', () => {
  it('dryRun reports counts and gate status without deleting', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    const out = await dispatchRpc(env.DB, 'resetSemester', [{ dryRun: true }, token], 'ip', env);
    expect(out.success).toBe(true);
    expect(out.dryRun).toBe(true);
    expect(out.counts.pengajuan).toBe(1);
    expect(out.counts.uploads).toBe(1);
    expect(out.gate.ok).toBe(false);
    expect(await count('pengajuan')).toBe(1);
  });

  it('rejects when no backup gate exists', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await env.DB.prepare("INSERT INTO admin (password, nama) VALUES ('rahasia','Admin')").run();
    const out = await dispatchRpc(
      env.DB,
      'resetSemester',
      [{ password: 'rahasia', phrase: RESET_PHRASE }, token],
      'ip',
      env
    );
    expect(out.success).toBe(false);
    expect(await count('pengajuan')).toBe(1);
  });

  it('rejects wrong phrase and wrong password even with a fresh gate', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await env.DB.prepare("INSERT INTO admin (password, nama) VALUES ('rahasia','Admin')").run();
    await buildSnapshot(env.DB);
    await dispatchRpc(env.DB, 'resetSemester', [{ dryRun: true }, token], 'ip', env);
    const res = await SELF.fetch('http://example.com/api/database-snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    expect(res.status).toBe(200);

    const wrongPhrase = await dispatchRpc(
      env.DB,
      'resetSemester',
      [{ password: 'rahasia', phrase: 'salah' }, token],
      'ip',
      env
    );
    expect(wrongPhrase.success).toBe(false);

    const wrongPass = await dispatchRpc(
      env.DB,
      'resetSemester',
      [{ password: 'salah', phrase: RESET_PHRASE }, token],
      'ip',
      env
    );
    expect(wrongPass.success).toBe(false);
    expect(await count('pengajuan')).toBe(1);
  });

  it('wipes operational data, keeps master/system, resets sequences, and writes audit', async () => {
    await seed();
    const token = await createSession(env.DB, { role: 'admin', nama: 'Admin' });
    await env.DB.prepare("INSERT INTO admin (password, nama) VALUES ('rahasia','Admin')").run();
    const baseline = {
      mahasiswa: await count('mahasiswa'),
      admin: await count('admin'),
      master: await count('master_kegiatan')
    };
    const exportRes = await SELF.fetch('http://example.com/api/database-snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    expect(exportRes.status).toBe(200);

    const out = await dispatchRpc(
      env.DB,
      'resetSemester',
      [{ password: 'rahasia', phrase: RESET_PHRASE }, token],
      'ip',
      env
    );
    expect(out.success).toBe(true);
    expect(out.deleted.pengajuan).toBe(1);
    expect(out.deleted.uploads).toBe(1);

    expect(await count('pengajuan')).toBe(0);
    expect(await count('detail_kegiatan')).toBe(0);
    expect(await count('uploads')).toBe(0);
    expect(await count('berita_acara')).toBe(0);
    expect(await count('ba_dosen')).toBe(0);

    expect(await count('mahasiswa')).toBe(baseline.mahasiswa);
    expect(await count('master_kegiatan')).toBe(baseline.master);
    expect(await count('admin')).toBe(baseline.admin);
    expect(await count('audit_log')).toBeGreaterThanOrEqual(2);

    const resetAudit = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE aksi = 'RESET_SEMESTER'"
    ).first();
    expect(Number(resetAudit.n)).toBe(1);

    expect(await readConfig(env.DB, RESET_GATE_KEY)).toBe('');

    await env.DB.prepare(
      "INSERT INTO pengajuan (id_pengajuan, npm, nama_lengkap) VALUES ('INHAL-2','456','B')"
    ).run();
    const row = await env.DB.prepare(
      "SELECT id FROM pengajuan WHERE id_pengajuan = 'INHAL-2'"
    ).first();
    expect(Number(row.id)).toBe(1);
  });
});
