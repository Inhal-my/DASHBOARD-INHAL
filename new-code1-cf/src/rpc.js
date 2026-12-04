import { getSession, authenticateAdmin, authenticateBagian, logoutSession, adminBagianBypass, requireAdmin, AUTH_ERROR } from './session.js';
import { mfaStatus, mfaSetup, mfaEnable, mfaDisable } from './mfa/service.js';
import { getBaginaConfig, getBagianBootstrap, getBeritaAcaraList } from './read/bagian.js';
import { getKalenderBagianPelaksanaan } from './read/kalender.js';
import { getLaporanBootstrap } from './read/laporan.js';
import { getPembayaranItem } from './read/pembayaranItem.js';
import { getMahasiswaByNpm, getDosenOptions, getBagianStaffList, getMasterOptions } from './repo.js';
import { filterKkdSgdDetailOptions } from './read/common.js';
import { registerManualPengajuan } from './pengajuan.js';
import {
  getDashboardBootstrap, getDashboardStats, getPengajuanList, getBagianAggregation,
  getBeritaAcaraAdminList, getLabOptions, getMasterDataMonitor, getPengajuanWithDetails,
  getBaUploadOptions, diagnosticData, getBagianBaSettingsHandler, uploadSuratKeterangan, getUploadMonitor
} from './read/dashboard.js';
import {
  saveMasterKegiatan, saveMasterBagian, saveMasterBiaya, saveConfig,
  saveBagianStaff, saveAdminList, saveBagianBaSettings, saveAccSettings,
  saveMahasiswa, deleteMahasiswa, importMahasiswaCsv, saveMasterRow, deleteMasterRow,
  previewMasterRename, renameMasterValue
} from './write/master.js';
import { auditMasterIntegrity } from './read/masterAudit.js';
import { getActivityLog } from './read/activity.js';
import { logEvent, logError } from './obs/log.js';
import {
  saveBeritaAcaraAdmin, deleteBeritaAcaraAdmin, saveBeritaAcaraBagian, deleteBeritaAcaraBagian,
  deleteDraftBeritaAcaraBagian,
  updateBeritaAcaraBagian, updateBeritaAcaraAdmin, lengkapiBeritaAcaraBagian,
  setBaDosenSesi, setBaLegacy, renameBaDosen, setBaPesertaSesi
} from './write/beritaAcara.js';
import { saveJadwalPelaksanaan, updateJadwalPelaksanaan, cancelJadwalPelaksanaan } from './write/jadwal.js';
import { getBaRepairData } from './read/baRepair.js';
import { applyBaRepair, createJadwalFromBa } from './write/baRepair.js';
import { archiveBeritaAcara, mergeBeritaAcara, restoreBeritaAcara } from './write/baArchive.js';
import { verifyPembayaran, correctPembayaran, gratiskanPembayaran } from './write/pembayaran.js';
import { resetSemester } from './semesterReset.js';
import { restorePrepare, restoreBegin, restoreRows, restoreFinish } from './semesterRestore.js';
import {
  updatePengajuanFields, updateDetailKegiatan, deleteDetailKegiatan,
  updatePengajuanStatus, deletePengajuanAdmin, updateCheckDataPartial, resetUploadBukti, uploadBuktiAdmin
} from './write/pengajuanAdmin.js';
import {
  sendFinalEmail, sendAccFinalToBagian, sendBulkFinalEmail, sendApprovalEmailManual
} from './write/email.js';
import {
  getOrCreateBaAdmin, addBaAdminPesertaBulk, getBaAdminForPengajuan,
  setBaAdminPesertaBerkas, removeBaAdminPeserta, regenerateBaAdminPdf,
  addBaAdminPesertaWithBerkas, setBaAdminBaseFile, removeBaAdminBaseFile,
  setBaAdminSharedBerkas, removeBaAdminSharedBerkas
} from './write/baAdmin.js';

const HANDLERS = {
  authenticateAdmin: (db, args, ctx) => authenticateAdmin(db, args[0], ctx.ip, args[1]),
  mfaStatus: (db, args, ctx) => mfaStatus(db, ctx),
  mfaSetup: (db, args, ctx) => mfaSetup(db, ctx),
  mfaEnable: (db, args, ctx) => mfaEnable(db, args[0], ctx),
  mfaDisable: (db, args, ctx) => mfaDisable(db, args[0], args[1], ctx),
  authenticateBagian: (db, args, ctx) => authenticateBagian(db, args[0], args[1], args[2], ctx.ip),
  logoutSession: (db, args, ctx) => logoutSession(db, ctx.token),
  adminBagianBypass: (db, args, ctx) => adminBagianBypass(db, args[0], args[1], ctx.token, ctx.session),
  getBaginaConfig: (db, args, ctx) => getBaginaConfig(db, ctx),
  getBagianBaSettings: (db, args, ctx) => getBagianBaSettingsHandler(db, ctx),
  getBagianBootstrap: (db, args, ctx) => getBagianBootstrap(db, args[0], args[1], ctx),
  getBeritaAcaraList: (db, args, ctx) => getBeritaAcaraList(db, args[0], args[1], ctx),
  getKalenderBagianPelaksanaan: (db, args, ctx) => getKalenderBagianPelaksanaan(db, ctx),
  getLaporanBootstrap: (db, args, ctx) => getLaporanBootstrap(db, ctx),
  getDashboardBootstrap: (db, args, ctx) => getDashboardBootstrap(db, ctx),
  getDashboardStats: (db, args, ctx) => getDashboardStats(db, ctx),
  getPengajuanList: (db, args, ctx) => getPengajuanList(db, args[0], ctx),
  getBagianAggregation: (db, args, ctx) => getBagianAggregation(db, ctx),
  getBeritaAcaraAdminList: (db, args, ctx) => getBeritaAcaraAdminList(db, ctx),
  getLabOptions: (db, args, ctx) => getLabOptions(db, ctx),
  getMasterDataMonitor: (db, args, ctx) => getMasterDataMonitor(db, ctx),
  getUploadMonitor: (db, args, ctx) => getUploadMonitor(db, ctx),
  getPengajuanWithDetails: (db, args, ctx) => getPengajuanWithDetails(db, args[0], ctx),
  getPembayaranItem: (db, args, ctx) => getPembayaranItem(db, args[0], ctx),
  getBaUploadOptions: (db, args, ctx) => getBaUploadOptions(db, ctx),
  uploadSuratKeterangan: (db, args, ctx) => uploadSuratKeterangan(db, args[0], args[1], ctx),
  diagnosticData: (db, args, ctx) => diagnosticData(db, ctx),
  saveMasterKegiatan: (db, args, ctx) => saveMasterKegiatan(db, args[0], ctx),
  saveMasterBagian: (db, args, ctx) => saveMasterBagian(db, args[0], ctx),
  saveMasterBiaya: (db, args, ctx) => saveMasterBiaya(db, args[0], ctx),
  saveConfig: (db, args, ctx) => saveConfig(db, args[0], ctx),
  saveAccSettings: (db, args, ctx) => saveAccSettings(db, args[0], ctx),
  saveBagianStaff: (db, args, ctx) => saveBagianStaff(db, args[0], ctx),
  saveAdminList: (db, args, ctx) => saveAdminList(db, args[0], ctx),
  saveBagianBaSettings: (db, args, ctx) => saveBagianBaSettings(db, args[0], ctx),
  saveMahasiswa: (db, args, ctx) => saveMahasiswa(db, args[0], ctx),
  deleteMahasiswa: (db, args, ctx) => deleteMahasiswa(db, args[0], ctx),
  importMahasiswaCsv: (db, args, ctx) => importMahasiswaCsv(db, args[0], ctx),
  saveMasterRow: (db, args, ctx) => saveMasterRow(db, args[0], ctx),
  deleteMasterRow: (db, args, ctx) => deleteMasterRow(db, args[0], ctx),
  previewMasterRename: (db, args, ctx) => previewMasterRename(db, args[0], ctx),
  renameMasterValue: (db, args, ctx) => renameMasterValue(db, args[0], ctx),
  auditMasterIntegrity: (db, args, ctx) => auditMasterIntegrity(db, ctx),
  getActivityLog: (db, args, ctx) => getActivityLog(db, args[0], ctx),
  updatePengajuanFields: (db, args, ctx) => updatePengajuanFields(db, args[0], args[1], ctx),
  updateDetailKegiatan: (db, args, ctx) => updateDetailKegiatan(db, args[0], args[1], args[2], ctx),
  deleteDetailKegiatan: (db, args, ctx) => deleteDetailKegiatan(db, args[0], args[1], ctx),
  updatePengajuanStatus: (db, args, ctx) => updatePengajuanStatus(db, args[0], args[1], args[2], args[3], ctx, args[4]),
  verifyPembayaran: (db, args, ctx) => verifyPembayaran(db, args[0], ctx),
  gratiskanPembayaran: (db, args, ctx) => gratiskanPembayaran(db, args[0], ctx),
  correctPembayaran: (db, args, ctx) => correctPembayaran(db, args[0], ctx),
  resetSemester: (db, args, ctx) => resetSemester(db, args, ctx),
  restorePrepare: (db, args, ctx) => restorePrepare(db, args, ctx),
  restoreBegin: (db, args, ctx) => restoreBegin(db, args, ctx),
  restoreRows: (db, args, ctx) => restoreRows(db, args, ctx),
  restoreFinish: (db, args, ctx) => restoreFinish(db, args, ctx),
  deletePengajuanAdmin: (db, args, ctx) => deletePengajuanAdmin(db, args[0], args[1], ctx),
  sendFinalEmail: (db, args, ctx) => sendFinalEmail(db, args[0], ctx),
  sendApprovalEmail: (db, args, ctx) => sendApprovalEmailManual(db, args[0], ctx),
  sendAccFinalToBagian: (db, args, ctx) => sendAccFinalToBagian(db, args[0], ctx),
  sendBulkFinalEmail: (db, args, ctx) => sendBulkFinalEmail(db, args[0], ctx),
  uploadBeritaAcaraAdmin: (db, args, ctx) => saveBeritaAcaraAdmin(db, args[0], ctx),
  deleteBeritaAcaraAdmin: (db, args, ctx) => deleteBeritaAcaraAdmin(db, args[0], ctx),
  deleteBeritaAcaraBagian: (db, args, ctx) => deleteBeritaAcaraBagian(db, args[0], ctx),
  deleteDraftBeritaAcaraBagian: (db, args, ctx) => deleteDraftBeritaAcaraBagian(db, args[0], args[1], ctx),
  uploadBeritaAcaraBagian: (db, args, ctx) => saveBeritaAcaraBagian(db, args[0], args[1], ctx),
  saveJadwalPelaksanaan: (db, args, ctx) => saveJadwalPelaksanaan(db, args[0], args[1], ctx),
  updateJadwalPelaksanaan: (db, args, ctx) => updateJadwalPelaksanaan(db, args[0], args[1], args[2], ctx),
  cancelJadwalPelaksanaan: (db, args, ctx) => cancelJadwalPelaksanaan(db, args[0], args[1], ctx),
  getBaRepairData: (db, args, ctx) => getBaRepairData(db, args[0], ctx),
  applyBaRepair: (db, args, ctx) => applyBaRepair(db, args[0], ctx),
  createJadwalFromBa: (db, args, ctx) => createJadwalFromBa(db, args[0], ctx),
  archiveBeritaAcara: (db, args, ctx) => archiveBeritaAcara(db, args[0], ctx),
  mergeBeritaAcara: (db, args, ctx) => mergeBeritaAcara(db, args[0], ctx),
  restoreBeritaAcara: (db, args, ctx) => restoreBeritaAcara(db, args[0], ctx),
  lengkapiBeritaAcaraBagian: (db, args, ctx) => lengkapiBeritaAcaraBagian(db, args[0], args[1], args[2], ctx),
  updateBeritaAcaraBagian: (db, args, ctx) => updateBeritaAcaraBagian(db, args[0], args[1], ctx),
  setBaDosenSesi: (db, args, ctx) => setBaDosenSesi(db, args[0], args[1], ctx),
  setBaPesertaSesi: (db, args, ctx) => setBaPesertaSesi(db, args[0], args[1], ctx),
  setBaLegacy: (db, args, ctx) => setBaLegacy(db, args[0], args[1], ctx),
  renameBaDosen: (db, args, ctx) => renameBaDosen(db, args[0], args[1], ctx),
  updateBeritaAcaraAdmin: (db, args, ctx) => updateBeritaAcaraAdmin(db, args[0], args[1], ctx),
  getMahasiswaByNpm: async (db, args, ctx) => { await requireAdmin(db, ctx.token, ctx.session); return getMahasiswaByNpm(db, args[0]); },
  getDosenOptions: async (db, args, ctx) => { await requireAdmin(db, ctx.token, ctx.session); return getDosenOptions(db); },
  getBagianStaffList: async (db, args, ctx) => { await requireAdmin(db, ctx.token, ctx.session); return getBagianStaffList(db); },
  getRegistrationOptions: async (db, args, ctx) => {
    await requireAdmin(db, ctx.token, ctx.session);
    const [blok, ujian, sgd, detailSgd, kkd, detailKkd, lab, kegiatanLab] = await Promise.all([
      getMasterOptions(db, 'Blok'),
      getMasterOptions(db, 'Ujian'),
      getMasterOptions(db, 'SGD'),
      getMasterOptions(db, 'Detail SGD'),
      getMasterOptions(db, 'KKD'),
      getMasterOptions(db, 'Detail KKD'),
      getMasterOptions(db, 'Lab'),
      getMasterOptions(db, 'Kegiatan Lab')
    ]);
    return {
      blok, ujian, sgd,
      detailSgd: filterKkdSgdDetailOptions(detailSgd),
      kkd,
      detailKkd: filterKkdSgdDetailOptions(detailKkd),
      detailUjian: filterKkdSgdDetailOptions(detailKkd),
      lab, kegiatanLab
    };
  },
  registerManualPengajuan: async (db, args, ctx) => {
    await requireAdmin(db, ctx.token, ctx.session);
    return registerManualPengajuan(db, args[0], ctx.env);
  },
  updateCheckDataPartial: (db, args, ctx) => updateCheckDataPartial(db, args[0], ctx),
  resetUploadBukti: (db, args, ctx) => resetUploadBukti(db, args[0], args[1], ctx),
  uploadBuktiAdmin: (db, args, ctx) => uploadBuktiAdmin(db, args[0], args[1], ctx),
  baAdminGet: (db, args, ctx) => getBaAdminForPengajuan(db, args[0], ctx),
  baAdminCreate: (db, args, ctx) => getOrCreateBaAdmin(db, args[0], ctx),
  baAdminAddPeserta: (db, args, ctx) => addBaAdminPesertaBulk(db, args[0], args[1], ctx),
  baAdminAddPesertaMassal: (db, args, ctx) => addBaAdminPesertaBulk(db, args[0], args[1], ctx, { requireShared: true }),
  baAdminAddPesertaBerkas: (db, args, ctx) => addBaAdminPesertaWithBerkas(db, args[0], args[1], args[2], ctx),
  baAdminUploadBerkas: async (db, args, ctx) => {
    const set = await setBaAdminPesertaBerkas(db, args[0], args[1], args[2], ctx);
    if (!set.success) return set;
    const regen = await regenerateBaAdminPdf(db, args[0], ctx);
    return { success: true, pages: set.pages, fileUrl: regen.fileUrl || '', needsRegen: !regen.success, message: regen.success ? 'Berkas disimpan.' : (regen.message || 'Berkas tersimpan, PDF gagal dirakit.') };
  },
  baAdminRemovePeserta: (db, args, ctx) => removeBaAdminPeserta(db, args[0], args[1], ctx),
  baAdminRegenerate: (db, args, ctx) => regenerateBaAdminPdf(db, args[0], ctx),
  baAdminSetBaseFile: (db, args, ctx) => setBaAdminBaseFile(db, args[0], args[1], ctx),
  baAdminRemoveBaseFile: (db, args, ctx) => removeBaAdminBaseFile(db, args[0], ctx),
  baAdminSetSharedFile: (db, args, ctx) => setBaAdminSharedBerkas(db, args[0], args[1], ctx),
  baAdminRemoveSharedFile: (db, args, ctx) => removeBaAdminSharedBerkas(db, args[0], ctx)
};

export async function extractToken(db, args) {
  const list = Array.isArray(args) ? args.slice() : [];
  const last = list[list.length - 1];
  if (typeof last === 'string' && last) {
    const session = await getSession(db, last);
    if (session) {
      list.pop();
      return { token: last, rest: list, session };
    }
  }
  return { token: '', rest: list, session: null };
}

export async function dispatchRpc(db, fn, args, ip, env, meta = {}) {
  const handler = HANDLERS[String(fn)];
  if (!handler) {
    return { success: false, message: 'Fitur ' + String(fn) + ' belum tersedia pada tahap ini.' };
  }
  const { token, rest, session } = await extractToken(db, args);
  try {
    return await handler(db, rest, { token, session, ip, env });
  } catch (e) {
    const raw = (e && e.message) ? String(e.message) : String(e);
    const safe = raw === AUTH_ERROR || raw.indexOf('Akses ditolak') === 0;
    if (safe) logEvent('warn', 'rpc_rejected', { fn: String(fn), requestId: meta.requestId });
    else logError('rpc_failed', e, { fn: String(fn), requestId: meta.requestId });
    const result = { error: safe ? raw : 'Terjadi kesalahan pada server. Silakan coba lagi.' };
    if (meta.requestId) result.requestId = meta.requestId;
    return result;
  }
}
