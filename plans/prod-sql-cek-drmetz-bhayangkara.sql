-- HANYA MEMBACA. Isi klinik lama `drmetz-bhayangkara` sebelum diarsipkan (jumlah saja, tanpa data pasien).
-- Jalankan dari apps/api:
--   npx wrangler d1 execute aevia --remote --file ../../plans/prod-sql-cek-drmetz-bhayangkara.sql
SELECT c.slug, c.name,
  (SELECT count(*) FROM clinic_branches x WHERE x.clinic_id = c.id) AS cabang,
  (SELECT count(*) FROM programs x WHERE x.clinic_id = c.id) AS program,
  (SELECT count(*) FROM staff x WHERE x.clinic_id = c.id AND x.active = 1) AS staf_aktif,
  (SELECT count(*) FROM patients x WHERE x.clinic_id = c.id) AS pasien,
  (SELECT count(*) FROM contacts x WHERE x.clinic_id = c.id) AS kontak,
  (SELECT count(*) FROM quick_registrations x WHERE x.clinic_id = c.id) AS pendaftaran_cepat
FROM clinics c WHERE c.slug = 'drmetz-bhayangkara';
-- Email staf aktif (untuk memastikan ini akun uji, bukan akun sungguhan):
SELECT s.email, s.role FROM staff s JOIN clinics c ON c.id = s.clinic_id WHERE c.slug = 'drmetz-bhayangkara' AND s.active = 1;
