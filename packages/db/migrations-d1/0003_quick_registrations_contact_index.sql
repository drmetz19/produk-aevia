-- Indeks untuk mencari kunjungan per kontak (hasil analisa pasien). IF NOT EXISTS: aman dijalankan ulang.
CREATE INDEX IF NOT EXISTS `quick_registrations_contact` ON `quick_registrations` (`clinic_id`,`contact_id`,`created_at`);
