import { requireAdmin } from './session.js';
import { verifyPassword } from './password.js';
import { writeAuditLog } from './audit.js';
import {
  RESET_GATE_KEY,
  GATE_TTL_MS,
  RESET_PHRASE,
  countOperational,
  deleteOperationalData
} from './semesterTables.js';

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

export async function readConfig(db, key) {
  const row = await db.prepare('SELECT value FROM config WHERE key = ?1').bind(String(key)).first();
  return row ? String(row.value == null ? '' : row.value) : '';
}

export async function writeConfig(db, key, value) {
  await db
    .prepare(
      'INSERT INTO config (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .bind(String(key), String(value == null ? '' : value))
    .run();
}

export async function clearConfig(db, key) {
  await db.prepare('DELETE FROM config WHERE key = ?1').bind(String(key)).run();
}

export function parseGate(raw) {
  if (!raw) return null;
  try {
    const obj = JSON.parse(String(raw));
    if (!obj || typeof obj !== 'object') return null;
    return obj;
  } catch (e) {
    return null;
  }
}

export async function recordBackupGate(db, session, source) {
  const adminId = session && session.adminId != null ? session.adminId : null;
  const payload = {
    at: Date.now(),
    atIso: nowIso(),
    adminId,
    source: String(source || 'unknown')
  };
  await writeConfig(db, RESET_GATE_KEY, JSON.stringify(payload));
  return payload;
}

export async function getGateState(db, session) {
  const gate = parseGate(await readConfig(db, RESET_GATE_KEY));
  if (!gate || !gate.at) {
    return { ok: false, reason: 'Belum ada unduhan backup penuh. Unduh backup (XLSX cakupan penuh atau snapshot JSON) terlebih dahulu.' };
  }
  const age = Date.now() - Number(gate.at);
  if (!Number.isFinite(age) || age < 0 || age > GATE_TTL_MS) {
    return { ok: false, reason: 'Unduhan backup penuh sudah kedaluwarsa (lebih dari 30 menit).' };
  }
  const gateAdmin = gate.adminId == null ? null : gate.adminId;
  const sessionAdmin = session && session.adminId != null ? session.adminId : null;
  if (gateAdmin != null && sessionAdmin != null && String(gateAdmin) !== String(sessionAdmin)) {
    return { ok: false, reason: 'Backup penuh diunduh oleh admin lain. Unduh ulang backup Anda sendiri.' };
  }
  return {
    ok: true,
    at: Number(gate.at),
    atIso: String(gate.atIso || ''),
    source: String(gate.source || ''),
    expiresInMs: Math.max(0, GATE_TTL_MS - age)
  };
}

export async function verifyAdminPassword(db, password, adminId) {
  const pwd = String(password || '').trim();
  if (!pwd) return false;
  if (adminId != null) {
    const row = await db.prepare('SELECT password FROM admin WHERE id = ?1').bind(adminId).first();
    if (row && (await verifyPassword(pwd, row.password))) return true;
  }
  const { results } = await db.prepare('SELECT password FROM admin').all();
  for (const row of results || []) {
    if (await verifyPassword(pwd, row.password)) return true;
  }
  return false;
}

export async function resetSemester(db, args, ctx) {
  const session = await requireAdmin(db, ctx.token, ctx.session);
  const opts = (args && args[0]) || {};
  const counts = await countOperational(db);
  const gate = await getGateState(db, session);

  if (opts.dryRun) {
    return {
      success: true,
      dryRun: true,
      counts,
      gate: { ok: gate.ok, at: gate.at || null, atIso: gate.atIso || '', source: gate.source || '', reason: gate.reason || '', expiresInMs: gate.expiresInMs || 0 },
      phrase: RESET_PHRASE
    };
  }

  if (String(opts.phrase || '').trim() !== RESET_PHRASE) {
    return { success: false, message: 'Frasa konfirmasi salah. Ketik persis: ' + RESET_PHRASE };
  }
  if (!gate.ok) {
    return { success: false, message: gate.reason };
  }
  if (!(await verifyAdminPassword(db, opts.password, session.adminId))) {
    return { success: false, message: 'Password admin salah.' };
  }

  await deleteOperationalData(db);
  await clearConfig(db, RESET_GATE_KEY);

  await writeAuditLog(db, {
    actor: session.nama || 'Admin',
    action: 'RESET_SEMESTER',
    target: 'database',
    detail: JSON.stringify({ counts, gateSource: gate.source, at: nowIso() }),
    alasan: 'Hapus data operasional untuk semester baru'
  });

  return { success: true, deleted: counts, totals: Object.values(counts).reduce((a, b) => a + b, 0) };
}
