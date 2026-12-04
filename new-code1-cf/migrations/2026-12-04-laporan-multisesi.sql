-- Laporan Bagian & Dosen multi-sesi.
--
-- 1) Peserta per sesi (ba_peserta_sesi) agar laporan bisa menjawab siapa
--    hadir di sesi ke-2, bukan hanya gabungan peserta BA.
-- 2) Snapshot sesi saat BA disahkan (berita_acara_sesi) agar laporan tidak
--    berubah bila jadwal diedit setelahnya.
--
-- Jalankan sekali pada database lama. Instalasi baru memakai schema.sql.

ALTER TABLE berita_acara_sesi ADD COLUMN tanggal_snapshot TEXT DEFAULT '';
ALTER TABLE berita_acara_sesi ADD COLUMN jam_snapshot TEXT DEFAULT '';
ALTER TABLE berita_acara_sesi ADD COLUMN dosen_snapshot TEXT DEFAULT '';
ALTER TABLE berita_acara_sesi ADD COLUMN jumlah_peserta_snapshot INTEGER DEFAULT 0;

CREATE TABLE IF NOT EXISTS ba_peserta_sesi (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT,
  ba_id TEXT NOT NULL, jadwal_id TEXT NOT NULL,
  id_pengajuan TEXT DEFAULT '', npm TEXT DEFAULT '', nama_lengkap TEXT DEFAULT '',
  status_hadir TEXT NOT NULL DEFAULT 'Belum', sumber TEXT DEFAULT '',
  created_at TEXT DEFAULT '', updated_at TEXT DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ba_peserta_sesi_unique
  ON ba_peserta_sesi(ba_id, jadwal_id, npm) WHERE npm <> '';

CREATE INDEX IF NOT EXISTS idx_ba_peserta_sesi_ba
  ON ba_peserta_sesi(ba_id, jadwal_id);

CREATE INDEX IF NOT EXISTS idx_ba_peserta_sesi_npm
  ON ba_peserta_sesi(npm);

-- Snapshot sesi dari jadwal yang masih ada. BA tanpa jadwal dibiarkan kosong
-- dan tetap ditampilkan sebagai sesi virtual.
UPDATE berita_acara_sesi
SET tanggal_snapshot = COALESCE((
      SELECT j.tanggal FROM jadwal_pelaksanaan j
      WHERE j.jadwal_id = berita_acara_sesi.jadwal_id
    ), ''),
    jam_snapshot = COALESCE((
      SELECT j.jam FROM jadwal_pelaksanaan j
      WHERE j.jadwal_id = berita_acara_sesi.jadwal_id
    ), ''),
    dosen_snapshot = COALESCE((
      SELECT group_concat(d.nama, '; ') FROM jadwal_dosen d
      WHERE d.jadwal_id = berita_acara_sesi.jadwal_id
    ), ''),
    jumlah_peserta_snapshot = COALESCE((
      SELECT COUNT(*) FROM jadwal_peserta p
      WHERE p.jadwal_id = berita_acara_sesi.jadwal_id
    ), 0)
WHERE COALESCE(tanggal_snapshot, '') = '';

-- Backfill peserta per sesi.
--
-- Kehadiran per sesi historis tidak bisa ditebak. Untuk setiap BA yang sudah
-- tertaut sesi, seluruh peserta BA disalin ke setiap sesi dengan status
-- 'Belum' dan sumber 'backfill'. Admin dapat menyesuaikan roster per sesi
-- lewat Menu Perbaikan Laporan Bagian.
INSERT OR IGNORE INTO ba_peserta_sesi
  (timestamp, ba_id, jadwal_id, id_pengajuan, npm, nama_lengkap,
   status_hadir, sumber, created_at, updated_at)
SELECT COALESCE(NULLIF(TRIM(p.timestamp), ''), s.timestamp),
       s.ba_id, s.jadwal_id,
       COALESCE(p.id_pengajuan, ''), p.npm, COALESCE(p.nama_lengkap, ''),
       'Belum', 'backfill', datetime('now'), datetime('now')
FROM berita_acara_sesi s
JOIN berita_acara_peserta p ON p.ba_id = s.ba_id
WHERE TRIM(COALESCE(s.jadwal_id, '')) <> ''
  AND TRIM(COALESCE(p.npm, '')) <> '';
