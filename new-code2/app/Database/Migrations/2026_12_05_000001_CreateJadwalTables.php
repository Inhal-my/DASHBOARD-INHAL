<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

class CreateJadwalTables extends Migration
{
    public function up()
    {
        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS id_sequence (
  scope VARCHAR(64) NOT NULL,
  last_number INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (scope)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS jadwal_pelaksanaan (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  bagian VARCHAR(150) NOT NULL,
  blok VARCHAR(100) NOT NULL DEFAULT '',
  nama_kegiatan VARCHAR(255) NOT NULL,
  kegiatan_key VARCHAR(400) NOT NULL,
  tanggal DATE NOT NULL,
  jam VARCHAR(16) NOT NULL DEFAULT '',
  dosen TEXT NULL,
  catatan TEXT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_by VARCHAR(150) NOT NULL DEFAULT '',
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_jadwal_id (jadwal_id),
  KEY idx_jadwal_bagian_tanggal (bagian, tanggal),
  KEY idx_jadwal_key (kegiatan_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS jadwal_peserta (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  id_pengajuan VARCHAR(64) NOT NULL DEFAULT '',
  npm VARCHAR(30) NOT NULL,
  nama_lengkap VARCHAR(150) NOT NULL DEFAULT '',
  blok VARCHAR(100) NOT NULL DEFAULT '',
  bagian VARCHAR(150) NOT NULL DEFAULT '',
  status_pengajuan VARCHAR(40) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uq_jadwal_npm (jadwal_id, npm),
  KEY idx_jadwal_peserta_npm (npm)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->db->query(<<<'SQL'
CREATE TABLE IF NOT EXISTS jadwal_dosen (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  timestamp DATETIME NOT NULL,
  jadwal_id VARCHAR(64) NOT NULL,
  nama VARCHAR(150) NOT NULL,
  nama_key VARCHAR(150) NOT NULL,
  urutan INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_jadwal_dosen (jadwal_id, nama_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        if (! $this->hasConstraint('jadwal_peserta', 'fk_jp_jadwal')) {
            $this->db->query(<<<'SQL'
ALTER TABLE jadwal_peserta
  ADD CONSTRAINT fk_jp_jadwal FOREIGN KEY (jadwal_id) REFERENCES jadwal_pelaksanaan (jadwal_id) ON DELETE CASCADE;
SQL);
        }

        if (! $this->hasConstraint('jadwal_dosen', 'fk_jd_jadwal')) {
            $this->db->query(<<<'SQL'
ALTER TABLE jadwal_dosen
  ADD CONSTRAINT fk_jd_jadwal FOREIGN KEY (jadwal_id) REFERENCES jadwal_pelaksanaan (jadwal_id) ON DELETE CASCADE;
SQL);
        }
    }

    private function hasConstraint(string $table, string $constraint): bool
    {
        $row = $this->db->query(
            'SELECT COUNT(*) AS c FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?',
            [$table, $constraint]
        )->getRow();

        return $row && (int) $row->c > 0;
    }

    public function down()
    {
        $this->db->query('SET FOREIGN_KEY_CHECKS=0');
        $this->db->query('DROP TABLE IF EXISTS jadwal_dosen');
        $this->db->query('DROP TABLE IF EXISTS jadwal_peserta');
        $this->db->query('DROP TABLE IF EXISTS jadwal_pelaksanaan');
        $this->db->query('DROP TABLE IF EXISTS id_sequence');
        $this->db->query('SET FOREIGN_KEY_CHECKS=1');
    }
}
