-- CATATAN URUTAN SKEMA
-- schema.sql ini adalah skema LENGKAP & TERKINI, sudah memuat kolom hasil migrasi
-- (form_key, jam, dosen, kegiatan_key, id_pengajuan, upload_reset_*, dll).
-- Untuk instalasi BARU cukup jalankan file ini. JANGAN menjalankan migrations/*.sql
-- setelahnya, karena ALTER TABLE ADD COLUMN akan gagal "duplicate column name".
-- File di migrations/ hanya untuk database lama yang belum memiliki kolom terkait.

DROP TABLE IF EXISTS pembayaran_revisi;
DROP TABLE IF EXISTS status_history;
DROP TABLE IF EXISTS detail_kegiatan;
DROP TABLE IF EXISTS pengajuan;
DROP TABLE IF EXISTS config;
DROP TABLE IF EXISTS master_bagian;
DROP TABLE IF EXISTS master_kegiatan;
DROP TABLE IF EXISTS mahasiswa;

CREATE TABLE mahasiswa (
  npm TEXT PRIMARY KEY, nama_lengkap TEXT, email TEXT, blok TEXT, keterangan TEXT
);
CREATE TABLE master_kegiatan (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kategori TEXT NOT NULL, nilai TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_master_kegiatan_unique ON master_kegiatan(lower(trim(kategori)), lower(trim(nilai)));
CREATE TABLE master_bagian (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab TEXT, kegiatan_lab TEXT, bagian TEXT, email TEXT
);
CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE pengajuan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT, id_pengajuan TEXT UNIQUE, form_key TEXT, npm TEXT, nama_lengkap TEXT, email TEXT,
  no_hp_wa TEXT, blok TEXT, jenis_kegiatan TEXT, dosen TEXT, tanggal_pelaksanaan TEXT,
  keterangan TEXT, link_surat_keterangan TEXT, status TEXT, catatan_admin TEXT,
  notifikasi_terkirim_pada TEXT, status_notifikasi_email TEXT, error_notifikasi_email TEXT,
  lampiran_email TEXT, nomor_surat TEXT, link_acc_inhal TEXT, link_bukti_bayar TEXT,
  link_final TEXT, status_info_bagian TEXT, waktu_info_bagian TEXT, email_bagian TEXT,
  catatan_info_bagian TEXT, updated_at TEXT, sumber TEXT,
  upload_reset_at TEXT, upload_reset_by TEXT, upload_reset_note TEXT,
  status_pembayaran TEXT NOT NULL DEFAULT 'belum',
  kesesuaian_pembayaran TEXT,
  nominal_dibayar INTEGER,
  tanggal_bayar TEXT,
  metode_bayar TEXT,
  catatan_verifikasi TEXT,
  verified_at TEXT,
  verified_by TEXT,
  payment_revision INTEGER NOT NULL DEFAULT 0,
  payment_gate_exempt INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE detail_kegiatan (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, id_pengajuan TEXT,
  jenis_kegiatan TEXT, pilihan TEXT, detail TEXT, tanggal_pelaksanaan TEXT, bagian TEXT
);
CREATE TABLE status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, id_pengajuan TEXT,
  status TEXT, catatan TEXT, actor_email TEXT
);
CREATE TABLE pembayaran_revisi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_pengajuan TEXT NOT NULL,
  revision INTEGER NOT NULL,
  mode TEXT NOT NULL,
  status_lama TEXT, status_baru TEXT,
  kesesuaian_lama TEXT, kesesuaian_baru TEXT,
  nominal_lama INTEGER, nominal_baru INTEGER,
  tanggal_lama TEXT, tanggal_baru TEXT,
  metode_lama TEXT, metode_baru TEXT,
  alasan TEXT, catatan TEXT, actor TEXT, created_at TEXT,
  before_json TEXT, after_json TEXT
);
CREATE INDEX idx_pembayaran_revisi_pengajuan ON pembayaran_revisi(id_pengajuan, revision);
CREATE INDEX idx_pengajuan_npm ON pengajuan(npm);
CREATE UNIQUE INDEX idx_pengajuan_form_key ON pengajuan(form_key);
CREATE UNIQUE INDEX idx_pengajuan_nomor_surat_unique ON pengajuan(nomor_surat) WHERE nomor_surat IS NOT NULL AND nomor_surat <> '';
CREATE INDEX idx_detail_pengajuan ON detail_kegiatan(id_pengajuan);
CREATE INDEX idx_history_pengajuan ON status_history(id_pengajuan);
CREATE INDEX idx_history_timestamp ON status_history(timestamp);

INSERT INTO mahasiswa (npm, nama_lengkap, email, blok, keterangan) VALUES
('2201010001','Aisyah Putri','aisyah@contoh.com','A',''),
('2201010002','Budi Santoso','budi@contoh.com','B',''),
('2201010003','Citra Dewi','citra@contoh.com','A','');

INSERT INTO master_kegiatan (kategori, nilai) VALUES
('Blok','A'),('Blok','B'),
('Ujian','UAS'),('Ujian','UTS'),
('SGD','SGD 1'),('Detail SGD','Materi A'),
('KKD','KKD 1'),('Detail KKD','Materi B'),
('Lab','Lab Anatomi'),('Kegiatan Lab','Praktikum 1'),
('Dosen','dr. Andi');

INSERT INTO master_bagian (lab, kegiatan_lab, bagian, email) VALUES
('Lab Anatomi','Praktikum 1','Anatomi','anatomi@contoh.com');

INSERT INTO config (key, value) VALUES ('BUKTI_MODE','strict');

DROP TABLE IF EXISTS log_data;
DROP TABLE IF EXISTS nomor_surat;
DROP TABLE IF EXISTS id_sequence;
DROP TABLE IF EXISTS check_data;
DROP TABLE IF EXISTS master_biaya;
DROP TABLE IF EXISTS berita_acara_admin_berkas;
DROP TABLE IF EXISTS berita_acara_admin_peserta;
DROP TABLE IF EXISTS berita_acara_admin;
DROP TABLE IF EXISTS berita_acara_peserta;
DROP TABLE IF EXISTS ba_peserta_sesi;
DROP TABLE IF EXISTS berita_acara_sesi;
DROP TABLE IF EXISTS ba_dosen;
DROP TABLE IF EXISTS jadwal_dosen;
DROP TABLE IF EXISTS jadwal_peserta;
DROP TABLE IF EXISTS jadwal_pelaksanaan;
DROP TABLE IF EXISTS berita_acara;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS bagian_staff;
DROP TABLE IF EXISTS admin_mfa;
DROP TABLE IF EXISTS admin;
DROP TABLE IF EXISTS uploads;
DROP TABLE IF EXISTS auth_throttle;
DROP TABLE IF EXISTS log_upload;
DROP TABLE IF EXISTS audit_log;

CREATE TABLE admin (
  id INTEGER PRIMARY KEY AUTOINCREMENT, password TEXT, nama TEXT
);
CREATE TABLE admin_mfa (
  admin_id INTEGER PRIMARY KEY, secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
  recovery TEXT NOT NULL DEFAULT '[]', last_step INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT
);
CREATE TABLE bagian_staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, kategori TEXT, nama TEXT, pass TEXT
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY, role TEXT, nama TEXT, kategori TEXT, sub_bagian TEXT,
  kategoris TEXT, admin_id INTEGER, created_at TEXT, expires_at TEXT
);
CREATE TABLE auth_throttle (
  key TEXT PRIMARY KEY, fail_count INTEGER NOT NULL DEFAULT 0,
  window_start TEXT, locked_until TEXT
);
CREATE TABLE uploads (
  id TEXT PRIMARY KEY, pengajuan_id TEXT, kind TEXT, file_name TEXT, mime_type TEXT,
  size INTEGER, content TEXT, created_at TEXT, created_by TEXT
);
CREATE INDEX idx_uploads_pengajuan ON uploads(pengajuan_id);
CREATE TABLE log_upload (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, id_pengajuan TEXT, npm TEXT,
  nama_lengkap TEXT, blok TEXT, jenis_kegiatan TEXT, detail TEXT, tanggal TEXT,
  link_acc_inhal TEXT, link_bukti_bayar TEXT
);
CREATE INDEX idx_log_upload_pengajuan ON log_upload(id_pengajuan);
CREATE INDEX idx_log_upload_timestamp ON log_upload(timestamp);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, actor_email TEXT,
  aksi TEXT, target TEXT, detail TEXT, alasan TEXT
);
CREATE INDEX idx_audit_log_timestamp ON audit_log(timestamp);
CREATE TABLE berita_acara (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT, bagian TEXT, blok TEXT,
  nama_kegiatan TEXT, tanggal_pelaksanaan TEXT, jam TEXT, dosen TEXT, jumlah_peserta TEXT,
  file_name TEXT, file_url TEXT, catatan TEXT, sumber TEXT, kegiatan_key TEXT, label TEXT DEFAULT '',
  jadwal_id TEXT DEFAULT '', archived_at TEXT DEFAULT '', archived_by TEXT DEFAULT '',
  archive_reason TEXT DEFAULT '', merged_into TEXT DEFAULT '', updated_at TEXT DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 0, legacy_sesi INTEGER NOT NULL DEFAULT 0,
  legacy_reason TEXT DEFAULT '', legacy_at TEXT DEFAULT '', legacy_by TEXT DEFAULT ''
);
CREATE INDEX idx_ba_archived ON berita_acara(archived_at);
CREATE TABLE berita_acara_peserta (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT, id_pengajuan TEXT, npm TEXT,
  nama_lengkap TEXT, blok TEXT, bagian TEXT, status_pengajuan TEXT
);
CREATE TABLE berita_acara_sesi (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT NOT NULL,
  jadwal_id TEXT NOT NULL, urutan INTEGER DEFAULT 1,
  tanggal_snapshot TEXT DEFAULT '', jam_snapshot TEXT DEFAULT '',
  dosen_snapshot TEXT DEFAULT '', jumlah_peserta_snapshot INTEGER DEFAULT 0
);
CREATE TABLE jadwal_pelaksanaan (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, jadwal_id TEXT, bagian TEXT, blok TEXT,
  nama_kegiatan TEXT, kegiatan_key TEXT, tanggal TEXT, jam TEXT, dosen TEXT, catatan TEXT,
  active INTEGER DEFAULT 1, created_by TEXT, updated_at TEXT
);
CREATE TABLE jadwal_peserta (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, jadwal_id TEXT, id_pengajuan TEXT, npm TEXT,
  nama_lengkap TEXT, blok TEXT, status_pengajuan TEXT
);
CREATE INDEX idx_jadwal_kegiatan_key ON jadwal_pelaksanaan(kegiatan_key);
CREATE INDEX idx_jadwal_peserta_jadwal_id ON jadwal_peserta(jadwal_id);
CREATE INDEX idx_jadwal_peserta_pengajuan ON jadwal_peserta(id_pengajuan);
CREATE TABLE jadwal_dosen (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, jadwal_id TEXT NOT NULL,
  nama TEXT NOT NULL, nama_key TEXT NOT NULL, urutan INTEGER DEFAULT 1
);
CREATE INDEX idx_jadwal_dosen_jadwal_id ON jadwal_dosen(jadwal_id, urutan);
CREATE UNIQUE INDEX idx_jadwal_dosen_unique ON jadwal_dosen(jadwal_id, nama_key);
CREATE TABLE ba_dosen (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT NOT NULL,
  nama TEXT NOT NULL, nama_key TEXT NOT NULL, urutan INTEGER DEFAULT 1
);
CREATE INDEX idx_ba_dosen_ba_id ON ba_dosen(ba_id, urutan);
CREATE UNIQUE INDEX idx_ba_dosen_unique ON ba_dosen(ba_id, nama_key);
CREATE TABLE ba_peserta_sesi (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT,
  ba_id TEXT NOT NULL, jadwal_id TEXT NOT NULL,
  id_pengajuan TEXT DEFAULT '', npm TEXT DEFAULT '', nama_lengkap TEXT DEFAULT '',
  status_hadir TEXT NOT NULL DEFAULT 'Belum', sumber TEXT DEFAULT '',
  created_at TEXT DEFAULT '', updated_at TEXT DEFAULT ''
);
CREATE UNIQUE INDEX idx_ba_peserta_sesi_unique ON ba_peserta_sesi(ba_id, jadwal_id, npm) WHERE npm <> '';
CREATE TABLE berita_acara_admin (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT, bagian TEXT, blok TEXT,
  nama_kegiatan TEXT, tanggal_pelaksanaan TEXT, jam TEXT, jumlah_peserta TEXT, file_name TEXT,
  file_url TEXT, catatan TEXT, sumber TEXT, kegiatan_key TEXT,
  updated_at TEXT, needs_regen INTEGER DEFAULT 0,
  base_file_url TEXT DEFAULT '', base_file_name TEXT DEFAULT ''
);
CREATE TABLE berita_acara_admin_peserta (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT, id_pengajuan TEXT, npm TEXT,
  nama_lengkap TEXT, blok TEXT, bagian TEXT, status_pengajuan TEXT,
  urutan INTEGER, active INTEGER DEFAULT 1
);
CREATE TABLE berita_acara_admin_berkas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, ba_id TEXT, id_pengajuan TEXT, npm TEXT,
  urutan INTEGER, page_index INTEGER, file_name TEXT, file_url TEXT,
  page_count INTEGER DEFAULT 1, byte_size INTEGER DEFAULT 0, active INTEGER DEFAULT 1, superseded_at TEXT,
  scope TEXT DEFAULT 'peserta'
);
CREATE TABLE master_biaya (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kegiatan TEXT, biaya TEXT
);
CREATE TABLE check_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, check_id TEXT, id_pengajuan TEXT,
  npm TEXT, nama_lengkap TEXT, blok TEXT, jenis_kegiatan TEXT, pilihan TEXT, detail TEXT,
  tanggal_pelaksanaan TEXT, bagian TEXT, dosen TEXT, hadir TEXT, catatan TEXT,
  updated_at TEXT, biaya TEXT
);
CREATE TABLE nomor_surat (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, tahun TEXT, last_number INTEGER,
  updated_at TEXT
);
CREATE TABLE id_sequence (
  scope TEXT PRIMARY KEY, last_number INTEGER NOT NULL DEFAULT 0, updated_at TEXT
);
CREATE TABLE log_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, payload TEXT
);
CREATE INDEX idx_ba_ba_id ON berita_acara(ba_id);
CREATE INDEX idx_ba_kegiatan_key ON berita_acara(kegiatan_key);
CREATE INDEX idx_ba_admin_kegiatan_key ON berita_acara_admin(kegiatan_key);
CREATE INDEX idx_ba_admin_berkas_ba_id ON berita_acara_admin_berkas(ba_id);
CREATE INDEX idx_ba_admin_berkas_pengajuan_active ON berita_acara_admin_berkas(id_pengajuan, active);
CREATE INDEX idx_ba_admin_peserta_ba_active ON berita_acara_admin_peserta(ba_id, active);
CREATE INDEX idx_ba_admin_peserta_pengajuan_active ON berita_acara_admin_peserta(id_pengajuan, active);
CREATE INDEX idx_ba_admin_berkas_ba_scope_active ON berita_acara_admin_berkas(ba_id, scope, active);
CREATE INDEX idx_ba_peserta_ba_id ON berita_acara_peserta(ba_id);
CREATE INDEX idx_ba_peserta_pengajuan ON berita_acara_peserta(id_pengajuan);
CREATE INDEX idx_ba_sesi_ba_id ON berita_acara_sesi(ba_id);
CREATE UNIQUE INDEX idx_ba_sesi_jadwal_id ON berita_acara_sesi(jadwal_id);
CREATE INDEX idx_ba_peserta_sesi_ba ON ba_peserta_sesi(ba_id, jadwal_id);
CREATE INDEX idx_ba_peserta_sesi_npm ON ba_peserta_sesi(npm);
CREATE INDEX idx_check_data_pengajuan ON check_data(id_pengajuan);
CREATE INDEX idx_pengajuan_blok ON pengajuan(blok);
CREATE INDEX idx_pengajuan_status ON pengajuan(status);
CREATE INDEX idx_jadwal_active_tanggal ON jadwal_pelaksanaan(active, tanggal);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE UNIQUE INDEX idx_nomor_surat_type_tahun ON nomor_surat(type, tahun);
