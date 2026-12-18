-- Hasil analisa baru terlihat pasien setelah dokter membagikannya. Baris lama bawaannya BELUM dibagikan (NULL).
ALTER TABLE `quick_registrations` ADD `shared_at` integer;--> statement-breakpoint
ALTER TABLE `quick_registrations` ADD `shared_by` text REFERENCES `staff`(`id`);
--> statement-breakpoint
-- Berkas punya gerbang sendiri: berkas yang masuk SETELAH dibagikan (mis. lewat tautan QR publik) tetap tertutup sampai dibagikan lagi.
ALTER TABLE `quick_registration_files` ADD `shared_at` integer;
