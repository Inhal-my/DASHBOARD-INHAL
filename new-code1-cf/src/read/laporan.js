import { requireAdmin } from '../session.js';
import { toClientRow } from './columns.js';
import { formatRupiah, formatBiaya, getMasterOptions, getBiayaMap, getBiayaOverrideMap, resolveBiayaForPengajuan, buildDetailRowsByPengajuan, resolveBagian12, kegiatanKey } from './common.js';
import { computeUploadBukti, mapPembayaranRevisiRow } from './pembayaranItem.js';
import { computeUnitProgress } from './kegiatan.js';
import { buildBaPelaksanaanAudit } from './baAudit.js';
import { loadBaSesiMap, loadBaSesiRows, baJadwalIds, baIdByJadwal as buildBaIdByJadwal } from './baSesi.js';
import { loadBaDosenMap, loadJadwalDosenMap, dosenListFor, baDosenListFor } from './dosen.js';
import { buildPesertaSesiTemuan } from './laporanVerifikasi.js';
import { paymentGatePassed } from '../paymentGate.js';

function baSumber(r) {
  const s = String((r && r.Sumber) || '').trim().toLowerCase();
  return s === 'admin' ? 'Admin' : 'Bagian';
}

export async function getLaporanBootstrap(db, ctx) {
  await requireAdmin(db, ctx.token, ctx.session);
  const pengajuan = (await db.prepare('SELECT * FROM pengajuan').all()).results || [];
  const details = (await db.prepare('SELECT * FROM detail_kegiatan').all()).results || [];
  const histories = (await db.prepare('SELECT * FROM status_history').all()).results || [];
  const ba = (await db.prepare("SELECT * FROM berita_acara WHERE COALESCE(archived_at, '') = ''").all()).results || [];
  const biayaMap = await getBiayaMap(db);
  const overrideMap = await getBiayaOverrideMap(db);
  const baActiveIds = new Set(ba.map((r) => String(r.ba_id || '').trim()).filter(Boolean));
  const baPeserta = (await db.prepare('SELECT * FROM berita_acara_peserta').all()).results || [];
  const baPengajuanIds = new Set(baPeserta
    .filter((r) => baActiveIds.has(String(r.ba_id || '').trim()))
    .map((r) => String(r.id_pengajuan || '').trim()).filter(Boolean));
  let revisionRows = [];
  try {
    revisionRows = (await db.prepare('SELECT * FROM pembayaran_revisi ORDER BY id ASC').all()).results || [];
  } catch (_) {
    revisionRows = [];
  }
  let uploadRows = [];
  try {
    uploadRows = (await db.prepare(
      'SELECT id_pengajuan, timestamp, link_acc_inhal, link_bukti_bayar FROM log_upload ORDER BY timestamp ASC, id ASC'
    ).all()).results || [];
  } catch (_) {
    uploadRows = [];
  }
  const uploadsByPengajuan = {};
  for (const r of uploadRows) {
    const idp = String(r.id_pengajuan || '').trim();
    if (!idp) continue;
    if (!uploadsByPengajuan[idp]) uploadsByPengajuan[idp] = [];
    uploadsByPengajuan[idp].push({
      timestamp: String(r.timestamp || '').trim(),
      linkBukti: String(r.link_bukti_bayar || '').trim()
    });
  }
  const pesertaMap = {};
  for (const r of baPeserta) {
    const id = String(r.ba_id || '').trim();
    if (!id) continue;
    if (!pesertaMap[id]) pesertaMap[id] = [];
    pesertaMap[id].push({ npm: String(r.npm || '').trim(), namaLengkap: String(r.nama_lengkap || '').trim(), blok: String(r.blok || '').trim() });
  }

  const jadwalRows = (await db.prepare('SELECT * FROM jadwal_pelaksanaan').all()).results || [];
  const jadwalPesertaRows = (await db.prepare('SELECT * FROM jadwal_peserta').all()).results || [];
  const jadwalPesertaByJadwal = {};
  for (const p of jadwalPesertaRows) {
    const j = String(p.jadwal_id || '').trim();
    if (!j) continue;
    if (!jadwalPesertaByJadwal[j]) jadwalPesertaByJadwal[j] = [];
    jadwalPesertaByJadwal[j].push({
      npm: String(p.npm || '').trim(),
      namaLengkap: String(p.nama_lengkap || '').trim(),
      blok: String(p.blok || '').trim(),
      statusPengajuan: String(p.status_pengajuan || '').trim()
    });
  }
  const sesiMap = await loadBaSesiMap(db);
  const baDosenMap = await loadBaDosenMap(db);
  const jadwalDosenMap = await loadJadwalDosenMap(db);
  // Rincian per sesi untuk Opsi A: dosen diambil dari jadwal_dosen tiap sesi.
  // Sesi yang jadwalnya sudah tidak ada tetap ditampilkan agar selisih terlihat.
  const jadwalInfoById = {};
  for (const r of jadwalRows) {
    const jid = String(r.jadwal_id || '').trim();
    if (!jid) continue;
    jadwalInfoById[jid] = {
      jadwalId: jid,
      tanggal: String(r.tanggal || '').trim(),
      jam: String(r.jam || '').trim(),
      dosenList: dosenListFor(jadwalDosenMap, jid, r.dosen),
      active: Number(r.active) === 1
    };
  }
  const baSesiRows = await loadBaSesiRows(db);
  const sesiMetaByKey = {};
  for (const row of baSesiRows) {
    sesiMetaByKey[row.baId + '::' + row.jadwalId] = row;
  }
  let baPesertaSesiRows = [];
  try {
    baPesertaSesiRows = (await db.prepare(
      'SELECT ba_id, jadwal_id, npm, nama_lengkap, status_hadir, sumber FROM ba_peserta_sesi'
    ).all()).results || [];
  } catch (_) {
    baPesertaSesiRows = [];
  }
  const baPesertaSesiByKey = {};
  const baPesertaSesiManual = {};
  for (const row of baPesertaSesiRows) {
    const baId = String(row.ba_id || '').trim();
    const jadwalId = String(row.jadwal_id || '').trim();
    if (!baId || !jadwalId) continue;
    const key = baId + '::' + jadwalId;
    const npm = String(row.npm || '').trim();
    const sumber = String(row.sumber || '').trim();
    if (sumber && sumber !== 'backfill') baPesertaSesiManual[key] = true;
    if (!npm) continue;
    if (!baPesertaSesiByKey[key]) baPesertaSesiByKey[key] = [];
    baPesertaSesiByKey[key].push({
      npm: npm,
      namaLengkap: String(row.nama_lengkap || '').trim(),
      statusHadir: String(row.status_hadir || 'Belum').trim() || 'Belum',
      sumber: sumber
    });
  }
  const mapPesertaBa = (list) => (Array.isArray(list) ? list : []).map((p) => ({
    npm: String((p && p.npm) || '').trim(),
    namaLengkap: String((p && (p.namaLengkap || p.nama_lengkap)) || '').trim(),
    statusHadir: String((p && (p.statusHadir || p.status_hadir)) || 'Belum').trim() || 'Belum',
    sumber: String((p && p.sumber) || '').trim()
  }));
  // BA tanpa tautan sesi memakai satu sesi virtual dari daftar dosen BA.
  const baSesiDetail = (c) => {
    const baId = String(c['BA ID'] || '').trim();
    const pesertaBa = mapPesertaBa(c.peserta);
    const ids = Array.isArray(c.jadwalIds) ? c.jadwalIds : [];
    if (!ids.length) {
      const list = Array.isArray(c.DosenList) && c.DosenList.length
        ? c.DosenList.slice()
        : (c.Dosen ? [c.Dosen] : []);
      return [{
        jadwalId: '',
        urutan: 0,
        tanggal: String(c['Tanggal Pelaksanaan'] || '').trim(),
        jam: String(c.Jam || '').trim(),
        dosenList: list,
        virtual: true,
        active: false,
        source: 'ba',
        tanggalSnapshot: '',
        jamSnapshot: '',
        dosenSnapshot: '',
        jumlahPesertaSnapshot: 0,
        peserta: pesertaBa.map((p) => Object.assign({}, p, { sumber: p.sumber || 'ba' })),
        pesertaBaCount: pesertaBa.length,
        pesertaJadwalCount: 0,
        pesertaUnikCount: new Set(pesertaBa.map((p) => p.npm).filter(Boolean)).size
      }];
    }
    return ids.map((value, index) => {
      const jid = String(value || '').trim();
      const info = jadwalInfoById[jid] || null;
      const meta = sesiMetaByKey[baId + '::' + jid] || {};
      const sesiKey = baId + '::' + jid;
      const snap = baPesertaSesiByKey[sesiKey] || [];
      const manual = !!baPesertaSesiManual[sesiKey];
      const peserta = (snap.length || manual)
        ? snap.slice()
        : pesertaBa.map((p) => Object.assign({}, p, { sumber: p.sumber || 'ba' }));
      const jadwalPeserta = jadwalPesertaByJadwal[jid] || [];
      const dosenList = info && info.dosenList.length
        ? info.dosenList.slice()
        : String(meta.dosenSnapshot || '').split(';').map((s) => s.trim()).filter(Boolean);
      return {
        jadwalId: jid,
        urutan: Number(meta.urutan) || index + 1,
        tanggal: String(meta.tanggalSnapshot || (info ? info.tanggal : '') || '').trim(),
        jam: String(meta.jamSnapshot || (info ? info.jam : '') || '').trim(),
        dosenList: dosenList,
        virtual: false,
        active: info ? info.active : false,
        source: info ? 'jadwal' : 'hilang',
        tanggalSnapshot: String(meta.tanggalSnapshot || '').trim(),
        jamSnapshot: String(meta.jamSnapshot || '').trim(),
        dosenSnapshot: String(meta.dosenSnapshot || '').trim(),
        jumlahPesertaSnapshot: Number(meta.jumlahPesertaSnapshot) || 0,
        peserta: peserta,
        pesertaBaCount: peserta.length,
        pesertaJadwalCount: jadwalPeserta.length,
        pesertaUnikCount: new Set(peserta.map((p) => p.npm).filter(Boolean)).size
      };
    });
  };
  const baIdByJadwal = buildBaIdByJadwal(ba, sesiMap);
  const jadwalList = [];
  for (const r of jadwalRows) {
    if (Number(r.active) !== 1) continue;
    const jid = String(r.jadwal_id || '').trim();
    const jBagian = String(r.bagian || '').trim();
    const jBlok = String(r.blok || '').trim();
    const jNama = String(r.nama_kegiatan || '').trim();
    const jKey = String(r.kegiatan_key || '').trim() || kegiatanKey(jBagian, jBlok, jNama);
    const jDosenList = dosenListFor(jadwalDosenMap, jid, r.dosen);
    jadwalList.push({
      jadwalId: jid, kegiatanKey: jKey, bagian: jBagian, blok: jBlok,
      namaKegiatan: jNama, label: jNama,
      tanggal: String(r.tanggal || '').trim(), jam: String(r.jam || '').trim(),
      dosen: jDosenList[0] || String(r.dosen || '').trim(),
      dosenList: jDosenList,
      catatan: String(r.catatan || '').trim(),
      peserta: jadwalPesertaByJadwal[jid] || [], baId: baIdByJadwal[jid] || ''
    });
  }

  const baMemberByKey = {};
  const baKeyByBaId = {};
  for (const b of ba) {
    const c = toClientRow('berita_acara', b);
    if (baSumber(c) !== 'Bagian') continue;
    const id = String(b.ba_id || '').trim();
    if (!id) continue;
    baKeyByBaId[id] = String(b.kegiatan_key || '').trim() || kegiatanKey(c.Bagian, c.Blok, c['Nama Kegiatan']);
  }
  for (const r of baPeserta) {
    const key = baKeyByBaId[String(r.ba_id || '').trim()];
    const idp = String(r.id_pengajuan || '').trim();
    if (!key || !idp) continue;
    if (!baMemberByKey[key]) baMemberByKey[key] = new Set();
    baMemberByKey[key].add(idp);
  }

  const detailById = {};
  for (const d of details) {
    const k = String(d.id_pengajuan || '').trim();
    if (!detailById[k]) detailById[k] = [];
    detailById[k].push(toClientRow('detail_kegiatan', d));
  }
  const historyById = {};
  for (const h of histories) {
    const k = String(h.id_pengajuan || '').trim();
    if (!historyById[k]) historyById[k] = [];
    historyById[k].push(toClientRow('status_history', h));
  }
  const rawDetailsById = buildDetailRowsByPengajuan(details);

  let totalPendaftar = 0, totalDitolak = 0, totalMenunggu = 0, totalDisetujui = 0, totalAcc = 0, totalBiaya = 0;
  const perJenis = {}, perBlok = {}, perStatus = {};
  const rows = pengajuan.map((p) => {
    const id = String(p.id_pengajuan || '').trim();
    const row = toClientRow('pengajuan', p);
    const status = String(row.Status || '').trim();
    totalPendaftar++;
    if (status === 'Ditolak') totalDitolak++;
    if (status === 'Menunggu') totalMenunggu++;
    if (status === 'Disetujui') totalDisetujui++;
    if (status === 'ACC') totalAcc++;
    perStatus[status || 'Lainnya'] = (perStatus[status || 'Lainnya'] || 0) + 1;
    const jenis = String(row['Jenis Kegiatan'] || 'Lainnya').trim();
    perJenis[jenis] = (perJenis[jenis] || 0) + 1;
    const blok = String(row.Blok || '-').trim();
    perBlok[blok] = (perBlok[blok] || 0) + 1;
    row.Biaya = resolveBiayaForPengajuan(row, biayaMap, overrideMap, rawDetailsById[id]);
    row['Biaya Rupiah'] = formatBiaya(row.Biaya);
    // Link final hanya berlaku selama status ACC.
    if (status !== 'ACC') row['Link Final'] = '';
    row['Masuk BA'] = baPengajuanIds.has(id);
    row['Pembayaran Final'] = !!String(row['Link Final'] || '').trim() || row['Masuk BA'];
    row['Email Final Diizinkan'] = paymentGatePassed(p);
    totalBiaya += row.Biaya;
    return { pengajuan: row, details: detailById[id] || [], history: historyById[id] || [] };
  });

  const sortedBa = ba.slice().sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  const beritaAcara = sortedBa.filter((r) => baSumber(toClientRow('berita_acara', r)) === 'Bagian').map((r) => {
    const c = toClientRow('berita_acara', r);
    const baId = String(r.ba_id || '').trim();
    c.peserta = pesertaMap[baId] || [];
    c.jadwalIds = baJadwalIds(sesiMap, r.ba_id, r.jadwal_id);
    c.jumlahSesi = c.jadwalIds.length;
    c.legacySesi = Number(r.legacy_sesi) === 1;
    const list = baDosenListFor(baDosenMap, jadwalDosenMap, baId, c.jadwalIds, c.Dosen);
    c.DosenList = list;
    if (list.length) c.Dosen = list[0];
    c.sesi = baSesiDetail(c);
    return c;
  });
  const pesertaSesiTemuan = buildPesertaSesiTemuan(beritaAcara);
  const pesertaSesiByBa = {};
  for (const item of pesertaSesiTemuan) {
    if (!pesertaSesiByBa[item.baId]) pesertaSesiByBa[item.baId] = [];
    pesertaSesiByBa[item.baId].push(item);
  }
  for (const c of beritaAcara) {
    c.pesertaSesiTemuan = pesertaSesiByBa[String(c['BA ID'] || '').trim()] || [];
  }

  const pushUnique = (list, v) => {
    const s = String(v || '').replace(/\s+/g, ' ').trim();
    if (s && list.indexOf(s) === -1) list.push(s);
  };
  const dosen = [];
  pengajuan.forEach((p) => pushUnique(dosen, toClientRow('pengajuan', p).Dosen));
  beritaAcara.forEach((c) => {
    const list = Array.isArray(c.DosenList) && c.DosenList.length ? c.DosenList : (c.Dosen ? [c.Dosen] : []);
    list.forEach((d) => pushUnique(dosen, d));
  });
  dosen.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const blok = [];
  pengajuan.forEach((p) => pushUnique(blok, toClientRow('pengajuan', p).Blok));
  ba.forEach((b) => pushUnique(blok, toClientRow('berita_acara', b).Blok));
  blok.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

  const labs = await getMasterOptions(db, 'Lab');
  const baAdmin = (await db.prepare('SELECT * FROM berita_acara_admin').all()).results || [];
  const baAdminClient = baAdmin.map((r) => toClientRow('berita_acara_admin', r));
  const baClientUnits = sortedBa
    .filter((r) => baSumber(toClientRow('berita_acara', r)) === 'Bagian')
    .map((r) => {
      const c = toClientRow('berita_acara', r);
      const baId = String(r.ba_id || '').trim();
      c.peserta = pesertaMap[baId] || [];
      c.jadwalIds = baJadwalIds(sesiMap, r.ba_id, r.jadwal_id);
      c.jumlahSesi = c.jadwalIds.length;
      c.legacySesi = Number(r.legacy_sesi) === 1;
      const list = baDosenListFor(baDosenMap, jadwalDosenMap, baId, c.jadwalIds, c.Dosen);
      c.DosenList = list;
      if (list.length) c.Dosen = list[0];
      c.sesi = baSesiDetail(c);
      c.pesertaSesiTemuan = pesertaSesiByBa[baId] || [];
      return c;
    });

  const units = [];
  const unitIndex = {};
  for (const row of rows) {
    const p = row.pengajuan;
    const idp = String(p['ID Pengajuan'] || '').trim();
    for (const d of row.details) {
      const bagian = resolveBagian12(String(d['Jenis Kegiatan'] || d.Bagian || '').trim(), String(d.Pilihan || d.Bagian || '').trim(), '', labs) || String(d.Bagian || '').trim() || 'Lainnya';
      const blokUnit = String(p.Blok || '').trim();
      const pilihan = String(d.Pilihan || '').trim();
      const detailText = String(d.Detail || '').trim();
      const label = detailText ? (pilihan + ' - ' + detailText) : (pilihan || '-');
      const key = kegiatanKey(bagian, blokUnit, label);
      if (unitIndex[key] === undefined) {
        unitIndex[key] = units.length;
        units.push({
          key,
          bagian,
          blok: blokUnit,
          label,
          jenis: String(d['Jenis Kegiatan'] || '').trim(),
          peserta: [],
          baPendukung: [],
          baPelaksanaan: [],
          pelaksanaan: [],
          dosenList: [],
          jadwal: []
        });
      }
      const u = units[unitIndex[key]];
      if (!u.peserta.some((x) => x.idPengajuan === idp)) {
        const memberSet = baMemberByKey[key];
        const statusP = String(p.Status || '').trim();
        u.peserta.push({
          idPengajuan: idp,
          npm: String(p.NPM || '').trim(),
          namaLengkap: String(p['Nama Lengkap'] || '').trim(),
          statusPengajuan: statusP,
          linkFinal: statusP === 'ACC' ? String(p['Link Final'] || '').trim() : '',
          masukBa: !!(memberSet && memberSet.has(idp))
        });
      }
    }
  }
  const attach = (list, bucket) => {
    for (const b of list) {
      const key = b['Kegiatan Key'] || kegiatanKey(b.Bagian, b.Blok, b['Nama Kegiatan']);
      const u = unitIndex[key] !== undefined ? units[unitIndex[key]] : null;
      if (!u) continue;
      u[bucket].push(b);
    }
  };
  attach(baAdminClient, 'baPendukung');
  attach(baClientUnits, 'baPelaksanaan');
  for (const u of units) {
    u.pelaksanaan = u.baPelaksanaan.map((b) => ({
      baId: b['BA ID'], tanggal: b['Tanggal Pelaksanaan'], jam: b.Jam || '', dosen: b.Dosen || '',
      dosenList: Array.isArray(b.DosenList) && b.DosenList.length ? b.DosenList : (b.Dosen ? [b.Dosen] : []),
      jadwalIds: b.jadwalIds || [], jumlahSesi: b.jumlahSesi || 0,
      sesi: Array.isArray(b.sesi) ? b.sesi : []
    }));
    const dosenSet = [];
    for (const b of u.pelaksanaan) {
      for (const d of b.dosenList) if (d && dosenSet.indexOf(d) === -1) dosenSet.push(d);
    }
    u.dosenList = dosenSet;
    u.progress = computeUnitProgress(u);
    u.counts = u.progress.counts;
  }

  const jadwalByKey = {};
  for (const j of jadwalList) {
    if (!jadwalByKey[j.kegiatanKey]) jadwalByKey[j.kegiatanKey] = [];
    jadwalByKey[j.kegiatanKey].push({
      jadwalId: j.jadwalId, tanggal: j.tanggal, jam: j.jam, dosen: j.dosen,
      dosenList: j.dosenList || [],
      catatan: j.catatan, peserta: j.peserta, baId: j.baId
    });
  }
  for (const u of units) u.jadwal = jadwalByKey[u.key] || [];
  const baAudit = buildBaPelaksanaanAudit(units, jadwalList);

  const uploadBukti = pengajuan.map((p) => {
    const idp = String(p.id_pengajuan || '').trim();
    const upload = computeUploadBukti(p, uploadsByPengajuan[idp] || []);
    return { idPengajuan: idp, waktuUploadBukti: upload.waktuUploadBukti, sumberUpload: upload.sumberUpload };
  });

  return {
    summary: { totalPendaftar, totalDitolak, totalMenunggu, totalDisetujui, totalAcc, totalBiaya, perJenis, perBlok, perStatus },
    rows,
    uploadBukti,
    beritaAcara,
    dosen,
    dosenOptions: await getMasterOptions(db, 'Dosen'),
    blok,
    kegiatan: units,
    jadwal: jadwalList,
    baAudit: { summary: baAudit.summary },
    pembayaranRevisi: revisionRows.map(mapPembayaranRevisiRow),
    bagian: { categories: ['Ujian', 'SGD', 'KKD'], labs }
  };
}
