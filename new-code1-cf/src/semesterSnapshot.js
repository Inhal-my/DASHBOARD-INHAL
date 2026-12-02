import { requireAdmin, AUTH_ERROR } from './session.js';
import { recordBackupGate } from './semesterReset.js';
import {
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  OPERATIONAL_TABLES_RESTORE,
  quoteIdent,
  tableExists,
  listTableColumns,
  snapshotChecksumInput,
  sha256Hex
} from './semesterTables.js';

const PAGE_SIZES = { uploads: 25, log_data: 25 };
const DEFAULT_PAGE_SIZE = 500;

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

export function jakartaSnapshotStamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

export function snapshotFileName(now = new Date()) {
  return 'inhal-semester-' + jakartaSnapshotStamp(now) + '.json';
}

async function readTableRows(db, name, columns) {
  const pageSize = PAGE_SIZES[name] || DEFAULT_PAGE_SIZE;
  const rows = [];
  let offset = 0;
  for (;;) {
    const { results } = await db
      .prepare(
        'SELECT * FROM ' + quoteIdent(name) + ' ORDER BY rowid LIMIT ?1 OFFSET ?2'
      )
      .bind(pageSize, offset)
      .all();
    const batch = results || [];
    for (const row of batch) rows.push(columns.map((c) => (row[c] === undefined ? null : row[c])));
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

export async function readOperationalSnapshot(db) {
  const tables = [];
  for (const name of OPERATIONAL_TABLES_RESTORE) {
    if (!(await tableExists(db, name))) continue;
    const columns = await listTableColumns(db, name);
    if (!columns.length) continue;
    const rows = await readTableRows(db, name, columns);
    tables.push({ name, columns, rowCount: rows.length, rows });
  }
  return tables;
}

export async function buildSnapshot(db, now = new Date()) {
  const tables = await readOperationalSnapshot(db);
  const checksum = await sha256Hex(
    snapshotChecksumInput(SNAPSHOT_FORMAT, SNAPSHOT_VERSION, tables)
  );
  return {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    createdAt: nowIso(),
    checksum,
    tables
  };
}

export async function exportSnapshot(db, token) {
  let session;
  try {
    session = await requireAdmin(db, token);
  } catch (e) {
    const msg = e && e.message ? e.message : AUTH_ERROR;
    return { status: 401, json: { success: false, message: msg } };
  }
  try {
    const snapshot = await buildSnapshot(db);
    await recordBackupGate(db, session, 'snapshot-json');
    const filename = snapshotFileName();
    return {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="' + filename + '"',
        'Cache-Control': 'no-store'
      },
      body: JSON.stringify(snapshot),
      snapshot,
      session
    };
  } catch (e) {
    return { status: 500, json: { success: false, message: 'Gagal membuat snapshot data.' } };
  }
}
