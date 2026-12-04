import { requireAdmin, requireBagianSession } from '../session.js';
import { getBagianBaStatuses, kegiatanKey, getMasterOptions, resolveBagian12 } from '../read/common.js';
import { nextIdNumber } from '../sequence.js';
import { saveDriveFile, trashDriveFile, parseDriveFileId } from '../drive.js';
import { validateBaCreateInput, validateBaUpdateInput } from '../validation.js';
import { normalizeDosenList, dosenKey, validateDosenAgainstMaster, dosenMasterErrorMessage } from '../dosen.js';
import { writeAuditLog } from '../audit.js';
import {
  ruleForKategori, kategoriFromBagian, applyPerPesertaRule,
  checkMultiSesi, checkMultiBa, loadPengajuanStatusMap
} from './baRules.js';

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function lowsp(v) {
  return str(v).toLowerCase().replace(/\s+/g, ' ').trim();
}

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

const BA_ID_CODE = { berita_acara: 'PEL', berita_acara_admin: 'PEN' };

async function auditBa(db, ctx, action, baId, detail) {
  try {
    await writeAuditLog(db, {
      actor: str(ctx && ctx.session && ctx.session.nama) || 'Sistem',
      action: action,
      target: baId,
      detail: JSON.stringify(detail || {}),
      alasan: ''
    });
  } catch {
    // Audit BA bersifat best-effort; kegagalan sudah dicatat oleh writeAuditLog.
  }
}

async function auditRule(db, ctx, action, target, detail) {
  try {
    await writeAuditLog(db, {
      actor: str(ctx && ctx.session && ctx.session.nama) || 'Sistem',
      action: action,
      target: str(target),
      detail: JSON.stringify(detail || {}),
      alasan: str(detail && detail.alasan)
    });
  } catch {
    // Audit bersifat best-effort.
  }
}

export async function nextBaId(db, table) {
  const year = new Date().getFullYear();
  const code = BA_ID_CODE[table];
  const prefix = code ? 'BA-' + code + '-' + year + '-' : 'BA-' + year + '-';
  const { results } = await db.prepare(`SELECT ba_id FROM ${table}`).all();
  let max = 0;
  for (const r of results || []) {
    const id = str(r.ba_id);
    if (id.indexOf(prefix) !== 0) continue;
    const n = parseInt(id.slice(prefix.length), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  const n = await nextIdNumber(db, 'ba:' + prefix, max);
  return prefix + String(n).padStart(4, '0');
}

function normalizeBaPeserta(payload) {
  const raw = payload && payload.peserta ? payload.peserta : [];
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const p of raw) {
    const npm = str(p && p.npm);
    const nama = str((p && p.namaLengkap) || (p && p.nama));
    if (npm || nama) {
      out.push({
        idPengajuan: str(p && p.idPengajuan),
        npm: npm,
        namaLengkap: nama,
        blok: str(p && p.blok),
        statusPengajuan: str((p && p.statusPengajuan) || (p && p.status))
      });
    }
  }
  return out;
}

async function resolveBaPesertaFromDetail(db, payload) {
  const jenis = lowsp(payload && payload.jenis);
  const pilihan = lowsp(payload && payload.pilihan);
  const detailText = lowsp(payload && payload.detail);
  const blok = str(payload && payload.blok).replace(/\s+/g, ' ');
  if (!jenis && !pilihan && !detailText) return [];

  const details = (await db.prepare('SELECT * FROM detail_kegiatan').all()).results || [];
  const idSet = new Set();
  for (const d of details) {
    if (lowsp(d.jenis_kegiatan) !== jenis) continue;
    if (lowsp(d.pilihan) !== pilihan) continue;
    if (lowsp(d.detail) !== detailText) continue;
    const id = str(d.id_pengajuan);
    if (id) idSet.add(id);
  }
  if (!idSet.size) return [];

  const pengajuan = (await db.prepare('SELECT * FROM pengajuan').all()).results || [];
  const out = [];
  for (const p of pengajuan) {
    const id = str(p.id_pengajuan);
    if (!idSet.has(id)) continue;
    if (str(p.blok).replace(/\s+/g, ' ') !== blok) continue;
    const npm = str(p.npm);
    const nama = str(p.nama_lengkap);
    if (npm || nama) {
      out.push({ npm: npm, namaLengkap: nama, blok: str(p.blok), statusPengajuan: str(p.status) });
    }
  }
  out.sort((a, b) => a.npm.toLowerCase().localeCompare(b.npm.toLowerCase()));
  return out;
}

export async function validateBaPesertaStatus(db, peserta, statusMap) {
  const allowed = await getBagianBaStatuses(db);
  const map = statusMap || await loadPengajuanStatusMap(db);
  const blocked = [];
  for (const p of peserta) {
    const pid = str(p.idPengajuan);
    const st = (pid && map[pid] !== undefined) ? map[pid] : str(p.statusPengajuan);
    if (st && allowed.indexOf(st) === -1) {
      blocked.push((p.namaLengkap || p.npm) + ' (' + st + ')');
    }
  }
  return blocked;
}

export async function validateBaPesertaKegiatan(db, peserta, bagian, blok, namaKegiatan) {
  const key = kegiatanKey(bagian, str(blok), str(namaKegiatan));
  const pengajuan = (await db.prepare('SELECT id_pengajuan, blok FROM pengajuan').all()).results || [];
  const pMap = {};
  for (const p of pengajuan) pMap[str(p.id_pengajuan)] = p;
  const details = (await db.prepare('SELECT * FROM detail_kegiatan').all()).results || [];
  const detailMap = {};
  for (const d of details) {
    const pid = str(d.id_pengajuan);
    if (!pid) continue;
    if (!detailMap[pid]) detailMap[pid] = [];
    detailMap[pid].push(d);
  }
  const labs = await getMasterOptions(db, 'Lab');
  const problems = [];
  const seen = new Set();
  for (const p of peserta) {
    const pid = str(p.idPengajuan);
    const label = str(p.namaLengkap) || str(p.npm) || pid || '(tanpa identitas)';
    if (!pid) { problems.push(label + ' (ID pengajuan kosong)'); continue; }
    if (!pMap[pid]) { problems.push(label + ' (tidak ditemukan)'); continue; }
    if (seen.has(pid)) { problems.push(label + ' (duplikat)'); continue; }
    seen.add(pid);
    if (str(pMap[pid].blok).replace(/\s+/g, ' ') !== str(blok).replace(/\s+/g, ' ')) {
      problems.push(label + ' (blok tidak sesuai)');
      continue;
    }
    let matches = false;
    for (const d of detailMap[pid] || []) {
      const jenis = str(d.jenis_kegiatan);
      const nama = str(d.pilihan) + (str(d.detail) ? ' - ' + str(d.detail) : '');
      const dBagian = lowsp(jenis) === 'praktikum'
        ? (resolveBagian12('Praktikum', str(d.pilihan), nama, labs) || 'Praktikum')
        : jenis;
      if (kegiatanKey(dBagian, str(blok), nama) === key) { matches = true; break; }
    }
    if (!matches) problems.push(label + ' (kegiatan tidak sesuai)');
  }
  return problems;
}

function buildPersistBaStmts(db, table, pesertaTable, payload, meta) {
  const ts = nowIso();
  const cols = {
    timestamp: ts,
    ba_id: meta.baId,
    bagian: meta.bagian,
    blok: str(payload.blok),
    nama_kegiatan: str(payload.namaKegiatan),
    tanggal_pelaksanaan: str(payload.tanggalPelaksanaan),
    jam: str(payload.jam),
    jumlah_peserta: payload.__jumlah,
    file_name: meta.fileName,
    file_url: meta.fileUrl,
    catatan: str(payload.catatan),
    sumber: payload.__sumber,
    kegiatan_key: meta.kegiatanKey
  };
  if (meta.withDosen) cols.dosen = str(payload.dosen);
  if (meta.withLabel) cols.label = str(payload.label);
  if (meta.withJadwal) cols.jadwal_id = str(payload.jadwalId);
  const keys = Object.keys(cols);
  const placeholders = keys.map((_, i) => '?' + (i + 1)).join(', ');
  const key = meta.allowMultiple ? '' : str(meta.kegiatanKey);
  const insertBa = key
    ? db.prepare(
      `INSERT INTO ${table} (${keys.join(', ')}) SELECT ${placeholders} ` +
      `WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE kegiatan_key = ?${keys.length + 1})`
    ).bind(...keys.map((k) => cols[k]), key)
    : db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`).bind(...keys.map((k) => cols[k]));
  const stmts = [insertBa];
  for (const p of payload.__peserta) {
    stmts.push(
      db.prepare(
        `INSERT INTO ${pesertaTable} (timestamp, ba_id, id_pengajuan, npm, nama_lengkap, blok, bagian, status_pengajuan) ` +
        `SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE EXISTS (SELECT 1 FROM ${table} WHERE ba_id = ?2)`
      ).bind(ts, meta.baId, str(p.idPengajuan), p.npm, p.namaLengkap, p.blok, meta.bagian, p.statusPengajuan)
    );
  }
  return stmts;
}

async function persistBa(db, table, pesertaTable, payload, meta) {
  await db.batch(buildPersistBaStmts(db, table, pesertaTable, payload, meta));
}

function pelaksanaanValue(tanggal, jam) {
  const tgl = str(tanggal);
  const j = str(jam);
  return tgl && j ? (tgl + 'T' + j) : tgl;
}

function buildSyncStmts(db, peserta, dosen, tanggal, jam) {
  const value = pelaksanaanValue(tanggal, jam);
  const ts = nowIso();
  const stmts = [];
  for (const p of peserta) {
    const id = str(p.idPengajuan);
    if (!id) continue;
    stmts.push(
      db.prepare('UPDATE pengajuan SET dosen = ?1, tanggal_pelaksanaan = ?2, updated_at = ?3 WHERE id_pengajuan = ?4')
        .bind(str(dosen), value, ts, id)
    );
  }
  return stmts;
}

async function syncPengajuanPelaksanaan(db, peserta, dosen, tanggal, jam) {
  const stmts = buildSyncStmts(db, peserta, dosen, tanggal, jam);
  if (stmts.length) await db.batch(stmts);
}

const MAX_BA_SESI = 50;

// Satu BA Pelaksanaan boleh mencakup beberapa sesi jadwal. Klien mengirim
// `jadwalIds` (array); `jadwalId` tunggal tetap diterima untuk kompatibilitas.
export function normalizeJadwalIds(payload) {
  const p = payload || {};
  const raw = Array.isArray(p.jadwalIds) ? p.jadwalIds.slice() : [];
  if (!raw.length && p.jadwalId) raw.push(p.jadwalId);
  const out = [];
  for (const value of raw) {
    const id = str(value);
    if (!id || out.indexOf(id) !== -1) continue;
    out.push(id);
  }
  return out;
}

function sesiTanggal(jd) {
  return str(jd && jd.tanggal).slice(0, 10);
}

function compareSesi(a, b) {
  return sesiTanggal(a).localeCompare(sesiTanggal(b))
    || str(a && a.jam).localeCompare(str(b && b.jam))
    || str(a && a.jadwal_id).localeCompare(str(b && b.jadwal_id));
}

export function sesiLabel(sesi) {
  return (sesi || []).map((jd) => {
    const tgl = sesiTanggal(jd) || '(tanpa tanggal)';
    const jam = str(jd && jd.jam);
    return jam ? tgl + ' ' + jam : tgl;
  }).join(', ');
}

async function findSesiLink(db, jadwalId, excludeBaId) {
  const excluded = str(excludeBaId);
  const { results } = await db.prepare(
    'SELECT s.ba_id, s.jadwal_id FROM berita_acara_sesi s ' +
    'JOIN berita_acara a ON a.ba_id = s.ba_id ' +
    "WHERE s.jadwal_id = ?1 AND COALESCE(a.archived_at, '') = '' " +
    'UNION ALL SELECT ba_id, jadwal_id FROM berita_acara ' +
    "WHERE jadwal_id = ?1 AND COALESCE(archived_at, '') = ''"
  ).bind(jadwalId).all();
  for (const row of results || []) {
    const baId = str(row.ba_id);
    if (!baId || baId === excluded) continue;
    return baId;
  }
  return '';
}

async function resolveBaSesi(db, options) {
  const ids = options.jadwalIds || [];
  if (!ids.length) return { ok: true, sesi: [] };
  if (ids.length > MAX_BA_SESI) {
    return { ok: false, message: 'Sesi maksimal ' + MAX_BA_SESI + ' jadwal per berita acara.' };
  }
  const key = str(options.kegiatanKey);
  const sesi = [];
  for (const id of ids) {
    const jd = await db.prepare('SELECT * FROM jadwal_pelaksanaan WHERE jadwal_id = ?1').bind(id).first();
    if (!jd || Number(jd.active) !== 1) {
      return { ok: false, message: 'Jadwal pelaksanaan tidak ditemukan atau sudah dibatalkan.' };
    }
    const jadwalKey = str(jd.kegiatan_key) || kegiatanKey(str(jd.bagian), str(jd.blok), str(jd.nama_kegiatan));
    if (jadwalKey !== key) {
      return { ok: false, message: 'Jadwal pelaksanaan tidak sesuai dengan kegiatan berita acara.' };
    }
    const linked = await findSesiLink(db, id, options.excludeBaId);
    if (linked) {
      return { ok: false, message: 'Berita acara untuk jadwal ini sudah ada (' + linked + ').' };
    }
    sesi.push(jd);
  }
  sesi.sort(compareSesi);

  const tanggal = str(options.tanggal).slice(0, 10);
  const firstTanggal = sesiTanggal(sesi[0]);
  if (tanggal && firstTanggal && tanggal !== firstTanggal) {
    return {
      ok: false,
      message: 'Tanggal BA harus sama dengan tanggal sesi paling awal (' + sesiLabel(sesi.slice(0, 1)) + ').'
    };
  }
  if (sesi.length > 1 && options.kategori) {
    const rule = await ruleForKategori(db, options.kategori);
    const check = checkMultiSesi(rule, sesi, options.overridePayload, str(options.kategori));
    if (!check.ok) return check;
    if (check.override) return { ok: true, sesi: sesi, override: check.override, alasan: check.alasan };
  }
  return { ok: true, sesi: sesi };
}

function buildBaSesiStmts(db, baId, sesi) {
  const ts = nowIso();
  return (sesi || []).map((jd, index) => db.prepare(
    'INSERT INTO berita_acara_sesi (timestamp, ba_id, jadwal_id, urutan) VALUES (?1, ?2, ?3, ?4)'
  ).bind(ts, baId, str(jd.jadwal_id), index + 1));
}

function buildBaDosenStmts(db, baId, list, ts) {
  const stamp = ts || nowIso();
  const stmts = [db.prepare('DELETE FROM ba_dosen WHERE ba_id = ?1').bind(baId)];
  (list || []).forEach((nama, index) => {
    stmts.push(
      db.prepare(
        'INSERT INTO ba_dosen (timestamp, ba_id, nama, nama_key, urutan) VALUES (?1,?2,?3,?4,?5)'
      ).bind(stamp, baId, nama, dosenKey(nama), index + 1)
    );
  });
  return stmts;
}

async function loadJadwalDosenList(db, jadwalIds) {
  const ids = (jadwalIds || []).map(str).filter(Boolean);
  if (!ids.length) return [];
  const placeholders = ids.map((_, i) => '?' + (i + 1)).join(', ');
  const { results } = await db.prepare(
    'SELECT jadwal_id, nama FROM jadwal_dosen WHERE jadwal_id IN (' + placeholders + ') ORDER BY urutan, id'
  ).bind(...ids).all();
  return normalizeDosenList((results || []).map((r) => r.nama));
}

// Daftar dosen BA: gabungan unik dosen semua sesi jadwal; bila BA tidak punya
// sesi, pakai dosen yang dikirim klien.
async function resolveBaDosenList(db, payloadDosenList, sesi) {
  const fromSesi = await loadJadwalDosenList(db, (sesi || []).map((jd) => jd.jadwal_id));
  if (fromSesi.length) return { list: fromSesi, fromSesi: true };
  return { list: normalizeDosenList(payloadDosenList), fromSesi: false };
}

async function checkBaDosenMaster(db, list, existing) {
  const master = await getMasterOptions(db, 'Dosen');
  const result = validateDosenAgainstMaster(list, master, existing);
  if (result.invalid.length) return { ok: false, message: dosenMasterErrorMessage(result.invalid) };
  return { ok: true, list: result.list };
}

// Daftar dosen BA yang tersimpan; fallback ke kolom dosen tunggal lama.
async function loadBaDosenList(db, baId, fallbackDosen) {
  const { results } = await db.prepare(
    'SELECT nama FROM ba_dosen WHERE ba_id = ?1 ORDER BY urutan, id'
  ).bind(str(baId)).all();
  const list = normalizeDosenList((results || []).map((r) => r.nama));
  if (list.length) return list;
  return normalizeDosenList(fallbackDosen);
}

// Sesi tersimpan untuk satu BA; fallback ke kolom lama berita_acara.jadwal_id
// agar BA yang dibuat sebelum migrasi tetap terbaca.
async function loadBaSesiRows(db, baId) {
  const { results } = await db.prepare(
    'SELECT jadwal_id FROM berita_acara_sesi WHERE ba_id = ?1 ORDER BY urutan, id'
  ).bind(baId).all();
  const ids = (results || []).map((r) => str(r.jadwal_id)).filter(Boolean);
  if (!ids.length) {
    const ba = await db.prepare('SELECT jadwal_id FROM berita_acara WHERE ba_id = ?1').bind(baId).first();
    const legacy = str(ba && ba.jadwal_id);
    if (legacy) ids.push(legacy);
  }
  const sesi = [];
  for (const jadwalId of ids) {
    const jd = await db.prepare('SELECT * FROM jadwal_pelaksanaan WHERE jadwal_id = ?1').bind(jadwalId).first();
    if (jd) sesi.push(jd);
  }
  sesi.sort(compareSesi);
  return sesi;
}

// Sinkronisasi pengajuan memakai nilai sesi masing-masing peserta agar BA
// multi-sesi tidak menimpa tanggal/jam sesi lain dengan nilai BA.
async function buildSesiSyncStmts(db, peserta, sesi, fallback) {
  const list = sesi || [];
  if (!list.length) {
    return buildSyncStmts(db, peserta, fallback.dosen, fallback.tanggal, fallback.jam);
  }
  const order = {};
  list.forEach((jd, index) => { order[str(jd.jadwal_id)] = index; });
  const byJadwal = {};
  for (const jd of list) byJadwal[str(jd.jadwal_id)] = jd;

  const rows = (await db.prepare('SELECT jadwal_id, id_pengajuan FROM jadwal_peserta').all()).results || [];
  const sesiOfPeserta = {};
  for (const row of rows) {
    const jid = str(row.jadwal_id);
    const pid = str(row.id_pengajuan);
    if (!pid || order[jid] === undefined) continue;
    if (sesiOfPeserta[pid] === undefined || order[jid] < order[sesiOfPeserta[pid]]) {
      sesiOfPeserta[pid] = jid;
    }
  }

  const stmts = [];
  for (const p of peserta || []) {
    const pid = str(p.idPengajuan);
    if (!pid) continue;
    const jd = byJadwal[sesiOfPeserta[pid]] || null;
    const dosen = jd ? (str(jd.dosen) || fallback.dosen) : fallback.dosen;
    const tanggal = jd ? str(jd.tanggal) : fallback.tanggal;
    const jam = jd ? str(jd.jam) : fallback.jam;
    stmts.push(...buildSyncStmts(db, [p], dosen, tanggal, jam));
  }
  return stmts;
}

// Lengkapi roster peserta per sesi untuk BA baru/multi-sesi. Sesi yang sudah
// diatur manual tidak ditimpa; sesi hasil backfill dilengkapi tanpa mengubah
// status kehadiran yang sudah ada.
async function buildBaPesertaSesiSyncStmts(db, baId, peserta, sesi, ts) {
  const list = (sesi || []).map((jd) => str(jd.jadwal_id)).filter(Boolean);
  if (!list.length) return [];
  const roster = (peserta || []).map((p) => ({
    idPengajuan: str(p && p.idPengajuan),
    npm: str(p && p.npm),
    namaLengkap: str(p && (p.namaLengkap || p.nama)),
    blok: str(p && p.blok)
  })).filter((p) => p.npm);
  const nps = new Set(roster.map((p) => p.npm));
  const rows = (await db.prepare(
    'SELECT jadwal_id, npm, sumber FROM ba_peserta_sesi WHERE ba_id = ?1'
  ).bind(str(baId)).all()).results || [];
  const existingBy = {};
  const manualBy = {};
  const stmts = [];
  for (const r of rows) {
    const jid = str(r.jadwal_id);
    const npm = str(r.npm);
    if (!existingBy[jid]) existingBy[jid] = new Set();
    if (str(r.sumber) && str(r.sumber) !== 'backfill') manualBy[jid] = true;
    if (!npm) continue;
    if (nps.has(npm)) {
      existingBy[jid].add(npm);
    } else {
      stmts.push(db.prepare(
        'DELETE FROM ba_peserta_sesi WHERE ba_id = ?1 AND jadwal_id = ?2 AND npm = ?3'
      ).bind(str(baId), jid, npm));
    }
  }
  const stamp = ts || nowIso();
  for (const jid of list) {
    const seen = existingBy[jid] || new Set();
    if (!manualBy[jid]) {
      for (const p of roster) {
        if (seen.has(p.npm)) continue;
        seen.add(p.npm);
        stmts.push(db.prepare(
          'INSERT OR IGNORE INTO ba_peserta_sesi (timestamp, ba_id, jadwal_id, id_pengajuan, npm, nama_lengkap, status_hadir, sumber, created_at, updated_at) ' +
          'VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?1,?1)'
        ).bind(stamp, str(baId), jid, p.idPengajuan, p.npm, p.namaLengkap, 'Belum', 'backfill'));
      }
    }
    stmts.push(db.prepare(
      'UPDATE berita_acara_sesi SET jumlah_peserta_snapshot = ?1 WHERE ba_id = ?2 AND jadwal_id = ?3'
    ).bind(seen.size, str(baId), jid));
  }
  return stmts;
}

async function loadJadwalPesertaIdsForKegiatan(db, baKey) {
  const rows = (await db.prepare(
    'SELECT jp.id_pengajuan, jd.bagian, jd.blok, jd.nama_kegiatan, jd.kegiatan_key ' +
    'FROM jadwal_peserta jp JOIN jadwal_pelaksanaan jd ON jd.jadwal_id = jp.jadwal_id ' +
    'WHERE jd.active = 1'
  ).all()).results || [];
  const ids = new Set();
  for (const row of rows) {
    const key = str(row.kegiatan_key) || kegiatanKey(str(row.bagian), str(row.blok), str(row.nama_kegiatan));
    if (key === baKey) ids.add(str(row.id_pengajuan));
  }
  return ids;
}

// Peserta yang belum punya jadwal pada kegiatan ini dijadwalkan ke sesi
// terpilih paling awal. Hanya dipakai alur buat BA baru dan bila klien
// mengirim flag eksplisit, supaya endpoint lama tetap kompatibel.
async function planAutoJadwalPeserta(db, peserta, sesi, baKey, payload) {
  if (!payload || payload.autoJadwalkanBelumDijadwalkan !== true) {
    return { ok: true, stmts: [], count: 0, targetJadwalId: '' };
  }
  const scheduled = await loadJadwalPesertaIdsForKegiatan(db, baKey);
  const pending = (peserta || []).filter((p) => {
    const id = str(p.idPengajuan);
    return id && !scheduled.has(id);
  });
  if (!pending.length) return { ok: true, stmts: [], count: 0, targetJadwalId: '' };
  if (!sesi.length) {
    return {
      ok: false,
      message: 'Pilih minimal satu sesi jadwal agar peserta belum dijadwalkan dapat dijadwalkan otomatis.'
    };
  }
  const target = sesi[0];
  const targetJadwalId = str(target.jadwal_id);
  const ts = nowIso();
  const stmts = pending.map((p) => db.prepare(
    'INSERT INTO jadwal_peserta (timestamp, jadwal_id, id_pengajuan, npm, nama_lengkap, blok, status_pengajuan) ' +
    'SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE NOT EXISTS (' +
    'SELECT 1 FROM jadwal_peserta WHERE jadwal_id = ?2 AND id_pengajuan = ?3)'
  ).bind(ts, targetJadwalId, str(p.idPengajuan), str(p.npm), str(p.namaLengkap), str(p.blok), str(p.statusPengajuan)));
  return { ok: true, stmts: stmts, count: stmts.length, targetJadwalId: targetJadwalId };
}

export async function saveBeritaAcaraAdmin(db, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const p = payload || {};
  const input = validateBaCreateInput(p);
  if (!input.ok) return { success: false, message: input.message };
  const baId = await nextBaId(db, 'berita_acara_admin');
  const bagian = str(p.bagian) || 'Admin';

  const key = kegiatanKey(bagian, str(p.blok), str(p.namaKegiatan));
  const dup = await db.prepare('SELECT ba_id FROM berita_acara_admin WHERE kegiatan_key = ?1').bind(key).first();
  if (dup) {
    return { success: false, message: 'Upload dibatalkan: sudah ada berita acara pendukung untuk kegiatan ini.' };
  }

  let peserta = await resolveBaPesertaFromDetail(db, p);
  if (!peserta.length) peserta = normalizeBaPeserta(p);
  if (!peserta.length) {
    return { success: false, message: 'Upload dibatalkan: tidak ada peserta pada berita acara ini. Pilih minimal satu peserta.' };
  }

  let fileUrl = '';
  let fileName = '';
  if (p.file && p.file.data) {
    const up = await saveDriveFile(ctx.env, p.file, 'ba-admin-' + baId);
    if (!up.ok) return { success: false, message: up.message };
    fileUrl = up.url;
    fileName = up.name || '';
  }

  p.__peserta = peserta;
  p.__jumlah = peserta.length;
  p.__sumber = 'Admin';
  await persistBa(db, 'berita_acara_admin', 'berita_acara_admin_peserta', p, {
    baId: baId, bagian: bagian, fileName: fileName, fileUrl: fileUrl,
    kegiatanKey: key, withDosen: false
  });
  await auditBa(db, ctx, 'BA_CREATE', baId, { jenis: 'Pendukung', bagian: bagian, jumlahPeserta: peserta.length });

  return { success: true, baId: baId, message: 'Berita acara berhasil diunggah.' };
}

async function resolveBaPesertaByIds(db, ids) {
  const list = Array.from(new Set((ids || []).map(str).filter(Boolean)));
  const pengajuan = (await db.prepare('SELECT * FROM pengajuan').all()).results || [];
  const pMap = {};
  for (const p of pengajuan) pMap[str(p.id_pengajuan)] = p;
  const peserta = [];
  const missing = [];
  for (const id of list) {
    const p = pMap[id];
    if (!p) { missing.push(id); continue; }
    peserta.push({
      idPengajuan: id,
      npm: str(p.npm),
      namaLengkap: str(p.nama_lengkap),
      blok: str(p.blok),
      statusPengajuan: str(p.status)
    });
  }
  return { peserta, missing };
}

// Bagian boleh mengoreksi peserta BA Pelaksanaan. Payload boleh berisi daftar
// peserta lengkap (`peserta`, sama seperti saat upload) atau hanya ID
// pengajuan (`pesertaIds`); identitas yang kosong dilengkapi dari tabel
// pengajuan supaya baris peserta BA selalu utuh.
async function resolveBaPesertaInput(db, payload) {
  const p = payload || {};
  const raw = Array.isArray(p.peserta) ? p.peserta : [];
  if (raw.length) {
    const list = normalizeBaPeserta({ peserta: raw });
    if (list.length) {
      const resolved = await resolveBaPesertaByIds(db, list.map((x) => x.idPengajuan).filter(Boolean));
      const map = {};
      for (const x of resolved.peserta) map[x.idPengajuan] = x;
      return list.map((x) => {
        const ref = map[x.idPengajuan] || {};
        return {
          idPengajuan: x.idPengajuan,
          npm: x.npm || ref.npm || '',
          namaLengkap: x.namaLengkap || ref.namaLengkap || '',
          blok: x.blok || ref.blok || '',
          statusPengajuan: x.statusPengajuan || ref.statusPengajuan || ''
        };
      });
    }
  }
  const ids = Array.isArray(p.pesertaIds) ? p.pesertaIds : [];
  return (await resolveBaPesertaByIds(db, ids)).peserta;
}

async function buildRestorePengajuanStmts(db, ids, excludeBaId) {
  const ts = nowIso();
  const stmts = [];
  for (const pid of ids) {
    const next = await db.prepare(
      'SELECT a.dosen, a.tanggal_pelaksanaan, a.jam FROM berita_acara_peserta p ' +
      'JOIN berita_acara a ON a.ba_id = p.ba_id ' +
      'WHERE p.id_pengajuan = ?1 AND p.ba_id <> ?2 ' +
      "AND COALESCE(a.archived_at, '') = '' " +
      'ORDER BY a.timestamp DESC, a.ba_id DESC LIMIT 1'
    ).bind(pid, excludeBaId).first();
    stmts.push(
      db.prepare('UPDATE pengajuan SET dosen = ?1, tanggal_pelaksanaan = ?2, updated_at = ?3 WHERE id_pengajuan = ?4')
        .bind(next ? str(next.dosen) : '', next ? pelaksanaanValue(next.tanggal_pelaksanaan, next.jam) : '', ts, pid)
    );
  }
  return stmts;
}

export async function deleteBeritaAcaraAdmin(db, baId, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };

  const existing = await db.prepare('SELECT ba_id, file_url, base_file_url FROM berita_acara_admin WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };

  const berkas = (await db.prepare('SELECT file_url FROM berita_acara_admin_berkas WHERE ba_id = ?1').bind(id).all()).results || [];
  await db.batch([
    db.prepare('DELETE FROM berita_acara_admin_berkas WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_admin_peserta WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_admin WHERE ba_id = ?1').bind(id)
  ]);

  const fileIds = [];
  for (const url of [existing.file_url, existing.base_file_url].concat(berkas.map((r) => r.file_url))) {
    const fileId = parseDriveFileId(url);
    if (fileId && fileIds.indexOf(fileId) === -1) fileIds.push(fileId);
  }
  for (const fileId of fileIds) await trashDriveFile(ctx.env, fileId);
  await auditBa(db, ctx, 'BA_DELETE', id, { jenis: 'Pendukung' });

  return { success: true, message: 'Berita acara berhasil dihapus.' };
}

export async function updateBeritaAcaraAdmin(db, baId, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const p = payload || {};
  const input = validateBaUpdateInput(p);
  if (!input.ok) return { success: false, message: input.message };
  const existing = await db.prepare('SELECT * FROM berita_acara_admin WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };

  const tanggal = p.tanggal !== undefined ? str(p.tanggal) : str(existing.tanggal_pelaksanaan);
  if (!tanggal) return { success: false, message: 'Tanggal pelaksanaan wajib diisi.' };

  const vals = [
    tanggal,
    p.jam !== undefined ? str(p.jam) : str(existing.jam),
    p.catatan !== undefined ? str(p.catatan) : str(existing.catatan)
  ];
  await db.prepare('UPDATE berita_acara_admin SET tanggal_pelaksanaan = ?1, jam = ?2, catatan = ?3 WHERE ba_id = ?4').bind(...vals, id).run();
  await auditBa(db, ctx, 'BA_UPDATE', id, { jenis: 'Pendukung', tanggal: tanggal, jam: vals[1] });
  return { success: true, message: 'Berita acara pendukung diperbarui.' };
}

export async function deleteBeritaAcaraBagian(db, baId, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };

  const existing = await db.prepare('SELECT ba_id, file_url FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };

  const peserta = (await db.prepare('SELECT id_pengajuan FROM berita_acara_peserta WHERE ba_id = ?1').bind(id).all()).results || [];
  const ids = Array.from(new Set(peserta.map((r) => str(r.id_pengajuan)).filter(Boolean)));
  const syncs = await buildRestorePengajuanStmts(db, ids, id);

  await db.batch([
    ...syncs,
    db.prepare('DELETE FROM ba_dosen WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_sesi WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_peserta WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara WHERE ba_id = ?1').bind(id)
  ]);

  const fileId = parseDriveFileId(existing.file_url);
  if (fileId) await trashDriveFile(ctx.env, fileId);
  await auditBa(db, ctx, 'BA_DELETE', id, { jenis: 'Pelaksanaan' });

  return { success: true, message: 'Berita acara berhasil dihapus.' };
}

// Bagian boleh membatalkan BA draft yang belum berberkas (mis. salah kegiatan
// atau salah peserta). BA yang sudah berberkas hanya admin dashboard yang boleh
// menghapus, supaya bukti pelaksanaan tidak hilang dari sisi Bagian.
export async function deleteDraftBeritaAcaraBagian(db, baId, kategori, ctx) {
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };

  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };
  await requireBagianSession(db, kategori, existing.bagian, ctx.token, ctx.session);

  if (str(existing.file_url)) {
    return { success: false, message: 'BA yang sudah berberkas hanya dapat dihapus oleh admin dashboard.' };
  }

  const peserta = (await db.prepare('SELECT id_pengajuan FROM berita_acara_peserta WHERE ba_id = ?1').bind(id).all()).results || [];
  const ids = Array.from(new Set(peserta.map((r) => str(r.id_pengajuan)).filter(Boolean)));
  const syncs = await buildRestorePengajuanStmts(db, ids, id);

  await db.batch([
    ...syncs,
    db.prepare('DELETE FROM ba_dosen WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_sesi WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara_peserta WHERE ba_id = ?1').bind(id),
    db.prepare('DELETE FROM berita_acara WHERE ba_id = ?1').bind(id)
  ]);

  await auditBa(db, ctx, 'BA_DELETE', id, { jenis: 'Pelaksanaan', oleh: 'Bagian', jumlahPeserta: ids.length });
  return { success: true, message: 'Draft berita acara berhasil dihapus.' };
}

export async function saveBeritaAcaraBagian(db, payload, kategori, ctx) {
  const p = payload || {};
  await requireBagianSession(db, kategori, p.bagian, ctx.token, ctx.session);
  const input = validateBaCreateInput(p);
  if (!input.ok) return { success: false, message: input.message };
  const bagian = str(p.bagian) || str(kategori);

  let peserta = normalizeBaPeserta(p);
  if (!peserta.length) {
    return { success: false, message: 'Upload dibatalkan: tidak ada peserta pada berita acara ini. Pilih minimal satu peserta.' };
  }

  const rule = await ruleForKategori(db, kategori);
  const statusMap = await loadPengajuanStatusMap(db);
  const per = applyPerPesertaRule(rule, peserta, statusMap, str(kategori));
  if (!per.ok) {
    return { success: false, message: per.message, rule: per.rule, allowOverride: per.allowOverride };
  }
  const deferred = per.deferred || [];
  peserta = per.peserta;
  if (!peserta.length) {
    return { success: false, message: 'Upload dibatalkan: tidak ada peserta final (ACC) pada berita acara ini.' };
  }

  const invalidPeserta = await validateBaPesertaKegiatan(db, peserta, bagian, p.blok, p.namaKegiatan);
  if (invalidPeserta.length) {
    return {
      success: false,
      message: 'Upload dibatalkan: peserta tidak sesuai dengan kegiatan BA — ' + invalidPeserta.join(', ') + '. Muat ulang data terlebih dahulu.'
    };
  }

  if (per.mode === 'bebas') {
    const blocked = await validateBaPesertaStatus(db, peserta, statusMap);
    if (blocked.length) {
      const allowed = await getBagianBaStatuses(db);
      return {
        success: false,
        message: 'Upload dibatalkan: peserta belum berstatus ' + allowed.join(' / ') + ' — ' + blocked.join(', ') + '. Muat ulang data terlebih dahulu.'
      };
    }
  }

  const baKey = kegiatanKey(bagian, str(p.blok), str(p.namaKegiatan));
  const multiBa = await checkMultiBa(db, {
    rule, kegiatanKey: baKey, tanggal: p.tanggalPelaksanaan, payload: p, label: str(kategori)
  });
  if (!multiBa.ok) {
    return { success: false, message: multiBa.message, rule: multiBa.rule, allowOverride: multiBa.allowOverride };
  }
  const sesiResult = await resolveBaSesi(db, {
    jadwalIds: normalizeJadwalIds(p),
    kegiatanKey: baKey,
    tanggal: p.tanggalPelaksanaan,
    kategori: kategori,
    overridePayload: p
  });
  if (!sesiResult.ok) {
    return { success: false, message: sesiResult.message, rule: sesiResult.rule, allowOverride: sesiResult.allowOverride };
  }
  const sesi = sesiResult.sesi;

  const autoJadwal = await planAutoJadwalPeserta(db, peserta, sesi, baKey, p);
  if (!autoJadwal.ok) return { success: false, message: autoJadwal.message };

  // Daftar dosen BA: gabungan sesi jadwal (sumber kebenaran), fallback input klien.
  // Divalidasi sebelum unggah berkas agar BA tanpa dosen tidak meninggalkan file yatim.
  const resolvedDosen = await resolveBaDosenList(db, normalizeDosenList(p.dosenList, p.dosen), sesi);
  let dosenList = resolvedDosen.list;
  if (!dosenList.length) {
    return { success: false, message: 'Upload dibatalkan: dosen BA Pelaksanaan wajib diisi. Pilih minimal satu dosen.' };
  }
  if (!resolvedDosen.fromSesi) {
    const dosenCheck = await checkBaDosenMaster(db, dosenList, []);
    if (!dosenCheck.ok) return { success: false, message: dosenCheck.message };
    dosenList = dosenCheck.list;
  }

  const baId = await nextBaId(db, 'berita_acara');
  let fileUrl = '';
  let fileName = '';
  if (p.file && p.file.data) {
    const up = await saveDriveFile(ctx.env, p.file, 'ba-' + baId);
    if (!up.ok) return { success: false, message: up.message };
    fileUrl = up.url;
    fileName = up.name || '';
  }

  p.__peserta = peserta;
  p.__jumlah = peserta.length;
  p.__sumber = 'Bagian';
  // Kolom jam & dosen BA tetap terisi (dipakai penanda "selesai" dan export);
  // untuk multi-sesi nilainya diambil dari sesi paling awal. Kolom dosen hanya
  // menyimpan dosen utama; daftar lengkap ada di ba_dosen.
  if (sesi.length) {
    if (!str(p.jam)) p.jam = str(sesi[0].jam);
    p.jadwalId = str(sesi[0].jadwal_id);
  }
  p.dosen = dosenList[0] || str(p.dosen);
  const syncStmts = await buildSesiSyncStmts(db, peserta, sesi, {
    dosen: p.dosen, tanggal: str(p.tanggalPelaksanaan), jam: str(p.jam)
  });
  await db.batch([
    ...buildPersistBaStmts(db, 'berita_acara', 'berita_acara_peserta', p, {
      baId: baId, bagian: bagian, fileName: fileName, fileUrl: fileUrl,
      kegiatanKey: baKey, withDosen: true, withLabel: true, allowMultiple: true, withJadwal: true
    }),
    ...buildBaSesiStmts(db, baId, sesi),
    ...await buildBaPesertaSesiSyncStmts(db, baId, peserta, sesi),
    ...autoJadwal.stmts,
    ...buildBaDosenStmts(db, baId, dosenList),
    ...syncStmts
  ]);
  const overrideApplied = [];
  for (const x of [multiBa, sesiResult]) if (x && x.override) overrideApplied.push(x.override);
  await auditBa(db, ctx, 'BA_CREATE', baId, {
    jenis: 'Pelaksanaan', bagian: bagian, jumlahPeserta: peserta.length,
    jumlahSesi: sesi.length, jadwalIds: sesi.map((jd) => str(jd.jadwal_id)),
    autoScheduled: autoJadwal.count, autoJadwalId: autoJadwal.targetJadwalId,
    deferred: deferred.map((d) => ({ npm: d.npm, nama: d.namaLengkap, status: d.statusPengajuan })),
    overrideApplied: overrideApplied
  });
  for (const x of [multiBa, sesiResult]) {
    if (x && x.override) {
      await auditRule(db, ctx, 'BA_RULE_OVERRIDE', baId, {
        rule: x.override, kategori: str(kategori), kegiatanKey: baKey,
        tanggal: str(p.tanggalPelaksanaan), alasan: x.alasan, via: 'ba'
      });
    }
  }

  return {
    success: true, baId: baId, jumlahSesi: sesi.length,
    autoScheduled: autoJadwal.count,
    deferred: deferred.length
      ? deferred.map((d) => ({ npm: d.npm, namaLengkap: d.namaLengkap, statusPengajuan: d.statusPengajuan }))
      : undefined,
    overrideApplied: overrideApplied.length ? overrideApplied : undefined,
    message: autoJadwal.count
      ? 'Berita acara berhasil diunggah. ' + autoJadwal.count + ' peserta otomatis dijadwalkan.'
      : 'Berita acara berhasil diunggah.'
  };
}

export async function updateBeritaAcaraBagian(db, baId, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };
  const kategori = kategoriFromBagian(existing.bagian, await getMasterOptions(db, 'Lab'));

  const p = payload || {};
  const input = validateBaUpdateInput(p);
  if (!input.ok) return { success: false, message: input.message };
  const tanggal = p.tanggal !== undefined ? str(p.tanggal) : str(existing.tanggal_pelaksanaan);
  if (!tanggal) return { success: false, message: 'Tanggal pelaksanaan wajib diisi.' };
  const jam = p.jam !== undefined ? str(p.jam) : str(existing.jam);
  const currentDosen = await loadBaDosenList(db, id, existing.dosen);
  const dosenInput = p.dosenList !== undefined
    ? normalizeDosenList(p.dosenList)
    : (p.dosen !== undefined
      ? normalizeDosenList(p.dosen)
      : await loadBaDosenList(db, id, existing.dosen));
  const dosenCheck = await checkBaDosenMaster(db, dosenInput, currentDosen);
  if (!dosenCheck.ok) return { success: false, message: dosenCheck.message };
  const dosenList = dosenCheck.list;
  if (!dosenList.length) {
    return { success: false, message: 'Dosen BA Pelaksanaan wajib diisi. Pilih minimal satu dosen.' };
  }
  const dosen = dosenList[0] || (p.dosen !== undefined ? str(p.dosen) : str(existing.dosen));
  const catatan = p.catatan !== undefined ? str(p.catatan) : str(existing.catatan);
  const label = p.label !== undefined ? str(p.label) : str(existing.label);

  const current = (await db.prepare('SELECT id_pengajuan FROM berita_acara_peserta WHERE ba_id = ?1').bind(id).all()).results || [];
  const currentIds = current.map((r) => str(r.id_pengajuan)).filter(Boolean);

  let sesi = await loadBaSesiRows(db, id);
  let remapSesi = false;
  let sesiOverride = null;
  if (p.jadwalIds !== undefined || p.jadwalId !== undefined) {
    const requestedSesi = normalizeJadwalIds(p);
    if (!requestedSesi.length && sesi.length) {
      return {
        success: false,
        message: 'BA Pelaksanaan wajib memiliki minimal satu sesi. Hapus BA jika ingin membatalkan seluruh pelaksanaan.'
      };
    }
    const resolvedSesi = await resolveBaSesi(db, {
      jadwalIds: requestedSesi,
      kegiatanKey: str(existing.kegiatan_key) || kegiatanKey(existing.bagian, existing.blok, existing.nama_kegiatan),
      tanggal: tanggal,
      excludeBaId: id,
      kategori: kategori,
      overridePayload: p
    });
    if (!resolvedSesi.ok) {
      return { success: false, message: resolvedSesi.message, rule: resolvedSesi.rule, allowOverride: resolvedSesi.allowOverride };
    }
    sesi = resolvedSesi.sesi;
    remapSesi = true;
    sesiOverride = resolvedSesi.override || null;
  }

  let pesertaIds = null;
  let pesertaBaru = [];
  let deferredPeserta = [];
  const overrideApplied = [];
  if (sesiOverride) overrideApplied.push(sesiOverride);
  if (p.pesertaIds !== undefined) {
    if (!Array.isArray(p.pesertaIds)) return { success: false, message: 'Daftar peserta tidak valid.' };
    pesertaIds = Array.from(new Set(p.pesertaIds.map(str).filter(Boolean)));
    if (!pesertaIds.length) return { success: false, message: 'Pilih minimal satu peserta.' };

    const resolved = await resolveBaPesertaByIds(db, pesertaIds);
    if (resolved.missing.length) {
      return { success: false, message: 'Peserta tidak ditemukan: ' + resolved.missing.join(', ') + '.' };
    }
    pesertaBaru = resolved.peserta;
    const problems = await validateBaPesertaKegiatan(db, pesertaBaru, existing.bagian, existing.blok, existing.nama_kegiatan);
    if (problems.length) {
      return { success: false, message: 'Peserta tidak sesuai dengan kegiatan BA — ' + problems.join(', ') + '.' };
    }
    const rule = await ruleForKategori(db, kategori);
    const statusMap = await loadPengajuanStatusMap(db);
    const per = applyPerPesertaRule(rule, pesertaBaru, statusMap, str(kategori));
    if (!per.ok) {
      return { success: false, message: per.message, rule: per.rule, allowOverride: per.allowOverride };
    }
    deferredPeserta = per.deferred || [];
    pesertaBaru = per.peserta;
    if (!pesertaBaru.length) {
      return { success: false, message: 'Peserta BA tidak boleh kosong. Sertakan minimal satu peserta final (ACC).' };
    }
    if (per.mode === 'bebas') {
      const blocked = await validateBaPesertaStatus(db, pesertaBaru, statusMap);
      if (blocked.length) {
        const allowed = await getBagianBaStatuses(db);
        return { success: false, message: 'Peserta belum berstatus ' + allowed.join(' / ') + ' — ' + blocked.join(', ') + '.' };
      }
    }
  }

  const stmts = [
    db.prepare('UPDATE berita_acara SET tanggal_pelaksanaan = ?1, jam = ?2, dosen = ?3, catatan = ?4, label = ?5 WHERE ba_id = ?6')
      .bind(tanggal, jam, dosen, catatan, label, id),
    ...buildBaDosenStmts(db, id, dosenList)
  ];

  if (remapSesi) {
    stmts.push(db.prepare('DELETE FROM berita_acara_sesi WHERE ba_id = ?1').bind(id));
    stmts.push(...buildBaSesiStmts(db, id, sesi));
    stmts.push(
      db.prepare('UPDATE berita_acara SET jadwal_id = ?1 WHERE ba_id = ?2')
        .bind(sesi.length ? str(sesi[0].jadwal_id) : '', id)
    );
  }

  // Sesi jadwal sudah ada -> penanda legacy otomatis dibatalkan.
  if (sesi.length && Number(existing.legacy_sesi) === 1) {
    stmts.push(db.prepare(
      "UPDATE berita_acara SET legacy_sesi = 0, legacy_reason = '', legacy_at = '', legacy_by = '' WHERE ba_id = ?1"
    ).bind(id));
  }

  if (pesertaIds) {
    const baruSet = new Set(pesertaBaru.map((x) => str(x.idPengajuan)));
    const removed = currentIds.filter((pid) => !baruSet.has(pid));
    const ts = nowIso();
    stmts.push(db.prepare('DELETE FROM berita_acara_peserta WHERE ba_id = ?1').bind(id));
    for (const peserta of pesertaBaru) {
      stmts.push(
        db.prepare(
          'INSERT INTO berita_acara_peserta (timestamp, ba_id, id_pengajuan, npm, nama_lengkap, blok, bagian, status_pengajuan) ' +
          'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)'
        ).bind(ts, id, peserta.idPengajuan, peserta.npm, peserta.namaLengkap, peserta.blok, existing.bagian, peserta.statusPengajuan)
      );
    }
    stmts.push(db.prepare('UPDATE berita_acara SET jumlah_peserta = ?1 WHERE ba_id = ?2').bind(pesertaBaru.length, id));
    stmts.push(...await buildRestorePengajuanStmts(db, removed, id));
    stmts.push(...await buildSesiSyncStmts(db, pesertaBaru, sesi, { dosen: dosen, tanggal: tanggal, jam: jam }));
    stmts.push(...await buildBaPesertaSesiSyncStmts(db, id, pesertaBaru, sesi));
  } else {
    stmts.push(...await buildSesiSyncStmts(db, currentIds.map((pid) => ({ idPengajuan: pid })), sesi, { dosen: dosen, tanggal: tanggal, jam: jam }));
    const rosterRows = (await db.prepare(
      'SELECT id_pengajuan, npm, nama_lengkap, blok FROM berita_acara_peserta WHERE ba_id = ?1'
    ).bind(id).all()).results || [];
    stmts.push(...await buildBaPesertaSesiSyncStmts(db, id, rosterRows.map((r) => ({
      idPengajuan: r.id_pengajuan, npm: r.npm, namaLengkap: r.nama_lengkap, blok: r.blok
    })), sesi));
  }

  await db.batch(stmts);
  const jumlahPeserta = pesertaIds ? pesertaBaru.length : currentIds.length;
  await auditBa(db, ctx, 'BA_UPDATE', id, {
    jenis: 'Pelaksanaan',
    jumlahPeserta: jumlahPeserta,
    jumlahSesi: sesi.length,
    deferred: deferredPeserta.map((d) => ({ npm: d.npm, nama: d.namaLengkap, status: d.statusPengajuan })),
    overrideApplied: overrideApplied
  });
  for (const x of overrideApplied) {
    await auditRule(db, ctx, 'BA_RULE_OVERRIDE', id, {
      rule: x, kategori: kategori,
      kegiatanKey: str(existing.kegiatan_key) || kegiatanKey(existing.bagian, existing.blok, existing.nama_kegiatan),
      tanggal: tanggal, alasan: p.override && p.override[x], via: 'ba'
    });
  }
  return {
    success: true,
    message: 'Berita acara diperbarui.',
    jumlahPeserta: jumlahPeserta,
    deferred: deferredPeserta.length
      ? deferredPeserta.map((d) => ({ npm: d.npm, namaLengkap: d.namaLengkap, statusPengajuan: d.statusPengajuan }))
      : undefined,
    overrideApplied: overrideApplied.length ? overrideApplied : undefined
  };
}

// Atur dosen per sesi untuk satu BA. Sumber utama jadwal_dosen; ba_dosen dan
// kolom teks dosen disinkronkan sebagai gabungan unik agar laporan konsisten.
export async function setBaDosenSesi(db, baId, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };

  const p = payload || {};
  const rows = Array.isArray(p.sessions) ? p.sessions : [];
  const linked = await loadBaSesiRows(db, id);
  const linkedIds = linked.map((r) => str(r.jadwal_id)).filter(Boolean);
  if (!linkedIds.length) {
    return { success: false, message: 'BA belum memiliki sesi jadwal. Tautkan sesi terlebih dahulu.' };
  }
  const linkedSet = new Set(linkedIds);
  const inputByJadwal = {};
  for (const row of rows) {
    const jid = str(row && row.jadwalId);
    if (!jid || !linkedSet.has(jid)) {
      return { success: false, message: 'Sesi tidak tertaut ke BA ini: ' + (jid || '-') + '.' };
    }
    const list = normalizeDosenList(row && row.dosenList, row && row.dosen);
    const current = await loadJadwalDosenList(db, [jid]);
    const check = await checkBaDosenMaster(db, list, current);
    if (!check.ok) return { success: false, message: check.message };
    inputByJadwal[jid] = check.list;
  }
  for (const jid of linkedIds) {
    if (!inputByJadwal[jid]) {
      return { success: false, message: 'Daftar sesi tidak lengkap: ' + jid + '.' };
    }
  }

  const ts = nowIso();
  const stmts = [];
  const union = [];
  const seen = new Set();
  for (const jid of linkedIds) {
    const list = inputByJadwal[jid] || [];
    stmts.push(db.prepare('DELETE FROM jadwal_dosen WHERE jadwal_id = ?1').bind(jid));
    list.forEach((nama, index) => {
      stmts.push(
        db.prepare(
          'INSERT INTO jadwal_dosen (timestamp, jadwal_id, nama, nama_key, urutan) VALUES (?1,?2,?3,?4,?5)'
        ).bind(ts, jid, nama, dosenKey(nama), index + 1)
      );
      const key = dosenKey(nama);
      if (key && !seen.has(key)) {
        seen.add(key);
        union.push(nama);
      }
    });
    stmts.push(
      db.prepare('UPDATE jadwal_pelaksanaan SET dosen = ?1, updated_at = ?2 WHERE jadwal_id = ?3')
        .bind(list[0] || '', ts, jid)
    );
  }
  stmts.push(...buildBaDosenStmts(db, id, union, ts));
  stmts.push(db.prepare('UPDATE berita_acara SET dosen = ?1 WHERE ba_id = ?2').bind(union[0] || '', id));
  await db.batch(stmts);

  await auditBa(db, ctx, 'BA_DOSEN_SESI_UPDATE', id, {
    jenis: 'Pelaksanaan',
    jumlahSesi: linkedIds.length,
    sesi: linkedIds.map((jid) => ({ jadwalId: jid, dosenList: inputByJadwal[jid] || [] }))
  });
  return {
    success: true,
    message: 'Dosen per sesi berhasil disimpan.',
    jumlahSesi: linkedIds.length,
    dosenList: union
  };
}

// Tandai/batalkan legacy: BA lama yang sah tanpa jadwal sesi. BA tetap dihitung
// 1 sesi (virtual) dan datanya tidak dihapus, tetapi temuan "tanpa sesi" dan
// "tanpa jadwal" diabaikan. Penandaan butuh alasan dan dicatat di audit log.
export async function setBaLegacy(db, baId, payload, ctx) {
  const admin = await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };

  const p = payload || {};
  const legacy = !!p.legacy;
  const reason = str(p.reason);
  const ts = nowIso();
  const actor = str(ctx && ctx.session && ctx.session.nama) || str(admin && admin.nama) || 'Sistem';

  if (legacy) {
    if (!reason) return { success: false, message: 'Alasan wajib diisi untuk menandai legacy.' };
    if (reason.length > 500) return { success: false, message: 'Alasan maksimal 500 karakter.' };
    const linked = await loadBaSesiRows(db, id);
    if (linked.length) {
      return { success: false, message: 'BA ini sudah memiliki sesi jadwal; penanda legacy tidak diperlukan.' };
    }
    await db.prepare(
      'UPDATE berita_acara SET legacy_sesi = 1, legacy_reason = ?1, legacy_at = ?2, legacy_by = ?3 WHERE ba_id = ?4'
    ).bind(reason, ts, actor, id).run();
    await writeAuditLog(db, {
      actor,
      action: 'BA_LEGACY_SET',
      target: id,
      detail: JSON.stringify({ legacy: true, reason }),
      alasan: reason
    });
    return { success: true, message: 'BA ditandai legacy. Temuan tanpa sesi/jadwal diabaikan.', legacy: true };
  }

  await db.prepare(
    "UPDATE berita_acara SET legacy_sesi = 0, legacy_reason = '', legacy_at = '', legacy_by = '' WHERE ba_id = ?1"
  ).bind(id).run();
  await writeAuditLog(db, {
    actor,
    action: 'BA_LEGACY_UNSET',
    target: id,
    detail: JSON.stringify({ legacy: false }),
    alasan: ''
  });
  return { success: true, message: 'Penanda legacy dibatalkan.', legacy: false };
}

// Seragamkan ejaan dosen pada satu BA. Untuk BA yang sudah punya sesi, nama
// baku juga ditulis ke jadwal_dosen (sumber utama laporan), lalu digabung ke
// ba_dosen dan berita_acara.dosen. BA tanpa sesi cukup ba_dosen + kolom teks.
export async function renameBaDosen(db, baId, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };

  const p = payload || {};
  const canonical = str(p.canonical);
  const variants = normalizeDosenList(p.variants);
  if (!canonical) return { success: false, message: 'Nama baku wajib dipilih.' };
  if (!variants.length) return { success: false, message: 'Daftar ejaan varian wajib diisi.' };
  const variantKeys = {};
  variants.forEach((nama) => { const key = dosenKey(nama); if (key) variantKeys[key] = 1; });
  variantKeys[dosenKey(canonical)] = 1;

  const replaceList = (list) => {
    const out = [];
    const seen = {};
    for (const nama of normalizeDosenList(list)) {
      const value = variantKeys[dosenKey(nama)] ? canonical : str(nama);
      const key = dosenKey(value);
      if (!key || seen[key]) continue;
      seen[key] = 1;
      out.push(value);
    }
    return out;
  };

  const sessionRows = (await db.prepare('SELECT jadwal_id FROM berita_acara_sesi WHERE ba_id = ?1 ORDER BY urutan, id').bind(id).all()).results || [];
  const jadwalIds = sessionRows.map((r) => str(r.jadwal_id)).filter(Boolean);
  const ts = nowIso();
  const stmts = [];
  const before = [];
  const union = [];
  const seenUnion = {};

  if (jadwalIds.length) {
    const currentUnion = await loadJadwalDosenList(db, jadwalIds);
    for (const jid of jadwalIds) {
      const rows = (await db.prepare('SELECT nama FROM jadwal_dosen WHERE jadwal_id = ?1 ORDER BY urutan, id').bind(jid).all()).results || [];
      const current = normalizeDosenList(rows.map((r) => r.nama));
      const next = replaceList(current);
      before.push({ jadwalId: jid, dosenList: current });
      const check = await checkBaDosenMaster(db, next, currentUnion);
      if (!check.ok) return { success: false, message: check.message };
      stmts.push(db.prepare('DELETE FROM jadwal_dosen WHERE jadwal_id = ?1').bind(jid));
      check.list.forEach((nama, index) => {
        stmts.push(db.prepare(
          'INSERT INTO jadwal_dosen (timestamp, jadwal_id, nama, nama_key, urutan) VALUES (?1,?2,?3,?4,?5)'
        ).bind(ts, jid, nama, dosenKey(nama), index + 1));
        const key = dosenKey(nama);
        if (key && !seenUnion[key]) { seenUnion[key] = 1; union.push(nama); }
      });
      stmts.push(db.prepare('UPDATE jadwal_pelaksanaan SET dosen = ?1, updated_at = ?2 WHERE jadwal_id = ?3')
        .bind(check.list[0] || '', ts, jid));
    }
    if (!union.length) return { success: false, message: 'Daftar dosen sesi kosong setelah perapian.' };
    stmts.push(...buildBaDosenStmts(db, id, union, ts));
    stmts.push(db.prepare('UPDATE berita_acara SET dosen = ?1 WHERE ba_id = ?2').bind(union[0] || '', id));
  } else {
    const current = await loadBaDosenList(db, id, existing.dosen);
    const next = replaceList(current);
    if (!next.length) return { success: false, message: 'Daftar dosen BA kosong setelah perapian.' };
    const check = await checkBaDosenMaster(db, next, current);
    if (!check.ok) return { success: false, message: check.message };
    before.push({ jadwalId: '', dosenList: current });
    stmts.push(...buildBaDosenStmts(db, id, check.list, ts));
    stmts.push(db.prepare('UPDATE berita_acara SET dosen = ?1 WHERE ba_id = ?2').bind(check.list[0] || '', id));
    check.list.forEach((nama) => {
      const key = dosenKey(nama);
      if (key && !seenUnion[key]) { seenUnion[key] = 1; union.push(nama); }
    });
  }

  await db.batch(stmts);
  await writeAuditLog(db, {
    actor: str(ctx && ctx.session && ctx.session.nama) || 'Sistem',
    action: 'BA_DOSEN_RENAME',
    target: id,
    detail: JSON.stringify({ canonical, variants, before, after: union }),
    alasan: ''
  });
  return { success: true, message: 'Varian nama dosen dirapikan.', dosenList: union };
}

export async function lengkapiBeritaAcaraBagian(db, baId, payload, kategori, ctx) {
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  await requireBagianSession(db, kategori, existing.bagian, ctx.token, ctx.session);

  const p = payload || {};
  const input = validateBaUpdateInput(p);
  if (!input.ok) return { success: false, message: input.message };
  const tanggal = p.tanggal !== undefined ? str(p.tanggal) : str(existing.tanggal_pelaksanaan);
  const jam = p.jam !== undefined ? str(p.jam) : str(existing.jam);
  const currentDosen = await loadBaDosenList(db, id, existing.dosen);
  const dosenInput = p.dosenList !== undefined
    ? normalizeDosenList(p.dosenList)
    : (p.dosen !== undefined
      ? normalizeDosenList(p.dosen)
      : await loadBaDosenList(db, id, existing.dosen));
  const dosenCheck = await checkBaDosenMaster(db, dosenInput, currentDosen);
  if (!dosenCheck.ok) return { success: false, message: dosenCheck.message };
  const dosenList = dosenCheck.list;
  if (!dosenList.length) {
    return { success: false, message: 'Dosen BA Pelaksanaan wajib diisi. Pilih minimal satu dosen.' };
  }
  const dosen = dosenList[0] || (p.dosen !== undefined ? str(p.dosen) : str(existing.dosen));
  const catatan = p.catatan !== undefined ? str(p.catatan) : str(existing.catatan);
  const label = p.label !== undefined ? str(p.label) : str(existing.label);

  const currentRows = (await db.prepare('SELECT id_pengajuan FROM berita_acara_peserta WHERE ba_id = ?1').bind(id).all()).results || [];
  const currentIds = Array.from(new Set(currentRows.map((r) => str(r.id_pengajuan)).filter(Boolean)));

  // Koreksi peserta memakai aturan yang sama dengan upload pertama supaya BA
  // tetap konsisten dengan kegiatan (bagian|blok|nama kegiatan) dan status final.
  const gantiPeserta = p.peserta !== undefined || p.pesertaIds !== undefined;
  let pesertaBaru = null;
  let deferredPeserta = [];
  if (gantiPeserta) {
    pesertaBaru = await resolveBaPesertaInput(db, p);
    if (!pesertaBaru.length) {
      return { success: false, message: 'Perubahan dibatalkan: tidak ada peserta pada berita acara ini. Pilih minimal satu peserta.' };
    }
    const invalid = await validateBaPesertaKegiatan(
      db, pesertaBaru, str(existing.bagian), str(existing.blok), str(existing.nama_kegiatan)
    );
    if (invalid.length) {
      return {
        success: false,
        message: 'Perubahan dibatalkan: peserta tidak sesuai dengan kegiatan BA — ' + invalid.join(', ') + '. Muat ulang data terlebih dahulu.'
      };
    }
    const rule = await ruleForKategori(db, kategori);
    const statusMap = await loadPengajuanStatusMap(db);
    const per = applyPerPesertaRule(rule, pesertaBaru, statusMap, str(kategori));
    if (!per.ok) {
      return { success: false, message: per.message, rule: per.rule, allowOverride: per.allowOverride };
    }
    deferredPeserta = per.deferred || [];
    pesertaBaru = per.peserta;
    if (!pesertaBaru.length) {
      return {
        success: false,
        message: 'Perubahan dibatalkan: tidak ada peserta final (ACC) pada berita acara ini. Muat ulang data terlebih dahulu.'
      };
    }
    if (per.mode === 'bebas') {
      const blocked = await validateBaPesertaStatus(db, pesertaBaru, statusMap);
      if (blocked.length) {
        const allowed = await getBagianBaStatuses(db);
        return {
          success: false,
          message: 'Perubahan dibatalkan: peserta belum berstatus ' + allowed.join(' / ') + ' — ' + blocked.join(', ') + '. Muat ulang data terlebih dahulu.'
        };
      }
    }
  }

  const finalPeserta = pesertaBaru || currentIds.map((pid) => ({ idPengajuan: pid }));

  // Berkas BA: Bagian boleh mengunggah berkas pada BA draft maupun mengganti
  // berkas BA yang sudah ada (berkas lama dipindahkan ke trash).
  let fileUrl = str(existing.file_url);
  let fileName = str(existing.file_name);
  let gantiFile = false;
  if (p.file && p.file.data) {
    const up = await saveDriveFile(ctx.env, p.file, 'ba-' + id);
    if (!up.ok) return { success: false, message: up.message };
    fileUrl = up.url;
    fileName = up.name || '';
    gantiFile = true;
  }

  const sesi = await loadBaSesiRows(db, id);
  const syncStmts = await buildSesiSyncStmts(db, finalPeserta, sesi, {
    dosen: dosen, tanggal: tanggal, jam: jam
  });

  const stmts = [
    db.prepare('UPDATE berita_acara SET tanggal_pelaksanaan=?1, jam=?2, dosen=?3, catatan=?4, label=?5, file_url=?6, file_name=?7 WHERE ba_id=?8')
      .bind(tanggal, jam, dosen, catatan, label, fileUrl, fileName, id),
    ...buildBaDosenStmts(db, id, dosenList)
  ];
  if (pesertaBaru) {
    const finalIds = finalPeserta.map((x) => str(x.idPengajuan)).filter(Boolean);
    const dibuang = currentIds.filter((pid) => finalIds.indexOf(pid) === -1);
    stmts.push(...await buildRestorePengajuanStmts(db, dibuang, id));
    stmts.push(db.prepare('DELETE FROM berita_acara_peserta WHERE ba_id = ?1').bind(id));
    const ts = nowIso();
    for (const pch of pesertaBaru) {
      stmts.push(
        db.prepare(
          'INSERT INTO berita_acara_peserta (timestamp, ba_id, id_pengajuan, npm, nama_lengkap, blok, bagian, status_pengajuan) ' +
          'SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE EXISTS (SELECT 1 FROM berita_acara WHERE ba_id = ?2)'
        ).bind(ts, id, pch.idPengajuan, pch.npm, pch.namaLengkap, pch.blok, str(existing.bagian), pch.statusPengajuan)
      );
    }
    stmts.push(db.prepare('UPDATE berita_acara SET jumlah_peserta = ?1 WHERE ba_id = ?2').bind(pesertaBaru.length, id));
  }
  stmts.push(...syncStmts);
  await db.batch(stmts);

  if (gantiFile) {
    const oldFileId = parseDriveFileId(str(existing.file_url));
    if (oldFileId) await trashDriveFile(ctx.env, oldFileId);
  }

  await auditBa(db, ctx, 'BA_UPDATE', id, {
    jenis: 'Pelaksanaan', lengkapi: true, jumlahSesi: sesi.length,
    jumlahPeserta: finalPeserta.length, gantiPeserta: !!pesertaBaru, gantiFile: gantiFile,
    deferred: deferredPeserta.map((d) => ({ npm: d.npm, nama: d.namaLengkap, status: d.statusPengajuan }))
  });
  return {
    success: true,
    message: 'Berita acara dilengkapi.',
    jumlahPeserta: finalPeserta.length,
    gantiFile: gantiFile,
    deferred: deferredPeserta.length
      ? deferredPeserta.map((d) => ({ npm: d.npm, namaLengkap: d.namaLengkap, statusPengajuan: d.statusPengajuan }))
      : undefined
  };
}

// Status kehadiran yang dikenal laporan multi-sesi.
const STATUS_HADIR = ['Hadir', 'Tidak Hadir', 'Izin', 'Belum'];

async function loadBaPesertaRoster(db, baId) {
  const { results } = await db.prepare(
    'SELECT id_pengajuan, npm, nama_lengkap, blok FROM berita_acara_peserta WHERE ba_id = ?1 ORDER BY nama_lengkap, npm'
  ).bind(str(baId)).all();
  return (results || []).map((r) => ({
    idPengajuan: str(r.id_pengajuan),
    npm: str(r.npm),
    namaLengkap: str(r.nama_lengkap),
    blok: str(r.blok)
  })).filter((p) => p.npm || p.namaLengkap);
}

// Atur peserta dan status kehadiran per sesi. Daftar peserta mengikuti roster
// BA; jadwal_peserta ikut disinkronkan agar temuan selisih peserta selesai.
export async function setBaPesertaSesi(db, baId, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(baId);
  if (!id) return { success: false, message: 'BA ID wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM berita_acara WHERE ba_id = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Berita acara tidak ditemukan.' };
  if (str(existing.archived_at)) return { success: false, message: 'BA ini berada di arsip. Pulihkan dulu sebelum diubah.' };

  const linked = await loadBaSesiRows(db, id);
  const linkedIds = linked.map((r) => str(r.jadwal_id)).filter(Boolean);
  if (!linkedIds.length) {
    return { success: false, message: 'BA belum memiliki sesi jadwal. Tautkan sesi terlebih dahulu.' };
  }
  const roster = await loadBaPesertaRoster(db, id);
  const byNpm = new Map(roster.filter((p) => p.npm).map((p) => [p.npm, p]));
  const p = payload || {};
  const rows = Array.isArray(p.sessions) ? p.sessions : [];
  const linkedSet = new Set(linkedIds);
  const inputByJadwal = {};
  for (const row of rows) {
    const jid = str(row && row.jadwalId);
    if (!jid || !linkedSet.has(jid)) {
      return { success: false, message: 'Sesi tidak tertaut ke BA ini: ' + (jid || '-') + '.' };
    }
    const list = Array.isArray(row && row.peserta) ? row.peserta : [];
    const seen = new Set();
    const clean = [];
    for (const it of list) {
      const npm = str(it && it.npm);
      if (!npm || seen.has(npm)) continue;
      const ref = byNpm.get(npm);
      if (!ref) return { success: false, message: 'Peserta ' + npm + ' bukan peserta BA ini.' };
      const rawStatus = str(it && it.statusHadir) || 'Belum';
      const status = STATUS_HADIR.indexOf(rawStatus) !== -1 ? rawStatus : 'Belum';
      seen.add(npm);
      clean.push({
        idPengajuan: ref.idPengajuan,
        npm: ref.npm,
        namaLengkap: ref.namaLengkap,
        blok: ref.blok,
        statusHadir: status
      });
    }
    inputByJadwal[jid] = clean;
  }
  for (const jid of linkedIds) {
    if (!inputByJadwal[jid]) {
      return { success: false, message: 'Daftar sesi tidak lengkap: ' + jid + '.' };
    }
  }

  const ts = nowIso();
  const stmts = [];
  for (const jid of linkedIds) {
    const list = inputByJadwal[jid] || [];
    stmts.push(db.prepare('DELETE FROM ba_peserta_sesi WHERE ba_id = ?1 AND jadwal_id = ?2').bind(id, jid));
    // Penanda sesi sudah diatur manual. Tetap ada walau peserta dikosongkan
    // agar simpan BA berikutnya tidak mem-backfill ulang sesi ini.
    stmts.push(db.prepare(
      'INSERT INTO ba_peserta_sesi (timestamp, ba_id, jadwal_id, id_pengajuan, npm, nama_lengkap, status_hadir, sumber, created_at, updated_at) ' +
      "VALUES (?1,?2,?3,'','','',?4,?5,?1,?1)"
    ).bind(ts, id, jid, 'Belum', 'manual'));
    for (const it of list) {
      stmts.push(db.prepare(
        'INSERT INTO ba_peserta_sesi (timestamp, ba_id, jadwal_id, id_pengajuan, npm, nama_lengkap, status_hadir, sumber, created_at, updated_at) ' +
        'VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?1,?1)'
      ).bind(ts, id, jid, it.idPengajuan, it.npm, it.namaLengkap, it.statusHadir, 'manual'));
    }
    stmts.push(db.prepare(
      'UPDATE berita_acara_sesi SET jumlah_peserta_snapshot = ?1 WHERE ba_id = ?2 AND jadwal_id = ?3'
    ).bind(list.length, id, jid));
    stmts.push(db.prepare('DELETE FROM jadwal_peserta WHERE jadwal_id = ?1').bind(jid));
    for (const it of list) {
      stmts.push(db.prepare(
        'INSERT INTO jadwal_peserta (timestamp, jadwal_id, id_pengajuan, npm, nama_lengkap, blok) VALUES (?1,?2,?3,?4,?5,?6)'
      ).bind(ts, jid, it.idPengajuan, it.npm, it.namaLengkap, it.blok));
    }
  }
  await db.batch(stmts);
  await auditBa(db, ctx, 'BA_PESERTA_SESI_UPDATE', id, {
    jenis: 'Pelaksanaan',
    jumlahSesi: linkedIds.length,
    sesi: linkedIds.map((jid) => ({ jadwalId: jid, jumlahPeserta: (inputByJadwal[jid] || []).length }))
  });
  return { success: true, message: 'Peserta per sesi berhasil disimpan.', jumlahSesi: linkedIds.length };
}
