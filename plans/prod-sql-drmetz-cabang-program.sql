-- Klinik `drmetz` (DRMETZ Clinic Sukabumi, alamat utama aevia.biz.id): 3 cabang + 3 program.
-- Keputusan Dokter 2026-12-21: ketiga cabang dipakai, WhatsApp/alamat lengkap menyusul;
-- 3 program contoh, harga tampil "Segera hadir" (price_mode coming_soon), akses terbuka tanpa voucher.
-- Aman dijalankan ulang (INSERT OR IGNORE pada slug unik per klinik). Hanya menyentuh klinik slug 'drmetz'.
-- Jalankan dari apps/api:
--   npx wrangler d1 execute aevia --remote --file ../../plans/prod-sql-drmetz-cabang-program.sql

INSERT OR IGNORE INTO `clinic_branches` (`id`, `clinic_id`, `slug`, `name`, `kind`, `address`, `active`, `sort`, `created_at`)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       c.`id`, b.`slug`, b.`name`, b.`kind`, b.`address`, 1, b.`sort`, CAST(unixepoch('subsec') * 1000 AS integer)
FROM `clinics` c
JOIN (
  SELECT 'bhayangkara' AS `slug`, 'DrMetz Bhayangkara' AS `name`, 'offline' AS `kind`, 'Bhayangkara' AS `address`, 1 AS `sort`
  UNION ALL SELECT 'cibadak', 'DrMetz Cibadak', 'offline', 'Cibadak', 2
  UNION ALL SELECT 'drmetz-and-go', 'DrMetz & Go (Online)', 'online', 'DrMetz & Go', 3
) b
WHERE c.`slug` = 'drmetz';

INSERT OR IGNORE INTO `programs` (`id`, `clinic_id`, `slug`, `name`, `summary`, `duration_weeks`, `price_idr`, `price_mode`, `access`, `includes`, `active`, `sort_order`, `created_at`)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       c.`id`, p.`slug`, p.`name`, p.`summary`, p.`weeks`, p.`price`, 'coming_soon', 'open', p.`includes`, 1, p.`sort`, CAST(unixepoch('subsec') * 1000 AS integer)
FROM `clinics` c
JOIN (
  SELECT 'konsultasi-healthy-aging' AS `slug`, 'Konsultasi Healthy Aging' AS `name`,
         'Sesi konsultasi dengan profesional untuk memahami kondisi Anda dan menyusun arah langkah berikutnya.' AS `summary`,
         NULL AS `weeks`, 450000 AS `price`,
         '["Telaah hasil assessment","Konsultasi 1 sesi bersama profesional","Ringkasan dan rencana personal"]' AS `includes`, 1 AS `sort`
  UNION ALL SELECT 'pendampingan-kulit-8-minggu', 'Program Pendampingan Kulit 8 Minggu',
         'Pendampingan bertahap untuk kesehatan kulit, dengan tinjauan berkala bersama profesional.',
         8, 1850000, '["Analisis kulit awal","Rencana perawatan personal","Check-in dan tinjauan berkala"]', 2
  UNION ALL SELECT 'komposisi-tubuh-12-minggu', 'Program Komposisi Tubuh 12 Minggu',
         'Pendampingan bertahap untuk pola makan, aktivitas, dan komposisi tubuh yang lebih seimbang.',
         12, 2950000, '["Pemeriksaan komposisi tubuh awal","Rencana nutrisi dan aktivitas","Tinjauan progres berkala"]', 3
) p
WHERE c.`slug` = 'drmetz';

-- Hasil (harus 3 cabang dan 3 program):
SELECT 'cabang' AS jenis, b.slug, b.name, b.active FROM clinic_branches b JOIN clinics c ON c.id = b.clinic_id WHERE c.slug = 'drmetz'
UNION ALL
SELECT 'program', p.slug, p.name || ' [' || p.price_mode || ', ' || p.access || ']', p.active FROM programs p JOIN clinics c ON c.id = p.clinic_id WHERE c.slug = 'drmetz';
