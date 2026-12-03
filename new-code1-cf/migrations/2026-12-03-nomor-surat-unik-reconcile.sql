-- Jaring pengaman agar nomor surat resmi tidak pernah terbit ganda.
-- Nilai kosong/NULL dikecualikan agar pengajuan yang belum menerima nomor
-- tetap boleh banyak (NULL dan '' tidak ikut unik).
CREATE UNIQUE INDEX IF NOT EXISTS idx_pengajuan_nomor_surat_unique
ON pengajuan(nomor_surat)
WHERE nomor_surat IS NOT NULL AND nomor_surat <> '';

-- Selaraskan counter dengan nomor tertinggi yang sudah terbit. Contoh:
-- counter 344 sedangkan nomor terpakai 361 -> counter menjadi 361 sehingga
-- alokasi runtime berikutnya (counter + 1) menjadi 362, bukan 345.
UPDATE nomor_surat AS ns
SET last_number = MAX(
  ns.last_number,
  COALESCE((
    SELECT MAX(CAST(substr(p.nomor_surat, 1, instr(p.nomor_surat, '/') - 1) AS INTEGER))
    FROM pengajuan p
    WHERE p.nomor_surat IS NOT NULL
      AND p.nomor_surat <> ''
      AND p.nomor_surat LIKE '%/' || ns.type || '/FKIK-UMSU/%/' || ns.tahun
  ), 0)
);
