export const SNAPSHOT_FORMAT = 'inhal-semester-snapshot';
export const SNAPSHOT_VERSION = 1;

export const RESET_GATE_KEY = 'SEMESTER_RESET_GATE';
export const RESTORE_STATE_KEY = 'SEMESTER_RESTORE_STATE';
export const GATE_TTL_MS = 30 * 60 * 1000;
export const RESTORE_STATE_TTL_MS = 2 * 60 * 60 * 1000;

export const RESET_PHRASE = 'HAPUS DATA';
export const RESTORE_PHRASE = 'PULIHKAN DATA';

export const RETAINED_TABLES = [
  'mahasiswa',
  'master_kegiatan',
  'master_bagian',
  'master_biaya',
  'config',
  'admin',
  'admin_mfa',
  'bagian_staff',
  'sessions',
  'auth_throttle',
  'audit_log'
];

export const OPERATIONAL_TABLES_DELETE = [
  'berita_acara_admin_berkas',
  'berita_acara_admin_peserta',
  'berita_acara_admin',
  'ba_dosen',
  'berita_acara_sesi',
  'berita_acara_peserta',
  'berita_acara',
  'jadwal_dosen',
  'jadwal_peserta',
  'jadwal_pelaksanaan',
  'check_data',
  'pembayaran_revisi',
  'status_history',
  'detail_kegiatan',
  'uploads',
  'log_upload',
  'log_data',
  'nomor_surat',
  'id_sequence',
  'pengajuan'
];

export const OPERATIONAL_TABLES_RESTORE = [
  'pengajuan',
  'detail_kegiatan',
  'status_history',
  'pembayaran_revisi',
  'uploads',
  'log_upload',
  'log_data',
  'check_data',
  'nomor_surat',
  'id_sequence',
  'berita_acara',
  'berita_acara_peserta',
  'berita_acara_sesi',
  'ba_dosen',
  'berita_acara_admin',
  'berita_acara_admin_peserta',
  'berita_acara_admin_berkas',
  'jadwal_pelaksanaan',
  'jadwal_peserta',
  'jadwal_dosen'
];

export const AUTOINCREMENT_TABLES = [
  'pengajuan',
  'detail_kegiatan',
  'status_history',
  'pembayaran_revisi',
  'log_upload',
  'log_data',
  'check_data',
  'nomor_surat',
  'berita_acara',
  'berita_acara_peserta',
  'berita_acara_sesi',
  'jadwal_pelaksanaan',
  'jadwal_peserta',
  'jadwal_dosen',
  'ba_dosen',
  'berita_acara_admin',
  'berita_acara_admin_peserta',
  'berita_acara_admin_berkas'
];

export const SINGLE_ROW_INSERT_TABLES = new Set(['uploads', 'log_data']);

export const MAX_BOUND_PARAMS = 100;

const OPERATIONAL_SET = new Set(OPERATIONAL_TABLES_RESTORE);

export function isOperationalTable(name) {
  return OPERATIONAL_SET.has(String(name));
}

export function quoteIdent(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function toHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return toHex(new Uint8Array(buf));
}

export function snapshotChecksumInput(format, version, tables) {
  return JSON.stringify({ format, version, tables });
}

export async function listTableColumns(db, name) {
  const safe = quoteIdent(name);
  const info = await db.prepare('PRAGMA table_info(' + safe + ')').all();
  return (info.results || []).map((c) => String(c.name));
}

export async function tableExists(db, name) {
  const row = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1")
    .bind(String(name))
    .first();
  return Boolean(row && row.name);
}

export async function countOperational(db) {
  const counts = {};
  for (const name of OPERATIONAL_TABLES_DELETE) {
    if (!(await tableExists(db, name))) {
      counts[name] = 0;
      continue;
    }
    const row = await db.prepare('SELECT COUNT(*) AS n FROM ' + quoteIdent(name)).first();
    counts[name] = Number(row && row.n) || 0;
  }
  return counts;
}

async function sqliteSequenceExists(db) {
  const row = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
    .first();
  return Boolean(row && row.name);
}

export async function deleteOperationalData(db) {
  const statements = [];
  for (const name of OPERATIONAL_TABLES_DELETE) {
    if (!(await tableExists(db, name))) continue;
    statements.push(db.prepare('DELETE FROM ' + quoteIdent(name)));
  }
  if (statements.length) await db.batch(statements);

  if (await sqliteSequenceExists(db)) {
    const present = [];
    for (const name of AUTOINCREMENT_TABLES) {
      if (await tableExists(db, name)) present.push("'" + name.replace(/'/g, "''") + "'");
    }
    if (present.length) {
      await db
        .prepare('DELETE FROM sqlite_sequence WHERE name IN (' + present.join(',') + ')')
        .run();
    }
  }
}

export function groupRowsPerStatement(columnCount, tableName) {
  const n = Math.max(1, Number(columnCount) || 1);
  if (SINGLE_ROW_INSERT_TABLES.has(String(tableName))) return 1;
  return Math.max(1, Math.floor(MAX_BOUND_PARAMS / n));
}
