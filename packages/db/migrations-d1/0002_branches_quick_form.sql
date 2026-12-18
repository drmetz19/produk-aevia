-- Cabang klinik + Form Cepat (pendaftaran per cabang), berkas hasil analisa, tautan unggah dari HP,
-- template rekomendasi. Dipindahkan dari migrasi Postgres 0019–0023.
CREATE TABLE `clinic_branches` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'offline' NOT NULL,
	`address` text,
	`whatsapp` text,
	`maps_url` text,
	`hours` text,
	`active` integer DEFAULT true NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clinic_branches_clinic_id_slug_unique` ON `clinic_branches` (`clinic_id`,`slug`);--> statement-breakpoint
CREATE TABLE `quick_registrations` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`contact_id` text,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text,
	`service` text NOT NULL,
	`complaint` text,
	`preferred_date` text,
	`preferred_time` text,
	`status` text DEFAULT 'new' NOT NULL,
	`staff_note` text,
	`analysis_note` text,
	`links` text NOT NULL,
	`recommendations` text NOT NULL,
	`source` text DEFAULT 'form' NOT NULL,
	`utm` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`branch_id`) REFERENCES `clinic_branches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `quick_registrations_clinic_created` ON `quick_registrations` (`clinic_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `quick_registrations_branch` ON `quick_registrations` (`clinic_id`,`branch_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `quick_registrations_contact` ON `quick_registrations` (`clinic_id`,`contact_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `quick_upload_links` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`registration_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`registration_id`) REFERENCES `quick_registrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quick_upload_links_token_hash_unique` ON `quick_upload_links` (`token_hash`);--> statement-breakpoint
CREATE INDEX `quick_upload_links_registration` ON `quick_upload_links` (`registration_id`);--> statement-breakpoint
CREATE TABLE `quick_registration_files` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`registration_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`content_type` text NOT NULL,
	`bytes` integer NOT NULL,
	`caption` text,
	`annotations` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`registration_id`) REFERENCES `quick_registrations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quick_registration_files_registration` ON `quick_registration_files` (`registration_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `clinic_recommendation_templates` (
	`clinic_id` text PRIMARY KEY NOT NULL,
	`items` text NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- Cabang awal DrMetz (bila klinik drmetz ada): Bhayangkara, Cibadak (offline) + DrMetz & Go (online).
-- Alamat sementara = nama cabang (keputusan dr. Metz 2026-12-06); nomor WhatsApp & alamat lengkap menyusul.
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
