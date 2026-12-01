import { requireAdmin } from '../session.js';
import { getStudentNameByNpm } from '../repo.js';
import { isPlaceholderName } from '../lib.js';
import { toClientRow } from './columns.js';
import { getBiayaMap, getBiayaOverrideMap, resolveBiayaForPengajuan } from './common.js';

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

export function buktiKey(url) {
  const s = str(url);
  if (!s) return '';
  const m = s.match(/[=\/]([\w-]{20,})/);
  return m ? m[1] : s;
}

export function computeUploadBukti(row, logs) {
  const current = buktiKey(row && row.link_bukti_bayar);
  const resetAt = str(row && row.upload_reset_at);
  let waktu = '';
  if (current) {
    const list = Array.isArray(logs) ? logs : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const log = list[i];
      if (resetAt && str(log && log.timestamp) <= resetAt) continue;
      if (log && log.linkBukti && buktiKey(log.linkBukti) === current) {
        waktu = str(log.timestamp);
        break;
      }
    }
  }
  return { waktuUploadBukti: waktu, sumberUpload: waktu ? 'Portal Mahasiswa' : '' };
}

export function mapPembayaranRevisiRow(r) {
  return {
    id: r.id, idPengajuan: r.id_pengajuan, revision: r.revision, mode: r.mode,
    statusLama: r.status_lama || '', statusBaru: r.status_baru || '',
    kesesuaianLama: r.kesesuaian_lama || '', kesesuaianBaru: r.kesesuaian_baru || '',
    nominalLama: r.nominal_lama == null ? null : Number(r.nominal_lama),
    nominalBaru: r.nominal_baru == null ? null : Number(r.nominal_baru),
    tanggalLama: r.tanggal_lama || '', tanggalBaru: r.tanggal_baru || '',
    metodeLama: r.metode_lama || '', metodeBaru: r.metode_baru || '',
    alasan: r.alasan || '', catatan: r.catatan || '', actor: r.actor || '', createdAt: r.created_at || ''
  };
}

export function buildPembayaranItem(client, detailRows, opts) {
  const biaya = Number(opts && opts.biaya) || 0;
  const upload = (opts && opts.upload) || {};
  const linkBukti = str(client && client['Link Bukti Bayar']);
  let statusPembayaran = str(client && client['Status Pembayaran']);
  if (!statusPembayaran) statusPembayaran = biaya <= 0 ? 'gratis' : (linkBukti ? 'menunggu' : 'belum');
  const detail = (detailRows || []).map((d) => {
    const pilihan = str(d && (d.Pilihan !== undefined ? d.Pilihan : d.pilihan));
    const isi = str(d && (d.Detail !== undefined ? d.Detail : d.detail));
    return isi ? pilihan + ' - ' + isi : pilihan;
  }).filter(Boolean).join('; ');
  const timestamp = str(client && client.Timestamp);
  return {
    id: str(client && client['ID Pengajuan']),
    npm: str(client && client.NPM),
    nama: str(client && client['Nama Lengkap']) || '-',
    jenis: str(client && client['Jenis Kegiatan']) || '-',
    detail: detail,
    blok: str(client && client.Blok) || '-',
    timestamp: timestamp,
    status: str(client && client.Status) || '-',
    statusPembayaran: statusPembayaran,
    kesesuaian: str(client && client['Kesesuaian Pembayaran']),
    nominal: Number(client && client['Nominal Dibayar']) || 0,
    tanggalBayar: str(client && client['Tanggal Bayar']),
    metode: str(client && client['Metode Bayar']),
    catatanVerifikasi: str(client && client['Catatan Verifikasi']),
    verifiedAt: str(client && client['Verified At']),
    verifiedBy: str(client && client['Verified By']),
    revision: Number(client && client['Payment Revision']) || 0,
    tanggalDaftar: timestamp,
    waktuUploadBukti: str(upload.waktuUploadBukti),
    sumberUpload: str(upload.sumberUpload),
    uploadResetAt: str(client && client['Upload Reset At']),
    uploadResetBy: str(client && client['Upload Reset By']),
    uploadResetNote: str(client && client['Upload Reset Note']),
    biaya: biaya,
    linkBukti: linkBukti,
    linkAcc: str(client && client['Link ACC INHAL']),
    hasBukti: !!linkBukti
  };
}

export async function getPembayaranItem(db, idPengajuan, ctx) {
  await requireAdmin(db, ctx && ctx.token, ctx && ctx.session);
  const id = str(idPengajuan);
  if (!id) return null;
  const raw = await db.prepare('SELECT * FROM pengajuan WHERE id_pengajuan = ?1').bind(id).first();
  if (!raw) return null;
  const masterName = await getStudentNameByNpm(db, raw.npm);
  const source = isPlaceholderName(masterName) ? raw : Object.assign({}, raw, { nama_lengkap: str(masterName) });
  const client = toClientRow('pengajuan', source);
  const detailRows = (await db.prepare('SELECT * FROM detail_kegiatan WHERE id_pengajuan = ?1').bind(id).all()).results || [];
  const biayaMap = await getBiayaMap(db);
  const overrideMap = await getBiayaOverrideMap(db);
  const biaya = resolveBiayaForPengajuan(client, biayaMap, overrideMap, detailRows);
  let uploadRows = [];
  try {
    uploadRows = (await db.prepare(
      'SELECT id_pengajuan, timestamp, link_bukti_bayar FROM log_upload WHERE id_pengajuan = ?1 ORDER BY timestamp ASC, id ASC'
    ).bind(id).all()).results || [];
  } catch (_) {
    uploadRows = [];
  }
  const logs = uploadRows.map((r) => ({ timestamp: str(r.timestamp), linkBukti: str(r.link_bukti_bayar) }));
  const upload = computeUploadBukti(raw, logs);
  let revisionRows = [];
  try {
    revisionRows = (await db.prepare('SELECT * FROM pembayaran_revisi WHERE id_pengajuan = ?1 ORDER BY id ASC').bind(id).all()).results || [];
  } catch (_) {
    revisionRows = [];
  }
  return {
    item: buildPembayaranItem(client, detailRows, { biaya, upload }),
    pembayaranRevisi: revisionRows.map(mapPembayaranRevisiRow)
  };
}
