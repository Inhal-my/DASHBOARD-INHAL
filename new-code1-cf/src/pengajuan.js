import {
  buildPengajuanKey, buildDetailKegiatanRows, normalizeFormText,
  isValidEmail, isValidPhone, isValidDateOnly, nowLocalIso, newIdPengajuan, isPlaceholderName
} from './lib.js';
import { getBagianMap, findDuplicatePengajuan, getStudentNameByNpm } from './repo.js';
import { saveDriveFile } from './drive.js';

const JENIS_VALID = ['Ujian', 'SGD', 'KKD', 'Praktikum'];

function validatePortalDetail(jenis, formData) {
  const tanggal = normalizeFormText(formData.tanggalKegiatan);
  if (jenis === 'Ujian') {
    if (!normalizeFormText(formData.detailKegiatan)) return 'Pilihan Ujian wajib dipilih.';
    if (!isValidDateOnly(tanggal)) return 'Tanggal Ujian wajib diisi dengan tanggal yang valid.';
    if (normalizeFormText(formData.detailUjian).toLowerCase() === 'remediasi') {
      return 'Detail Remediasi tidak tersedia untuk Ujian. Pilih Inhal.';
    }
    return '';
  }
  if (jenis === 'SGD') {
    if (!normalizeFormText(formData.pilihanSgd)) return 'Pilihan SGD wajib dipilih.';
    if (!isValidDateOnly(tanggal)) return 'Tanggal SGD wajib diisi dengan tanggal yang valid.';
    if (normalizeFormText(formData.detailSgd).toLowerCase() === 'remediasi') {
      return 'Detail Remediasi tidak tersedia untuk SGD. Pilih Inhal.';
    }
    return '';
  }
  if (jenis === 'KKD') {
    if (!normalizeFormText(formData.pilihanKkd)) return 'Pilihan KKD wajib dipilih.';
    if (!isValidDateOnly(tanggal)) return 'Tanggal KKD wajib diisi dengan tanggal yang valid.';
    if (normalizeFormText(formData.detailKkd).toLowerCase() === 'remediasi') {
      return 'Detail Remediasi tidak tersedia untuk KKD. Pilih Inhal.';
    }
    return '';
  }
  if (jenis === 'Praktikum') {
    const rows = Array.isArray(formData.praktikum) ? formData.praktikum : [];
    const filled = rows.filter((p) => p && (normalizeFormText(p.lab) || normalizeFormText(p.kegiatanLab) || normalizeFormText(p.tanggal)));
    if (filled.length === 0) return 'Tambahkan minimal satu detail praktikum.';
    const seen = new Set();
    for (const p of filled) {
      const lab = normalizeFormText(p.lab);
      const kegiatanLab = normalizeFormText(p.kegiatanLab);
      const tgl = normalizeFormText(p.tanggal);
      if (!lab) return 'Pilihan Lab wajib dipilih pada setiap baris praktikum.';
      if (!kegiatanLab) return 'Kegiatan Lab wajib dipilih pada setiap baris praktikum.';
      if (!isValidDateOnly(tgl)) return 'Tanggal Praktikum wajib diisi dengan tanggal yang valid pada setiap baris.';
      const key = [lab, kegiatanLab, tgl].map((v) => v.toLowerCase()).join('|');
      if (seen.has(key)) return 'Baris praktikum identik tidak boleh diulang.';
      seen.add(key);
    }
  }
  return '';
}

const PENGAJUAN_COLUMNS = [
  'timestamp', 'id_pengajuan', 'form_key', 'npm', 'nama_lengkap', 'email', 'no_hp_wa', 'blok',
  'jenis_kegiatan', 'dosen', 'tanggal_pelaksanaan', 'keterangan', 'link_surat_keterangan',
  'status', 'catatan_admin', 'notifikasi_terkirim_pada', 'status_notifikasi_email',
  'error_notifikasi_email', 'lampiran_email', 'nomor_surat', 'link_acc_inhal',
  'link_bukti_bayar', 'link_final', 'status_info_bagian', 'waktu_info_bagian',
  'email_bagian', 'catatan_info_bagian', 'updated_at', 'sumber'
];

const MANUAL_STATUSES = ['Menunggu'];

export async function createPengajuan(db, formData, env, opts) {
  const options = opts || {};
  const manual = !!options.manual;
  const status = manual && MANUAL_STATUSES.indexOf(normalizeFormText(options.status)) !== -1
    ? normalizeFormText(options.status)
    : 'Menunggu';
  const sumber = manual ? 'Manual' : 'Portal';

  const npm = normalizeFormText(formData.npm);
  let nama = normalizeFormText(formData.namaLengkap);
  const email = normalizeFormText(formData.email);
  const noHp = normalizeFormText(formData.noHp);
  const jenis = normalizeFormText(formData.jenisKegiatan);
  if (!npm || !nama) {
    return { success: false, message: 'NPM dan Nama Lengkap wajib diisi.' };
  }
  const masterName = await getStudentNameByNpm(db, npm);
  if (!isPlaceholderName(masterName)) {
    nama = String(masterName).trim();
  } else if (isPlaceholderName(nama)) {
    return { success: false, message: 'Nama lengkap tidak valid. Gunakan nama sesuai data mahasiswa.' };
  }
  if (!manual) {
    if (!normalizeFormText(formData.blok)) {
      return { success: false, message: 'Blok wajib dipilih.' };
    }
    if (JENIS_VALID.indexOf(jenis) === -1) {
      return { success: false, message: 'Jenis Kegiatan wajib dipilih.' };
    }
    if (!email || !isValidEmail(email)) {
      return { success: false, message: 'Email aktif wajib diisi dengan format yang benar.' };
    }
    if (!noHp || !isValidPhone(noHp)) {
      return { success: false, message: 'No. HP/WhatsApp wajib diisi dengan format yang benar.' };
    }
    if (!normalizeFormText(formData.keterangan)) {
      return { success: false, message: 'Keterangan wajib diisi.' };
    }
    const detailError = validatePortalDetail(jenis, formData);
    if (detailError) {
      return { success: false, message: detailError };
    }
  }

  const formKey = buildPengajuanKey(formData);
  if (formKey && await findDuplicatePengajuan(db, formKey)) {
    return { success: false, message: 'Data identik sudah pernah diajukan. Silakan cek status pengajuan Anda.' };
  }

  const idPengajuan = newIdPengajuan();
  const nowIso = nowLocalIso();
  const bagianMap = await getBagianMap(db);
  const detailRows = buildDetailKegiatanRows(formData, idPengajuan, bagianMap, nowIso);
  if (detailRows.length === 0) {
    return { success: false, message: 'Detail kegiatan tidak valid.' };
  }
  // Remediasi hanya untuk Praktikum; KKD/SGD/Ujian cukup memakai Detail Inhal.
  if ((jenis === 'KKD' || jenis === 'SGD' || jenis === 'Ujian') &&
      detailRows.some((d) => String(d.detail || '').trim().toLowerCase() === 'remediasi')) {
    return { success: false, message: 'Detail Remediasi tidak tersedia untuk ' + jenis + '. Pilih Inhal.' };
  }

  let suratUrl = '';
  if (formData.fileSurat && formData.fileSurat.data) {
    const up = await saveDriveFile(env, formData.fileSurat, 'surat-' + idPengajuan, { label: 'surat keterangan' });
    if (!up.ok) return { success: false, message: up.message };
    suratUrl = up.url;
  } else if (formData.fileSurat && formData.fileSurat.url) {
    suratUrl = normalizeFormText(formData.fileSurat.url);
  }

  const values = {
    timestamp: nowIso, id_pengajuan: idPengajuan, form_key: formKey, npm, nama_lengkap: nama, email,
    no_hp_wa: noHp, blok: normalizeFormText(formData.blok),
    jenis_kegiatan: normalizeFormText(formData.jenisKegiatan), dosen: '',
    tanggal_pelaksanaan: '', keterangan: normalizeFormText(formData.keterangan),
    link_surat_keterangan: suratUrl, status, catatan_admin: '',
    notifikasi_terkirim_pada: '', status_notifikasi_email: '', error_notifikasi_email: '',
    lampiran_email: '', nomor_surat: '', link_acc_inhal: '', link_bukti_bayar: '',
    link_final: '', status_info_bagian: '', waktu_info_bagian: '', email_bagian: '',
    catatan_info_bagian: '', updated_at: nowIso, sumber
  };
  const placeholders = PENGAJUAN_COLUMNS.map((_, i) => '?' + (i + 1)).join(', ');
  const stmts = [
    db.prepare('INSERT INTO pengajuan (' + PENGAJUAN_COLUMNS.join(', ') + ') VALUES (' + placeholders + ')')
      .bind(...PENGAJUAN_COLUMNS.map((col) => values[col]))
  ];
  for (const d of detailRows) {
    stmts.push(
      db.prepare('INSERT INTO detail_kegiatan (timestamp, id_pengajuan, jenis_kegiatan, pilihan, detail, tanggal_pelaksanaan, bagian) VALUES (?1,?2,?3,?4,?5,?6,?7)')
        .bind(d.timestamp, d.id_pengajuan, d.jenis_kegiatan, d.pilihan, d.detail, d.tanggal_pelaksanaan, d.bagian)
    );
  }
  stmts.push(
    db.prepare('INSERT INTO status_history (timestamp, id_pengajuan, status, catatan, actor_email) VALUES (?1,?2,?3,?4,?5)')
      .bind(nowIso, idPengajuan, status, manual ? 'Pengajuan dibuat manual oleh admin.' : 'Pengajuan dibuat.', '')
  );

  try {
    await db.batch(stmts);
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (/UNIQUE/i.test(msg) && /form_key/i.test(msg)) {
      return { success: false, message: 'Data identik sudah pernah diajukan. Silakan cek status pengajuan Anda.' };
    }
    return { success: false, message: 'Gagal menyimpan pengajuan: ' + msg };
  }
  return { success: true, idPengajuan, status, sumber, message: 'Pengajuan berhasil didaftarkan.' };
}

export async function registerPengajuan(db, formData, env) {
  return createPengajuan(db, formData, env, { manual: false });
}

export async function registerManualPengajuan(db, formData, env) {
  return createPengajuan(db, formData, env, { manual: true, status: formData && formData.status });
}
