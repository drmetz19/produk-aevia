-- Arsipkan klinik lama `drmetz-bhayangkara` (keputusan Dokter 2026-12-21).
-- Jalankan SETELAH klinik `drmetz` terbukti jalan dan hasil prod-sql-cek-drmetz-bhayangkara.sql sudah dilihat.
-- Tidak menghapus apa pun (audit log tidak bisa dihapus, dan hapus klinik akan gagal karena itu):
--   * slug diganti `arsip-drmetz-bhayangkara` → halaman /c/drmetz-bhayangkara tidak terbuka lagi
--   * nama diberi awalan "[Arsip]"
--   * cabang, program, dan staf klinik itu dinonaktifkan (staf tidak bisa masuk ke klinik ini)
-- Bisa dibalik dengan mengembalikan slug/nama dan active = 1.
-- Jalankan dari apps/api:
--   npx wrangler d1 execute aevia --remote --file ../../plans/prod-sql-arsip-drmetz-bhayangkara.sql
UPDATE clinic_branches SET active = 0 WHERE clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz-bhayangkara');
UPDATE programs SET active = 0 WHERE clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz-bhayangkara');
UPDATE staff SET active = 0 WHERE clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz-bhayangkara');
UPDATE clinics SET slug = 'arsip-drmetz-bhayangkara', name = '[Arsip] ' || name WHERE slug = 'drmetz-bhayangkara';
SELECT slug, name FROM clinics WHERE slug LIKE '%drmetz-bhayangkara';
