import { requireAdmin } from './session.js';
import { writeAuditLog } from './audit.js';
import {
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  RESTORE_STATE_KEY,
  RESTORE_STATE_TTL_MS,
  RESTORE_PHRASE,
  RESET_GATE_KEY,
  isOperationalTable,
  quoteIdent,
  listTableColumns,
  countOperational,
  deleteOperationalData,
  groupRowsPerStatement
} from './semesterTables.js';
import {
  readConfig,
  writeConfig,
  clearConfig,
  getGateState
} from './semesterReset.js';

const BATCH_GROUP = 20;

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function newRestoreId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
}

async function readState(db) {
  const raw = await readConfig(db, RESTORE_STATE_KEY);
  if (!raw) return null;
  try {
    const state = JSON.parse(raw);
    if (!state || typeof state !== 'object' || !state.id) return null;
    return state;
  } catch (e) {
    return null;
  }
}

async function saveState(db, state) {
  await writeConfig(db, RESTORE_STATE_KEY, JSON.stringify(state));
}

function stateExpired(state) {
  return !state || !state.at || Date.now() - Number(state.at) > RESTORE_STATE_TTL_MS;
}

function normalizeTables(tables) {
  const list = Array.isArray(tables) ? tables : [];
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const name = String(entry.name || '').trim();
    if (!isOperationalTable(name)) continue;
    const columns = Array.isArray(entry.columns) ? entry.columns.map((c) => String(c)) : [];
    let rowCount = Number(entry.rowCount);
    if (!Number.isFinite(rowCount) || rowCount < 0) {
      rowCount = Array.isArray(entry.rows) ? entry.rows.length : 0;
    }
    out.push({ name, columns, rowCount: Math.floor(rowCount) });
  }
  return out;
}

export async function restorePrepare(db, args, ctx) {
  const session = await requireAdmin(db, ctx.token, ctx.session);
  const payload = (args && args[0]) || {};
  const format = String(payload.format || '');
  const version = Number(payload.version);
  if (format !== SNAPSHOT_FORMAT) {
    return { success: false, message: 'Format snapshot tidak dikenali.' };
  }
  if (version !== SNAPSHOT_VERSION) {
    return { success: false, message: 'Versi snapshot tidak didukung (butuh versi ' + SNAPSHOT_VERSION + ').' };
  }

  const provided = normalizeTables(payload.tables);
  if (!provided.length) {
    return { success: false, message: 'Snapshot tidak memuat tabel data operasional yang dikenali.' };
  }

  const expected = {};
  const columnsByTable = {};
  const plan = [];
  for (const entry of provided) {
    const actual = await listTableColumns(db, entry.name);
    if (!actual.length) {
      return { success: false, message: 'Tabel "' + entry.name + '" tidak ditemukan pada database ini.' };
    }
    const columns = entry.columns.length ? entry.columns : actual;
    const missing = columns.filter((c) => !actual.includes(c));
    if (missing.length) {
      return { success: false, message: 'Kolom tidak valid pada tabel "' + entry.name + '": ' + missing.join(', ') };
    }
    expected[entry.name] = entry.rowCount;
    columnsByTable[entry.name] = columns;
    plan.push({ name: entry.name, rowCount: entry.rowCount, columns: columns.length });
  }

  const currentCounts = await countOperational(db);
  const state = {
    id: newRestoreId(),
    at: Date.now(),
    atIso: nowIso(),
    status: 'prepared',
    adminId: session.adminId == null ? null : session.adminId,
    checksum: String(payload.checksum || ''),
    createdAt: String(payload.createdAt || ''),
    expected,
    columns: columnsByTable,
    inserted: {},
    order: plan.map((p) => p.name)
  };
  await saveState(db, state);

  return {
    success: true,
    sessionId: state.id,
    checksum: state.checksum,
    plan,
    currentCounts,
    warnings: [
      'Restore hanya memulihkan data operasional. Data master (mahasiswa, kegiatan, bagian, biaya, config) TIDAK dipulihkan dan harus sudah sesuai sebelum restore.',
      'Data operasional saat ini akan diganti seluruhnya. Pastikan backup/snapshot terbaru sudah diunduh.'
    ]
  };
}

export async function restoreBegin(db, args, ctx) {
  const session = await requireAdmin(db, ctx.token, ctx.session);
  const opts = (args && args[0]) || {};
  const state = await readState(db);
  if (stateExpired(state)) {
    return { success: false, message: 'Sesi restore tidak ditemukan atau sudah kedaluwarsa. Mulai ulang proses restore.' };
  }
  if (String(opts.sessionId || '') !== state.id) {
    return { success: false, message: 'Sesi restore tidak cocok. Mulai ulang proses restore.' };
  }
  if (state.status !== 'prepared') {
    return { success: false, message: 'Sesi restore sudah dimulai atau selesai.' };
  }
  if (String(opts.phrase || '').trim() !== RESTORE_PHRASE) {
    return { success: false, message: 'Frasa konfirmasi salah. Ketik persis: ' + RESTORE_PHRASE };
  }
  if (state.adminId != null && session.adminId != null && String(state.adminId) !== String(session.adminId)) {
    return { success: false, message: 'Sesi restore milik admin lain.' };
  }
  const gate = await getGateState(db, session);
  if (!gate.ok) {
    return { success: false, message: gate.reason };
  }

  const deleted = await countOperational(db);
  await deleteOperationalData(db);

  state.status = 'begun';
  state.begunAt = Date.now();
  state.inserted = {};
  for (const name of state.order) state.inserted[name] = 0;
  await saveState(db, state);

  return { success: true, sessionId: state.id, deleted, order: state.order, gateSource: gate.source };
}

function buildInsertStatements(db, table, columns, rows) {
  const perStmt = groupRowsPerStatement(columns.length, table);
  const colList = columns.map(quoteIdent).join(', ');
  const rowTemplate = '(' + columns.map(() => '?').join(', ') + ')';
  const statements = [];
  for (let i = 0; i < rows.length; i += perStmt) {
    const chunk = rows.slice(i, i + perStmt);
    const sql =
      'INSERT INTO ' + quoteIdent(table) + ' (' + colList + ') VALUES ' +
      chunk.map(() => rowTemplate).join(', ');
    const flat = [];
    for (const row of chunk) for (const value of row) flat.push(value === undefined ? null : value);
    statements.push(db.prepare(sql).bind(...flat));
  }
  return statements;
}

export async function restoreRows(db, args, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const opts = (args && args[0]) || {};
  const state = await readState(db);
  if (stateExpired(state)) {
    return { success: false, message: 'Sesi restore tidak ditemukan atau sudah kedaluwarsa.' };
  }
  if (String(opts.sessionId || '') !== state.id) {
    return { success: false, message: 'Sesi restore tidak cocok.' };
  }
  if (state.status !== 'begun') {
    return { success: false, message: 'Sesi restore belum dimulai.' };
  }
  const table = String(opts.table || '').trim();
  if (!isOperationalTable(table) || !(table in state.expected)) {
    return { success: false, message: 'Tabel tidak termasuk dalam snapshot: ' + (table || '(kosong)') };
  }
  const columns = state.columns[table];
  const rows = Array.isArray(opts.rows) ? opts.rows : [];
  for (let i = 0; i < rows.length; i++) {
    if (!Array.isArray(rows[i]) || rows[i].length !== columns.length) {
      return { success: false, message: 'Baris ke-' + (i + 1) + ' pada tabel ' + table + ' tidak sesuai jumlah kolom (' + columns.length + ').' };
    }
  }
  if (!rows.length) return { success: true, table, inserted: 0, totalInserted: state.inserted[table] || 0 };

  const statements = buildInsertStatements(db, table, columns, rows);
  for (let i = 0; i < statements.length; i += BATCH_GROUP) {
    await db.batch(statements.slice(i, i + BATCH_GROUP));
  }
  state.inserted[table] = (state.inserted[table] || 0) + rows.length;
  await saveState(db, state);
  return { success: true, table, inserted: rows.length, totalInserted: state.inserted[table] };
}

export async function restoreFinish(db, args, ctx) {
  const session = await requireAdmin(db, ctx.token, ctx.session);
  const opts = (args && args[0]) || {};
  const state = await readState(db);
  if (stateExpired(state)) {
    return { success: false, message: 'Sesi restore tidak ditemukan atau sudah kedaluwarsa.' };
  }
  if (String(opts.sessionId || '') !== state.id) {
    return { success: false, message: 'Sesi restore tidak cocok.' };
  }
  if (state.status !== 'begun') {
    return { success: false, message: 'Sesi restore belum dimulai.' };
  }

  const mismatches = [];
  let totalInserted = 0;
  for (const name of state.order) {
    const expected = Number(state.expected[name]) || 0;
    const inserted = Number(state.inserted[name]) || 0;
    totalInserted += inserted;
    if (expected !== inserted) mismatches.push({ table: name, expected, inserted });
  }
  if (mismatches.length) {
    return { success: false, message: 'Jumlah baris belum cocok dengan snapshot.', mismatches };
  }

  await writeAuditLog(db, {
    actor: session.nama || 'Admin',
    action: 'RESTORE_SEMESTER',
    target: 'database',
    detail: JSON.stringify({ checksum: state.checksum, snapshotCreatedAt: state.createdAt, totals: totalInserted, at: nowIso() }),
    alasan: 'Pulihkan data operasional dari snapshot'
  });
  await clearConfig(db, RESTORE_STATE_KEY);
  await clearConfig(db, RESET_GATE_KEY);

  return { success: true, totals: totalInserted, tables: state.order.length };
}
