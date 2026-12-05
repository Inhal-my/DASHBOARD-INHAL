<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

class CreateBaSesiTables extends Migration
{
    public function up()
    {
        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS berita_acara_sesi (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  ba_id VARCHAR(64) NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  kegiatan_key VARCHAR(400) NOT NULL DEFAULT '',
  tanggal DATE NULL,
  jam VARCHAR(16) NOT NULL DEFAULT '',
  dosen_snapshot TEXT NULL,
  peserta_count INT NOT NULL DEFAULT 0,
  sumber VARCHAR(30) NOT NULL DEFAULT '',
  urutan INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bas_jadwal (jadwal_id),
  KEY idx_bas_ba (ba_id),
  CONSTRAINT fk_bas_ba FOREIGN KEY (ba_id) REFERENCES berita_acara (ba_id) ON DELETE CASCADE,
  CONSTRAINT fk_bas_jadwal FOREIGN KEY (jadwal_id) REFERENCES jadwal_pelaksanaan (jadwal_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS ba_sesi_dosen (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  ba_id VARCHAR(64) NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  nama VARCHAR(150) NOT NULL,
  nama_key VARCHAR(150) NOT NULL,
  urutan INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bsd (ba_id, jadwal_id, nama_key),
  KEY idx_bsd_ba (ba_id),
  CONSTRAINT fk_bsd_ba FOREIGN KEY (ba_id) REFERENCES berita_acara (ba_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS ba_peserta_sesi (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  ba_id VARCHAR(64) NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  npm VARCHAR(30) NOT NULL,
  hadir TINYINT(1) NOT NULL DEFAULT 0,
  sumber VARCHAR(20) NOT NULL DEFAULT 'sync',
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bps (ba_id, jadwal_id, npm),
  KEY idx_bps_ba (ba_id),
  CONSTRAINT fk_bps_ba FOREIGN KEY (ba_id) REFERENCES berita_acara (ba_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS ba_dosen (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  ba_id VARCHAR(64) NOT NULL,
  nama VARCHAR(150) NOT NULL,
  nama_key VARCHAR(150) NOT NULL,
  urutan INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ba_dosen (ba_id, nama_key),
  CONSTRAINT fk_bd_ba FOREIGN KEY (ba_id) REFERENCES berita_acara (ba_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down()
    {
        $this->db->query('SET FOREIGN_KEY_CHECKS=0');
        foreach (['ba_dosen', 'ba_peserta_sesi', 'ba_sesi_dosen', 'berita_acara_sesi'] as $table) {
            $this->db->query('DROP TABLE IF EXISTS ' . $table);
        }
        $this->db->query('SET FOREIGN_KEY_CHECKS=1');
    }
}
