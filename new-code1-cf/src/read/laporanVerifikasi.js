// Temuan peserta per sesi untuk Menu Perbaikan Laporan Bagian.
// Modul ini murni (tidak menyentuh DB) agar mudah diuji dan dipakai ulang
// oleh getLaporanBootstrap.

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function intOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

// Hanya sesi nyata yang dipakai. Sesi virtual (BA tanpa tautan) dan sesi
// yang jadwalnya hilang sudah ditangani oleh Menu Perbaikan existing.
export function buildPesertaSesiTemuan(beritaAcara) {
  const out = [];
  for (const ba of beritaAcara || []) {
    const baId = str(ba && ba['BA ID']);
    if (!baId) continue;
    const sesi = Array.isArray(ba && ba.sesi) ? ba.sesi : [];
    for (const s of sesi) {
      if (!s || s.virtual) continue;
      const jadwalId = str(s.jadwalId);
      if (!jadwalId || s.source === 'hilang') continue;
      const pBa = intOf(s.pesertaBaCount);
      const pJadwal = intOf(s.pesertaJadwalCount);
      if (pJadwal === 0 && pBa > 0) {
        out.push({
          baId: baId,
          jadwalId: jadwalId,
          jenis: 'Sesi tanpa peserta',
          detail: 'Sesi ' + jadwalId + ' pada BA ' + baId + ' belum punya peserta jadwal, tetapi BA mencantumkan ' + pBa + ' peserta.'
        });
      } else if (pBa !== pJadwal) {
        out.push({
          baId: baId,
          jadwalId: jadwalId,
          jenis: 'Peserta tidak cocok',
          detail: 'Peserta sesi ' + jadwalId + ' pada BA ' + baId + ' tidak cocok: BA ' + pBa + ', jadwal ' + pJadwal + '.'
        });
      }
    }
  }
  return out;
}
