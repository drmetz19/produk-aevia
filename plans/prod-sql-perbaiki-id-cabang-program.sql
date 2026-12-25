-- Perbaiki id 32 huruf (tanpa tanda hubung) menjadi UUID agar lolos z.uuid(): cabang dan program drmetz tidak bisa diubah, dan konsultasi tidak bisa dikirim.
-- SUDAH dijalankan pemilik di produksi 24 Des 2026. Aman dijalankan ulang: baris ber-id benar tidak disentuh, rujukan pendaftaran/konsultasi/voucher ikut diperbarui.
PRAGMA defer_foreign_keys=on;
UPDATE clinic_branches SET id=substr(id,1,8)||'-'||substr(id,9,4)||'-4'||substr(id,14,3)||'-a'||substr(id,18,3)||'-'||substr(id,21) WHERE length(id)=32;
UPDATE quick_registrations SET branch_id=substr(branch_id,1,8)||'-'||substr(branch_id,9,4)||'-4'||substr(branch_id,14,3)||'-a'||substr(branch_id,18,3)||'-'||substr(branch_id,21) WHERE length(branch_id)=32;
UPDATE programs SET id=substr(id,1,8)||'-'||substr(id,9,4)||'-4'||substr(id,14,3)||'-a'||substr(id,18,3)||'-'||substr(id,21) WHERE length(id)=32;
UPDATE consultation_requests SET program_id=substr(program_id,1,8)||'-'||substr(program_id,9,4)||'-4'||substr(program_id,14,3)||'-a'||substr(program_id,18,3)||'-'||substr(program_id,21) WHERE length(program_id)=32;
UPDATE vouchers SET program_id=substr(program_id,1,8)||'-'||substr(program_id,9,4)||'-4'||substr(program_id,14,3)||'-a'||substr(program_id,18,3)||'-'||substr(program_id,21) WHERE length(program_id)=32;
SELECT (SELECT count(*) FROM clinic_branches WHERE length(id)=36) AS cabang_ok, (SELECT count(*) FROM clinic_branches WHERE length(id)<>36) AS cabang_salah, (SELECT count(*) FROM programs WHERE length(id)=36) AS program_ok, (SELECT count(*) FROM programs WHERE length(id)<>36) AS program_salah, (SELECT count(*) FROM staff WHERE length(id)<>36) AS staf_salah;
