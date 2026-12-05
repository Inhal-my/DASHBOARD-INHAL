<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

class AlterBeritaAcaraForSesi extends Migration
{
    public function up()
    {
        $columns = [
            'jadwal_id'      => "ALTER TABLE berita_acara ADD COLUMN jadwal_id VARCHAR(64) NOT NULL DEFAULT '' AFTER ba_id",
            'jam'            => "ALTER TABLE berita_acara ADD COLUMN jam VARCHAR(16) NOT NULL DEFAULT '' AFTER tanggal_pelaksanaan",
            'dosen'          => "ALTER TABLE berita_acara ADD COLUMN dosen VARCHAR(255) NOT NULL DEFAULT '' AFTER jam",
            'kegiatan_key'   => "ALTER TABLE berita_acara ADD COLUMN kegiatan_key VARCHAR(400) NOT NULL DEFAULT '' AFTER nama_kegiatan",
            'label'          => "ALTER TABLE berita_acara ADD COLUMN label VARCHAR(255) NOT NULL DEFAULT '' AFTER kegiatan_key",
            'updated_at'     => 'ALTER TABLE berita_acara ADD COLUMN updated_at DATETIME NULL',
            'revision'       => 'ALTER TABLE berita_acara ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1',
            'archived_at'    => 'ALTER TABLE berita_acara ADD COLUMN archived_at DATETIME NULL',
            'archived_by'    => "ALTER TABLE berita_acara ADD COLUMN archived_by VARCHAR(150) NOT NULL DEFAULT ''",
            'archive_reason' => 'ALTER TABLE berita_acara ADD COLUMN archive_reason TEXT NULL',
            'merged_into'    => "ALTER TABLE berita_acara ADD COLUMN merged_into VARCHAR(64) NOT NULL DEFAULT ''",
            'legacy_sesi'    => 'ALTER TABLE berita_acara ADD COLUMN legacy_sesi TINYINT(1) NOT NULL DEFAULT 0',
            'legacy_reason'  => 'ALTER TABLE berita_acara ADD COLUMN legacy_reason TEXT NULL',
            'legacy_at'      => 'ALTER TABLE berita_acara ADD COLUMN legacy_at DATETIME NULL',
            'legacy_by'      => "ALTER TABLE berita_acara ADD COLUMN legacy_by VARCHAR(150) NOT NULL DEFAULT ''",
        ];

        foreach ($columns as $name => $sql) {
            if (! $this->hasColumn('berita_acara', $name)) {
                $this->db->query($sql);
            }
        }

        if ($this->hasIndex('berita_acara', 'uq_ba_bagian_duplikat')) {
            $this->db->query('ALTER TABLE berita_acara DROP INDEX uq_ba_bagian_duplikat');
        }
        if (! $this->hasIndex('berita_acara', 'idx_ba_kegiatan_key')) {
            $this->db->query('ALTER TABLE berita_acara ADD KEY idx_ba_kegiatan_key (kegiatan_key)');
        }

        if (! $this->hasColumn('berita_acara_peserta', 'id_pengajuan')) {
            $this->db->query("ALTER TABLE berita_acara_peserta ADD COLUMN id_pengajuan VARCHAR(64) NOT NULL DEFAULT ''");
        }
        if (! $this->hasColumn('berita_acara_peserta', 'hadir')) {
            $this->db->query('ALTER TABLE berita_acara_peserta ADD COLUMN hadir TINYINT(1) NOT NULL DEFAULT 0');
        }

        $nullable = $this->db->query(
            "SELECT IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'berita_acara_peserta' AND COLUMN_NAME = 'npm'"
        )->getRow();
        if ($nullable && $nullable->n === 'YES') {
            $this->db->query("UPDATE berita_acara_peserta SET npm = '' WHERE npm IS NULL");
            $this->db->query("ALTER TABLE berita_acara_peserta MODIFY npm VARCHAR(30) NOT NULL DEFAULT ''");
        }
    }

    public function down()
    {
        foreach (['legacy_by', 'legacy_at', 'legacy_reason', 'legacy_sesi', 'merged_into', 'archive_reason', 'archived_by', 'archived_at', 'revision', 'updated_at', 'label', 'kegiatan_key', 'dosen', 'jam', 'jadwal_id'] as $name) {
            if ($this->hasColumn('berita_acara', $name)) {
                $this->db->query('ALTER TABLE berita_acara DROP COLUMN ' . $name);
            }
        }
        foreach (['hadir', 'id_pengajuan'] as $name) {
            if ($this->hasColumn('berita_acara_peserta', $name)) {
                $this->db->query('ALTER TABLE berita_acara_peserta DROP COLUMN ' . $name);
            }
        }
    }

    private function hasColumn(string $table, string $column): bool
    {
        $row = $this->db->query(
            'SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            [$table, $column]
        )->getRow();

        return $row && (int) $row->c > 0;
    }

    private function hasIndex(string $table, string $index): bool
    {
        $row = $this->db->query(
            'SELECT COUNT(*) AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
            [$table, $index]
        )->getRow();

        return $row && (int) $row->c > 0;
    }
}
