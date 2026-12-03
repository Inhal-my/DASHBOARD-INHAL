import { requireAdmin } from '../session.js';
import { isVerifikator, VERIFIKATOR_DENIED } from '../policy.js';
import { resolveBagianFor } from '../read/common.js';
import { storedKeyFromDetails } from '../lib.js';
import { sendApprovalEmail, sendFinalPdfEmails, sendRejectionPdfEmail } from './email.js';
import { resolveTagihan } from '../tagihan.js';
import { isManualAccEnabled } from '../settings.js';
import { writeAuditLog, writeLogUpload, getUploadLogDetail } from '../audit.js';
import { saveDriveFile } from '../drive.js';
import { logError } from '../obs/log.js';

const STATUS_VALID = ['Menunggu', 'Disetujui', 'ACC', 'Ditolak', 'Dibatalkan'];

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function actorName(ctx) {
  return str(ctx && ctx.session && ctx.session.nama) || 'Admin';
}

function nowIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function getRomanMonth(month) {
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  return roman[month] || String(month);
}

async function nextSuratNumberYearly(db, type) {
  const t = str(type) || 'INHAL';
  const year = new Date().getFullYear();
  const romanMonth = getRomanMonth(new Date().getMonth() + 1);
  const ts = nowIso();
  const { results } = await db.prepare(
    "SELECT nomor_surat FROM pengajuan WHERE nomor_surat IS NOT NULL AND nomor_surat <> '' AND nomor_surat LIKE ?1"
  ).bind('%/' + t + '/FKIK-UMSU/%/' + year).all();
  let issuedMax = 0;
  for (const r of results || []) {
    const m = /^\s*(\d+)\s*\//.exec(String(r.nomor_surat || ''));
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > issuedMax) issuedMax = n;
  }
  const row = await db.prepare(
    'INSERT INTO nomor_surat (type, tahun, last_number, updated_at) VALUES (?1, ?2, ?3 + 1, ?4) ' +
    'ON CONFLICT(type, tahun) DO UPDATE SET last_number = MAX(nomor_surat.last_number, ?3) + 1, updated_at = excluded.updated_at ' +
    'RETURNING last_number'
  ).bind(t, String(year), issuedMax, ts).first();
  const nextNum = Number(row && row.last_number) || 1;
  const seq = String(nextNum).padStart(3, '0');
  return seq + '/' + t + '/FKIK-UMSU/' + romanMonth + '/' + year;
}

async function recomputePengajuanFormKey(db, idPengajuan) {
  const p = await db.prepare(
    'SELECT npm, jenis_kegiatan, blok FROM pengajuan WHERE id_pengajuan = ?1'
  ).bind(idPengajuan).first();
  if (!p) return { ok: false, conflict: false };
  const { results } = await db.prepare(
    'SELECT pilihan, detail, tanggal_pelaksanaan FROM detail_kegiatan WHERE id_pengajuan = ?1 ORDER BY id ASC'
  ).bind(idPengajuan).all();
  const formKey = storedKeyFromDetails(p, results || []);
  try {
    await db.prepare('UPDATE pengajuan SET form_key = ?1 WHERE id_pengajuan = ?2').bind(formKey, idPengajuan).run();
    return { ok: true, conflict: false, formKey };
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) {
      await db.prepare('UPDATE pengajuan SET form_key = NULL WHERE id_pengajuan = ?1').bind(idPengajuan).run();
      return { ok: true, conflict: true, formKey: '' };
    }
    throw e;
  }
}

async function findOverrideBiayaRows(db, idPengajuan) {
  const { results } = await db.prepare(
    "SELECT * FROM check_data WHERE id_pengajuan = ?1 AND detail = 'BIAYA-OVERRIDE' AND (pilihan IS NULL OR pilihan = '') AND (tanggal_pelaksanaan IS NULL OR tanggal_pelaksanaan = '')"
  ).bind(idPengajuan).all();
  return results || [];
}

export async function upsertBiayaCheckData(db, idPengajuan, biaya, pengajuan) {
  const id = str(idPengajuan);
  if (!id) return { success: false, message: 'ID Pengajuan tidak tersedia.' };
  const matches = await findOverrideBiayaRows(db, id);
  const nilai = str(biaya);

  if (!nilai) {
    if (matches.length) {
      await db.batch(matches.map((m) => db.prepare('DELETE FROM check_data WHERE id = ?1').bind(m.id)));
    }
    return { success: true, cleared: matches.length > 0, message: 'Biaya kembali ke default MasterBiaya.' };
  }

  const p = pengajuan || {};
  const found = matches[0] || null;
  const ts = nowIso();
  if (found) {
    await db.prepare(
      'UPDATE check_data SET npm = ?1, nama_lengkap = ?2, blok = ?3, jenis_kegiatan = ?4, dosen = ?5, biaya = ?6, updated_at = ?7 WHERE id = ?8'
    ).bind(str(p.npm), str(p.nama_lengkap), str(p.blok), str(p.jenis_kegiatan), str(p.dosen), nilai, ts, found.id).run();
  } else {
    await db.prepare(
      'INSERT INTO check_data (timestamp, check_id, id_pengajuan, npm, nama_lengkap, blok, jenis_kegiatan, pilihan, detail, tanggal_pelaksanaan, dosen, hadir, catatan, updated_at, biaya) ' +
      'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, \'\', \'BIAYA-OVERRIDE\', \'\', ?8, \'\', \'\', ?9, ?10)'
    ).bind(ts, 'CHK-' + crypto.randomUUID(), id, str(p.npm), str(p.nama_lengkap), str(p.blok), str(p.jenis_kegiatan), str(p.dosen), ts, nilai).run();
  }

  if (matches.length > 1) {
    await db.batch(matches.slice(1).map((m) => db.prepare('DELETE FROM check_data WHERE id = ?1').bind(m.id)));
  }
  return { success: true, created: !found, message: 'Biaya pengajuan disimpan.' };
}

async function findDetailRowId(db, idPengajuan, index) {
  const idx = parseInt(index, 10);
  if (isNaN(idx) || idx < 0) return null;
  const { results } = await db.prepare('SELECT id FROM detail_kegiatan WHERE id_pengajuan = ?1 ORDER BY id').bind(str(idPengajuan)).all();
  const rows = results || [];
  if (idx >= rows.length) return null;
  return rows[idx].id;
}

export async function updatePengajuanFields(db, idPengajuan, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  if (!id) return { success: false, message: 'ID Pengajuan wajib diisi.' };
  const existing = await db.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Pengajuan tidak ditemukan.' };

  const p = payload || {};
  const cols = [];
  const vals = [];
  const clientValues = {};
  const setField = (col, header, raw) => {
    const value = raw === undefined || raw === null ? '' : str(raw);
    cols.push(col);
    vals.push(value);
    clientValues[header] = value;
  };
  if (p.email !== undefined) setField('email', 'Email', p.email);
  if (p.noHp !== undefined) setField('no_hp_wa', 'No. HP/WA', p.noHp);
  if (p.namaLengkap !== undefined) setField('nama_lengkap', 'Nama Lengkap', p.namaLengkap);
  if (p.blok !== undefined) setField('blok', 'Blok', p.blok);
  if (p.dosen !== undefined) setField('dosen', 'Dosen', p.dosen);
  if (p.tanggalPelaksanaan !== undefined) setField('tanggal_pelaksanaan', 'Tanggal Pelaksanaan', p.tanggalPelaksanaan);
  if (p.finalUrl !== undefined) setField('link_final', 'Link Final', p.finalUrl);
  if (p.catatan !== undefined) setField('catatan_admin', 'Catatan Admin', p.catatan);
  if (p.keterangan !== undefined) setField('keterangan', 'Keterangan', p.keterangan);
  if (p.jenisKegiatan !== undefined) setField('jenis_kegiatan', 'Jenis Kegiatan', p.jenisKegiatan);

  if (clientValues.Email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientValues.Email)) {
    return { success: false, message: 'Format email tidak valid.' };
  }

  const ts = nowIso();
  if (cols.length) {
    const assignments = cols.map((c, i) => c + ' = ?' + (i + 1)).join(', ');
    vals.push(ts);
    await db.prepare('UPDATE pengajuan SET ' + assignments + ', updated_at = ?' + vals.length + ' WHERE id_pengajuan = ?' + (vals.length + 1))
      .bind(...vals, id).run();
    await writeAuditLog(db, {
      actor: actorName(ctx),
      action: 'UPDATE',
      target: 'Pengajuan',
      detail: JSON.stringify(Object.assign({ idPengajuan: id }, clientValues)),
      alasan: 'Pemeliharaan data admin'
    });
  }

  if (p.blok !== undefined || p.jenisKegiatan !== undefined) {
    await recomputePengajuanFormKey(db, id);
  }

  let biayaMessage = '';
  if (p.biaya !== undefined) {
    const biayaResult = await upsertBiayaCheckData(db, id, p.biaya, existing);
    if (biayaResult.success === false) return { success: false, message: biayaResult.message };
    biayaMessage = biayaResult.message || '';
    await writeAuditLog(db, {
      actor: actorName(ctx),
      action: biayaResult.cleared ? 'DELETE' : 'UPDATE',
      target: 'CheckData',
      detail: JSON.stringify({ idPengajuan: id, biaya: str(p.biaya), cleared: !!biayaResult.cleared }),
      alasan: 'Pemeliharaan biaya pengajuan'
    });
  }

  return { success: true, message: 'Data pengajuan diperbarui.', values: clientValues, biayaMessage: biayaMessage };
}

export async function updateDetailKegiatan(db, idPengajuan, index, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  const rowId = await findDetailRowId(db, id, index);
  if (rowId === null) return { success: false, message: 'Detail kegiatan tidak ditemukan.' };

  const p = payload || {};
  const existingDetail = await db.prepare('SELECT jenis_kegiatan, detail FROM detail_kegiatan WHERE id = ?1').bind(rowId).first();
  const nextJenis = p.jenisKegiatan !== undefined ? str(p.jenisKegiatan) : str(existingDetail && existingDetail.jenis_kegiatan);
  const nextDetail = p.detail !== undefined ? str(p.detail) : str(existingDetail && existingDetail.detail);
  if ((nextJenis === 'KKD' || nextJenis === 'SGD') && nextDetail.toLowerCase() === 'remediasi') {
    return { success: false, message: 'Detail Remediasi tidak tersedia untuk ' + nextJenis + '. Pilih Inhal.' };
  }

  const cols = [];
  const vals = [];
  const add = (col, raw) => {
    cols.push(col);
    vals.push(raw === undefined || raw === null ? '' : str(raw));
  };
  if (p.jenisKegiatan !== undefined) add('jenis_kegiatan', p.jenisKegiatan);
  if (p.pilihan !== undefined) add('pilihan', p.pilihan);
  if (p.detail !== undefined) add('detail', p.detail);
  if (p.tanggalPelaksanaan !== undefined) add('tanggal_pelaksanaan', p.tanggalPelaksanaan);
  if (p.bagian !== undefined) add('bagian', p.bagian);

  if (p.jenisKegiatan !== undefined && str(p.jenisKegiatan) === 'Praktikum') {
    const { results } = await db.prepare('SELECT lab, kegiatan_lab, bagian FROM master_bagian').all();
    const bagian = resolveBagianFor(results || [], 'Praktikum', str(p.pilihan), str(p.detail));
    if (!cols.includes('bagian')) { cols.push('bagian'); vals.push(bagian); }
  }

  let formKeyWarning = '';
  if (cols.length) {
    const assignments = cols.map((c, i) => c + ' = ?' + (i + 1)).join(', ');
    await db.prepare('UPDATE detail_kegiatan SET ' + assignments + ' WHERE id = ?' + (vals.length + 1)).bind(...vals, rowId).run();
    const logged = {};
    cols.forEach((c, i) => { logged[c] = vals[i]; });
    await writeAuditLog(db, {
      actor: actorName(ctx),
      action: 'UPDATE',
      target: 'DetailKegiatan',
      detail: JSON.stringify(Object.assign({ idPengajuan: id, index: index }, logged)),
      alasan: 'Pemeliharaan data admin'
    });
    const rec = await recomputePengajuanFormKey(db, id);
    if (rec.conflict) formKeyWarning = ' Catatan: kunci unik pengajuan bentrok dengan data lain; kunci unik dikosongkan.';
  }
  return { success: true, message: 'Detail kegiatan diperbarui.' + formKeyWarning };
}

export async function deleteDetailKegiatan(db, idPengajuan, index, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  const rowId = await findDetailRowId(db, id, index);
  if (rowId === null) return { success: false, message: 'Detail kegiatan tidak ditemukan.' };
  const row = await db.prepare('SELECT * FROM detail_kegiatan WHERE id = ?1').bind(rowId).first();
  await db.prepare('DELETE FROM detail_kegiatan WHERE id = ?1').bind(rowId).run();
  await writeAuditLog(db, {
    actor: actorName(ctx),
    action: 'DELETE',
    target: 'DetailKegiatan',
    detail: JSON.stringify(Object.assign({ idPengajuan: id, index: index }, row || {})),
    alasan: 'Pemeliharaan data admin'
  });
  const rec = await recomputePengajuanFormKey(db, id);
  const formKeyWarning = rec.conflict
    ? ' Catatan: kunci unik pengajuan bentrok dengan data lain; kunci unik dikosongkan.'
    : '';
  return { success: true, message: 'Detail kegiatan dihapus.' + formKeyWarning };
}

export async function updatePengajuanStatus(db, idPengajuan, newStatus, catatan, actorEmail, ctx, gratis) {
  const session = await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  let status = str(newStatus);
  if (STATUS_VALID.indexOf(status) === -1) {
    return { success: false, message: 'Status tidak valid: ' + status };
  }
  if (!id) return { success: false, message: 'ID Pengajuan wajib diisi.' };

  const existing = await db.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Pengajuan tidak ditemukan.' };

  const prevStatus = str(existing.status);
  const gratisFlag = gratis === true || gratis === 1 || str(gratis).toLowerCase() === 'true';
  if (gratisFlag) {
    if (!isVerifikator(session)) {
      await writeAuditLog(db, {
        actor: actorName(ctx),
        action: 'DENY',
        target: 'Pengajuan',
        detail: JSON.stringify({ idPengajuan: id, dari: prevStatus, ke: 'ACC', gratis: true }),
        alasan: VERIFIKATOR_DENIED
      });
      return { success: false, message: VERIFIKATOR_DENIED };
    }
    if (status === 'Ditolak' || status === 'Dibatalkan') {
      return { success: false, message: 'Status Gratis tidak dapat digabung dengan ' + status + '.' };
    }
    if (str(existing.status_pembayaran) === 'valid') {
      return { success: false, message: 'Pembayaran sudah valid; status gratis tidak dapat ditetapkan.' };
    }
    if (prevStatus === 'Ditolak' || prevStatus === 'Dibatalkan') {
      return { success: false, message: 'Pengajuan sudah ' + prevStatus + '. Ubah ke Menunggu terlebih dahulu sebelum menetapkan gratis.' };
    }
    status = 'ACC';
  }

  const catatanVal = str(catatan);
  if ((status === 'Ditolak' || status === 'Dibatalkan') && !catatanVal) {
    return { success: false, message: 'Catatan wajib diisi untuk status ' + status + '.' };
  }
  // Keputusan baru (ACC/Ditolak/Dibatalkan) dan meninggalkan status keputusan
  // menuju Menunggu hanya boleh dilakukan verifikator. Admin lain tetap bisa
  // memperbarui catatan tanpa mengubah status.
  const DECIDED = ['Disetujui', 'ACC', 'Ditolak', 'Dibatalkan'];
  const changesStatus = status !== prevStatus;
  const enteringDecision = changesStatus && DECIDED.indexOf(status) !== -1;
  const leavingDecision = changesStatus && status === 'Menunggu' && DECIDED.indexOf(prevStatus) !== -1;
  if ((enteringDecision || leavingDecision) && !isVerifikator(session)) {
    await writeAuditLog(db, {
      actor: actorName(ctx),
      action: 'DENY',
      target: 'Pengajuan',
      detail: JSON.stringify({ idPengajuan: id, dari: prevStatus, ke: status }),
      alasan: VERIFIKATOR_DENIED
    });
    return { success: false, message: VERIFIKATOR_DENIED };
  }
  if (status === 'ACC' && changesStatus && !gratisFlag) {
    const allowManualAcc = await isManualAccEnabled(db);
    if (!allowManualAcc) {
      return { success: false, message: 'ACC manual dinonaktifkan. Setujui pengajuan lalu validasi pembayaran; aktifkan ACC manual di Master Data bila perlu.' };
    }
  }
  const ts = nowIso();
  let effectiveStatus = status;
  let settledAtApproval = false;
  let gratisAtApproval = false;
  const paymentStatus = str(existing.status_pembayaran);
  if (gratisFlag) {
    effectiveStatus = 'ACC';
    settledAtApproval = true;
    gratisAtApproval = true;
    const biayaRes = await upsertBiayaCheckData(db, id, '0', existing);
    if (!biayaRes.success) return biayaRes;
  } else if ((status === 'Disetujui' || status === 'ACC') && changesStatus) {
    const tagihan = await resolveTagihan(db, existing);
    const paymentSettled = paymentStatus === 'valid' || paymentStatus === 'gratis';
    const gratis = !paymentSettled && tagihan <= 0;
    if (status === 'Disetujui' && (paymentSettled || gratis)) {
      effectiveStatus = 'ACC';
      settledAtApproval = true;
      gratisAtApproval = gratis;
    } else if (status === 'ACC') {
      settledAtApproval = paymentSettled || gratis;
      gratisAtApproval = gratis;
    }
  }
  const autoFinal = effectiveStatus === 'ACC' && settledAtApproval
    && (gratisFlag ? !str(existing.link_final) : changesStatus);
  const isRejection = status === 'Ditolak' || status === 'Dibatalkan';
  const wasRejection = prevStatus === 'Ditolak' || prevStatus === 'Dibatalkan';
  let nomorSurat = str(existing.nomor_surat);
  const sets = ['status = ?1', 'updated_at = ?2'];
  const vals = [effectiveStatus, ts];
  if (isRejection && !wasRejection) sets.push('form_key = NULL');
  if (catatanVal !== '') { sets.push('catatan_admin = ?' + (vals.length + 1)); vals.push(catatanVal); }
  if (gratisAtApproval && paymentStatus !== 'gratis' && paymentStatus !== 'valid') {
    sets.push('status_pembayaran = ?' + (vals.length + 1));
    vals.push('gratis');
  }
  const claimNumber = (effectiveStatus === 'Disetujui' || effectiveStatus === 'ACC') && !nomorSurat;
  if (claimNumber) {
    nomorSurat = await nextSuratNumberYearly(db, 'INHAL');
    sets.push('nomor_surat = ?' + (vals.length + 1));
    vals.push(nomorSurat);
  }
  const actor = str(actorEmail) || str(session && session.nama) || 'Admin';
  const historyNote = gratisFlag ? (catatanVal || 'Gratis') : catatanVal;
  const updateSql = 'UPDATE pengajuan SET ' + sets.join(', ') + ' WHERE id_pengajuan = ?' + (vals.length + 1)
    + (claimNumber ? " AND (nomor_surat IS NULL OR nomor_surat = '')" : '');
  const historyStmt = claimNumber
    ? db.prepare(
      'INSERT INTO status_history (timestamp, id_pengajuan, status, catatan, actor_email) ' +
      'SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM pengajuan WHERE id_pengajuan = ?2 AND nomor_surat = ?6)'
    ).bind(ts, id, effectiveStatus, historyNote, actor, nomorSurat)
    : db.prepare(
      'INSERT INTO status_history (timestamp, id_pengajuan, status, catatan, actor_email) VALUES (?1, ?2, ?3, ?4, ?5)'
    ).bind(ts, id, effectiveStatus, historyNote, actor);
  const syncStatusStmts = [
    db.prepare('UPDATE berita_acara_peserta SET status_pengajuan = ?1 WHERE id_pengajuan = ?2').bind(effectiveStatus, id),
    db.prepare('UPDATE berita_acara_admin_peserta SET status_pengajuan = ?1 WHERE id_pengajuan = ?2').bind(effectiveStatus, id),
    db.prepare('UPDATE jadwal_peserta SET status_pengajuan = ?1 WHERE id_pengajuan = ?2').bind(effectiveStatus, id)
  ];
  await db.batch([db.prepare(updateSql).bind(...vals, id), historyStmt, ...syncStatusStmts]);

  if (claimNumber) {
    const after = await db.prepare('SELECT nomor_surat FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
    if (str(after && after.nomor_surat) !== nomorSurat) {
      return {
        success: false,
        idPengajuan: id,
        nomorSurat: str(after && after.nomor_surat),
        message: 'Pengajuan ini sudah diproses admin lain (nomor surat sudah terbit).'
      };
    }
  }

  if (gratisFlag) {
    await writeAuditLog(db, {
      actor,
      action: 'GRATIS',
      target: 'Pengajuan',
      detail: JSON.stringify({ idPengajuan: id, dari: prevStatus, ke: 'ACC', biaya: 0 }),
      alasan: catatanVal
    });
  }

  let notification = null;
  const transitionToRejection = isRejection && !wasRejection && str(existing.sumber) !== 'Manual';
  if (transitionToRejection) {
    try {
      const rejection = await sendRejectionPdfEmail(db, id, status, ctx.env);
      notification = rejection.ok
        ? { ok: true, kind: 'rejection', status: status }
        : { ok: false, error: (rejection.notes && rejection.notes.join(' ')) || 'Gagal mengirim email pemberitahuan status.', kind: 'rejection', status: status };
    } catch (e) {
      notification = { ok: false, error: (e && e.message) ? e.message : String(e), kind: 'rejection', status: status };
    }
  } else if (changesStatus && effectiveStatus === 'Disetujui' && prevStatus !== 'Disetujui' && str(existing.sumber) !== 'Manual') {
    try {
      const approval = await sendApprovalEmail(db, id, ctx.env);
      notification = approval.ok
        ? { ok: true, kind: 'approval', status: effectiveStatus }
        : { ok: false, error: (approval.notes && approval.notes.join(' ')) || 'Gagal mengirim email persetujuan.', kind: 'approval', status: effectiveStatus };
    } catch (e) {
      notification = { ok: false, error: (e && e.message) ? e.message : String(e), kind: 'approval', status: effectiveStatus };
    }
  } else if (autoFinal && str(existing.sumber) !== 'Manual') {
    try {
      const final = await sendFinalPdfEmails(db, id, ctx.env, actor);
      notification = final.ok
        ? { ok: true, kind: 'final', pdfUrl: final.pdfUrl }
        : { ok: false, error: (final.notes && final.notes.join(' ')) || 'Gagal mengirim surat ACC final.', kind: 'final' };
    } catch (e) {
      notification = { ok: false, error: (e && e.message) ? e.message : String(e), kind: 'final' };
    }
  }

  let baseMessage = 'Status diperbarui menjadi ' + effectiveStatus + '.';
  if (gratisFlag) {
    baseMessage = 'Pengajuan ditandai gratis: status ACC dan biaya Rp 0.';
  } else if (effectiveStatus !== status) {
    baseMessage = gratisAtApproval
      ? 'Pengajuan gratis: status langsung menjadi ACC.'
      : 'Pembayaran sudah valid: status langsung menjadi ACC.';
  }
  if (notification) {
    let suffix;
    if (notification.kind === 'rejection') {
      suffix = notification.ok
        ? ' Email pemberitahuan ' + notification.status + ' terkirim ke mahasiswa.'
        : ' Pengiriman email pemberitahuan ' + notification.status + ' gagal: ' + notification.error;
    } else if (notification.kind === 'approval') {
      suffix = notification.ok
        ? ' Email persetujuan terkirim ke mahasiswa.'
        : ' Pengiriman email persetujuan gagal: ' + notification.error;
    } else {
      suffix = notification.ok ? ' Surat ACC final terkirim.' : ' Pengiriman surat ACC final gagal: ' + notification.error;
    }
    return {
      success: true,
      idPengajuan: id,
      status: effectiveStatus,
      nomorSurat: nomorSurat,
      notification: notification,
      message: baseMessage + suffix
    };
  }
  return { success: true, idPengajuan: id, status: effectiveStatus, nomorSurat: nomorSurat, message: baseMessage };
}

export async function deletePengajuanAdmin(db, idPengajuan, alasan, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  if (!id) return { success: false, message: 'ID Pengajuan wajib diisi.' };
  const existing = await db.prepare('SELECT id FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!existing) return { success: false, message: 'Pengajuan tidak ditemukan.' };

  const tables = ['detail_kegiatan', 'status_history', 'check_data', 'log_upload', 'berita_acara_peserta', 'berita_acara_admin_peserta', 'berita_acara_admin_berkas'];
  let deleted = 0;
  for (const table of tables) {
    const c = await db.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE id_pengajuan = ?1').bind(id).first();
    deleted += Number(c && c.n) || 0;
  }
  const uploadCount = await db.prepare('SELECT COUNT(*) AS n FROM uploads WHERE pengajuan_id = ?1').bind(id).first();
  deleted += Number(uploadCount && uploadCount.n) || 0;

  const adminBaIds = (await db.prepare(
    'SELECT DISTINCT ba_id FROM berita_acara_admin_peserta WHERE id_pengajuan = ?1'
  ).bind(id).all()).results || [];
  const bagianBaIds = (await db.prepare(
    'SELECT DISTINCT ba_id FROM berita_acara_peserta WHERE id_pengajuan = ?1'
  ).bind(id).all()).results || [];

  const cleanupBa = [];
  for (const row of adminBaIds) {
    const baId = str(row.ba_id);
    if (!baId) continue;
    cleanupBa.push(
      db.prepare(
        'DELETE FROM berita_acara_admin WHERE ba_id = ?1 AND NOT EXISTS (' +
        'SELECT 1 FROM berita_acara_admin_peserta p WHERE p.ba_id = ?1 AND p.active = 1)'
      ).bind(baId),
      db.prepare(
        'DELETE FROM berita_acara_admin_berkas WHERE ba_id = ?1 AND NOT EXISTS (' +
        'SELECT 1 FROM berita_acara_admin a WHERE a.ba_id = ?1)'
      ).bind(baId)
    );
  }
  for (const row of bagianBaIds) {
    const baId = str(row.ba_id);
    if (!baId) continue;
    cleanupBa.push(
      db.prepare(
        "DELETE FROM berita_acara WHERE ba_id = ?1 AND COALESCE(archived_at, '') = '' AND NOT EXISTS (" +
        'SELECT 1 FROM berita_acara_peserta p WHERE p.ba_id = ?1)'
      ).bind(baId)
    );
  }

  await db.batch([
    ...tables.map((t) => db.prepare('DELETE FROM ' + t + ' WHERE id_pengajuan = ?1').bind(id)),
    db.prepare('DELETE FROM uploads WHERE pengajuan_id = ?1').bind(id),
    ...cleanupBa,
    db.prepare('DELETE FROM pengajuan WHERE id_pengajuan = ?1').bind(id)
  ]);
  await writeAuditLog(db, {
    actor: actorName(ctx),
    action: 'DELETE',
    target: 'Pengajuan',
    detail: JSON.stringify({ idPengajuan: id, deleted: deleted, baDiperiksa: adminBaIds.length + bagianBaIds.length }),
    alasan: str(alasan)
  });
  return { success: true, message: 'Pengajuan beserta data terkait berhasil dihapus (' + deleted + ' baris terkait).', deleted: deleted };
}

export async function updateCheckDataPartial(db, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const p = payload || {};
  const id = str(p.idPengajuan || p['ID Pengajuan']);
  if (!id) return { success: false, message: 'ID Pengajuan tidak tersedia.' };

  const pilihan = str(p.pilihan);
  const detail = str(p.detail);
  const tanggal = str(p.tanggalPelaksanaan);
  const ts = nowIso();
  const found = await db.prepare(
    'SELECT id FROM check_data WHERE id_pengajuan = ?1 AND pilihan = ?2 AND detail = ?3 AND tanggal_pelaksanaan = ?4 ORDER BY id LIMIT 1'
  ).bind(id, pilihan, detail, tanggal).first();

  const npm = str(p.npm);
  const namaLengkap = str(p.namaLengkap);
  const blok = str(p.blok);
  const jenisKegiatan = str(p.jenisKegiatan);
  const bagian = str(p.bagian);

  if (found) {
    const sets = ['npm = ?1', 'nama_lengkap = ?2', 'blok = ?3', 'jenis_kegiatan = ?4', 'bagian = ?5', 'updated_at = ?6'];
    const vals = [npm, namaLengkap, blok, jenisKegiatan, bagian, ts];
    if (p.dosen !== undefined) { sets.push('dosen = ?' + (vals.length + 1)); vals.push(str(p.dosen)); }
    if (p.hadir !== undefined) { sets.push('hadir = ?' + (vals.length + 1)); vals.push(str(p.hadir)); }
    if (p.catatan !== undefined) { sets.push('catatan = ?' + (vals.length + 1)); vals.push(str(p.catatan)); }
    await db.prepare('UPDATE check_data SET ' + sets.join(', ') + ' WHERE id = ?' + (vals.length + 1)).bind(...vals, found.id).run();
  } else {
    await db.prepare(
      'INSERT INTO check_data (timestamp, check_id, id_pengajuan, npm, nama_lengkap, blok, jenis_kegiatan, pilihan, detail, tanggal_pelaksanaan, bagian, dosen, hadir, catatan, updated_at, biaya) ' +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, '')"
    ).bind(
      ts, 'CHK-' + crypto.randomUUID(), id, npm, namaLengkap, blok, jenisKegiatan, pilihan, detail, tanggal,
      bagian, str(p.dosen), str(p.hadir), str(p.catatan), ts
    ).run();
  }

  const sets = [];
  const vals = [];
  if (p.dosen !== undefined) { sets.push('dosen = ?' + (vals.length + 1)); vals.push(str(p.dosen)); }
  if (tanggal) { sets.push('tanggal_pelaksanaan = ?' + (vals.length + 1)); vals.push(tanggal); }
  if (sets.length) {
    sets.push('updated_at = ?' + (vals.length + 1));
    vals.push(ts);
    await db.prepare('UPDATE pengajuan SET ' + sets.join(', ') + ' WHERE id_pengajuan = ?' + (vals.length + 1)).bind(...vals, id).run();
  }

  return { success: true, message: 'Data kehadiran berhasil disimpan.' };
}

export async function resetUploadBukti(db, idPengajuan, payload, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  if (!id) return { success: false, message: 'ID Pengajuan tidak tersedia.' };

  const p = await db.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!p) return { success: false, message: 'Pengajuan tidak ditemukan.' };

  const status = str(p.status);
  if (status !== 'Disetujui' && status !== 'ACC') {
    return { success: false, message: 'Reset unggahan hanya untuk pengajuan berstatus Disetujui atau ACC.' };
  }

  if (str(p.status_pembayaran) === 'valid') {
    return { success: false, message: 'Pembayaran sudah valid. Gunakan koreksi buka kembali sebelum mereset unggahan.' };
  }

  const acc = str(p.link_acc_inhal);
  const bukti = str(p.link_bukti_bayar);
  const final = str(p.link_final);
  if (!acc && !bukti && !final) {
    return { success: false, message: 'Tidak ada berkas unggahan untuk direset.' };
  }

  const note = str(payload && payload.note);
  const actor = actorName(ctx);
  const ts = nowIso();

  const summary = await getUploadLogDetail(db, id);
  const nextPaymentStatus = bukti && str(p.status_pembayaran) !== 'gratis' ? 'belum' : str(p.status_pembayaran);

  await db.prepare(
    'UPDATE pengajuan SET link_acc_inhal = ?5, link_bukti_bayar = ?6, link_final = ?7, status_pembayaran = ?12, upload_reset_at = ?1, upload_reset_by = ?2, upload_reset_note = ?3, updated_at = ?4 ' +
    'WHERE id_pengajuan = ?8 AND IFNULL(link_acc_inhal, \'\') = ?9 AND IFNULL(link_bukti_bayar, \'\') = ?10 AND IFNULL(link_final, \'\') = ?11'
  ).bind(ts, actor, note, ts, '', '', '', id, acc, bukti, final, nextPaymentStatus).run();
  const after = await db.prepare(
    'SELECT link_acc_inhal, upload_reset_at FROM pengajuan WHERE id_pengajuan = ?1'
  ).bind(id).first();
  if (str(after && after.upload_reset_at) !== ts || str(after && after.link_acc_inhal) !== '') {
    return { success: false, message: 'Unggahan berubah sejak dibaca. Muat ulang data sebelum mereset.' };
  }

  await writeLogUpload(db, {
    idPengajuan: id,
    npm: str(p.npm),
    namaLengkap: str(p.nama_lengkap),
    blok: str(p.blok),
    jenisKegiatan: str(p.jenis_kegiatan),
    detail: summary.detail,
    tanggal: summary.tanggal,
    linkAcc: acc,
    linkBukti: bukti
  });

  await writeAuditLog(db, {
    actor: actor,
    action: 'RESET_UPLOAD',
    target: 'Pengajuan',
    detail: JSON.stringify({ idPengajuan: id, linkAcc: acc, linkBukti: bukti, linkFinal: final }),
    alasan: note || 'Reset unggahan oleh admin'
  });

  return { success: true, message: 'Unggahan direset. Mahasiswa dapat mengunggah ulang.' };
}

export async function uploadBuktiAdmin(db, idPengajuan, file, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const id = str(idPengajuan);
  if (!id) return { success: false, message: 'ID pengajuan tidak valid.' };
  const p = await db.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!p) return { success: false, message: 'Pengajuan tidak ditemukan.' };

  if (str(p.status) !== 'Disetujui' && str(p.status) !== 'ACC') {
    return { success: false, message: 'Unggah bukti bayar hanya untuk pengajuan berstatus Disetujui atau ACC.' };
  }

  if (str(p.status_pembayaran) === 'valid') {
    return { success: false, message: 'Pembayaran sudah valid. Gunakan koreksi buka kembali untuk mengunggah ulang bukti.' };
  }

  const res = await saveDriveFile(ctx.env, file, 'bukti-' + id, { label: 'bukti bayar' });
  if (!res.ok) return { success: false, message: res.message };

  const ts = nowIso();
  const nextPayment = str(p.status_pembayaran) === 'gratis' ? 'gratis' : 'menunggu';
  await db.prepare('UPDATE pengajuan SET link_bukti_bayar = ?1, status_pembayaran = ?2, updated_at = ?3 WHERE id_pengajuan = ?4')
    .bind(res.url, nextPayment, ts, id).run();

  const actor = actorName(ctx);
  try {
    await writeLogUpload(db, {
      idPengajuan: id,
      npm: str(p.npm),
      namaLengkap: str(p.nama_lengkap),
      blok: str(p.blok),
      jenisKegiatan: str(p.jenis_kegiatan),
      detail: 'Unggah bukti bayar oleh admin',
      tanggal: ts,
      linkAcc: str(p.link_acc_inhal),
      linkBukti: res.url
    });
    await writeAuditLog(db, {
      actor: actor,
      action: 'UPLOAD_BUKTI_ADMIN',
      target: 'Pengajuan',
      detail: JSON.stringify({ idPengajuan: id, sumber: str(p.sumber), linkBukti: res.url }),
      alasan: 'Unggah bukti bayar oleh admin'
    });
  } catch (e) {
    logError('admin_upload_log_write_failed', e);
  }

  return { success: true, url: res.url, message: 'Bukti bayar berhasil diunggah.' };
}
