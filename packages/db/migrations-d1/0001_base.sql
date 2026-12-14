-- Skema awal Aevia di Cloudflare D1 (SQLite). Dibangkitkan dari src/schema.ts (drizzle-kit), lalu ditambah
-- indeks, unik parsial, CHECK penting, dan trigger kekekalan dari migrasi Postgres 0001–0019.
-- Isolasi antarklinik dijaga aplikasi (packages/db/src/tenant.ts), bukan RLS.
CREATE TABLE `api_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`name` text NOT NULL,
	`mode` text DEFAULT 'live' NOT NULL,
	`prefix` text NOT NULL,
	`key_hash` text NOT NULL,
	`scopes` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_key_hash_unique` ON `api_keys` (`key_hash`);--> statement-breakpoint
CREATE TABLE `assessment_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`assessment_id` text NOT NULL,
	`question_id` text NOT NULL,
	`value` integer,
	`text` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assessment_id`) REFERENCES `assessments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assessment_answers_assessment_id_question_id_unique` ON `assessment_answers` (`assessment_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `assessments` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`flagged` integer DEFAULT false NOT NULL,
	`result` text,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`actor_type` text NOT NULL,
	`actor_id` text,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`before` text,
	`after` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `care_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`consultation_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content` text NOT NULL,
	`summary` text NOT NULL,
	`signed_by` text,
	`signed_at` integer,
	`signature_hash` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consultation_id`) REFERENCES `consultations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`signed_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `checkins` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`care_plan_id` text,
	`values` text NOT NULL,
	`note` text,
	`mood` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`care_plan_id`) REFERENCES `care_plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `clinic_connectors` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`kind` text NOT NULL,
	`config` text NOT NULL,
	`last_sync_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clinic_connectors_clinic_id_kind_unique` ON `clinic_connectors` (`clinic_id`,`kind`);--> statement-breakpoint
CREATE TABLE `clinic_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clinic_settings_clinic_id_key_unique` ON `clinic_settings` (`clinic_id`,`key`);--> statement-breakpoint
CREATE TABLE `clinics` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`tagline` text,
	`brand_mode` text DEFAULT 'cobrand' NOT NULL,
	`logo_url` text,
	`colors` text NOT NULL,
	`font` text,
	`assistant_name` text DEFAULT 'Sovia' NOT NULL,
	`assistant_name_status` text DEFAULT 'approved' NOT NULL,
	`avatar_url` text,
	`custom_domain` text,
	`custom_domain_verified` integer DEFAULT false NOT NULL,
	`logo_key` text,
	`avatar_key` text,
	`pending_assistant_name` text,
	`pending_avatar_key` text,
	`assistant_review_note` text,
	`assistant_submitted_at` integer,
	`llm_enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clinics_slug_unique` ON `clinics` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `clinics_custom_domain_unique` ON `clinics` (`custom_domain`);--> statement-breakpoint
CREATE TABLE `connector_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`connector_id` text NOT NULL,
	`event_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_status_code` integer,
	`last_error` text,
	`external_ref` text,
	`next_attempt_at` integer,
	`created_at` integer NOT NULL,
	`delivered_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connector_id`) REFERENCES `clinic_connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_deliveries_event_id_connector_id_unique` ON `connector_deliveries` (`event_id`,`connector_id`);--> statement-breakpoint
CREATE TABLE `consents` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`scope` text NOT NULL,
	`granted_at` integer,
	`revoked_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `consents_patient_id_scope_unique` ON `consents` (`patient_id`,`scope`);--> statement-breakpoint
CREATE TABLE `consultation_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`program_id` text NOT NULL,
	`assessment_id` text,
	`prep` text NOT NULL,
	`status` text DEFAULT 'submitted' NOT NULL,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assessment_id`) REFERENCES `assessments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `consultations` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`request_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`professional_id` text NOT NULL,
	`scheduled_at` integer NOT NULL,
	`meeting_url` text NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`external_ref` text,
	`payment_status` text,
	`external_updated_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`request_id`) REFERENCES `consultation_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`professional_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `consultations_request_id_unique` ON `consultations` (`request_id`);--> statement-breakpoint
CREATE TABLE `contact_stage_history` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`from_stage` text,
	`to_stage` text NOT NULL,
	`mode` text NOT NULL,
	`trigger` text,
	`reason` text,
	`actor_type` text DEFAULT 'system' NOT NULL,
	`actor_id` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text,
	`name` text,
	`email` text,
	`phone` text,
	`source` text DEFAULT 'other' NOT NULL,
	`source_detail` text,
	`utm` text NOT NULL,
	`tags` text NOT NULL,
	`notes` text,
	`owner_staff_id` text,
	`value_idr` integer,
	`external_source` text,
	`external_ref` text,
	`stage` text DEFAULT 'new' NOT NULL,
	`stage_changed_at` integer NOT NULL,
	`lost_reason` text,
	`intake` text,
	`created_by_staff_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`owner_staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_staff_id`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_patient_id_unique` ON `contacts` (`patient_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	`delivered_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `external_context` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`source` text NOT NULL,
	`data` text NOT NULL,
	`recorded_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `inbound_events` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`source` text NOT NULL,
	`event_id` text NOT NULL,
	`result` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_events_clinic_id_source_event_id_unique` ON `inbound_events` (`clinic_id`,`source`,`event_id`);--> statement-breakpoint
CREATE TABLE `llm_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`purpose` text NOT NULL,
	`model` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer DEFAULT 0 NOT NULL,
	`fallback` integer DEFAULT false NOT NULL,
	`fallback_reason` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `oauth_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`name` text NOT NULL,
	`client_id` text NOT NULL,
	`secret_hash` text NOT NULL,
	`scopes` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_clients_client_id_unique` ON `oauth_clients` (`client_id`);--> statement-breakpoint
CREATE TABLE `otp_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`subject_type` text NOT NULL,
	`clinic_id` text,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`consumed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `password_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`purpose` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `password_tokens_token_hash_unique` ON `password_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE `patients` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`global_subject_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `patients_clinic_id_email_unique` ON `patients` (`clinic_id`,`email`);--> statement-breakpoint
CREATE TABLE `platform_admins` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `platform_admins_email_unique` ON `platform_admins` (`email`);--> statement-breakpoint
CREATE TABLE `prescriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`consultation_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`items` text NOT NULL,
	`issued_by` text,
	`issued_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consultation_id`) REFERENCES `consultations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issued_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `programs` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`duration_weeks` integer,
	`price_idr` integer,
	`price_mode` text DEFAULT 'amount' NOT NULL,
	`access` text DEFAULT 'open' NOT NULL,
	`includes` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `programs_clinic_id_slug_unique` ON `programs` (`clinic_id`,`slug`);--> statement-breakpoint
CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`due_at` integer NOT NULL,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `skin_analyses` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`consultation_id` text NOT NULL,
	`scores` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`updated_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consultation_id`) REFERENCES `consultations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skin_analyses_consultation_id_unique` ON `skin_analyses` (`consultation_id`);--> statement-breakpoint
CREATE TABLE `skin_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`consultation_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`content_type` text NOT NULL,
	`angle` text DEFAULT 'front' NOT NULL,
	`taken_at` integer NOT NULL,
	`annotations` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consultation_id`) REFERENCES `consultations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `soap_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`consultation_id` text NOT NULL,
	`subjective` text DEFAULT '' NOT NULL,
	`objective` text DEFAULT '' NOT NULL,
	`assessment` text DEFAULT '' NOT NULL,
	`plan` text DEFAULT '' NOT NULL,
	`updated_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`consultation_id`) REFERENCES `consultations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `staff`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `soap_notes_consultation_id_unique` ON `soap_notes` (`consultation_id`);--> statement-breakpoint
CREATE TABLE `staff` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_email_unique` ON `staff` (`email`);--> statement-breakpoint
CREATE TABLE `staff_credentials` (
	`email` text PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `voucher_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`voucher_id` text NOT NULL,
	`patient_id` text NOT NULL,
	`request_id` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`voucher_id`) REFERENCES `vouchers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`request_id`) REFERENCES `consultation_requests`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `voucher_redemptions_voucher_id_patient_id_unique` ON `voucher_redemptions` (`voucher_id`,`patient_id`);--> statement-breakpoint
CREATE TABLE `vouchers` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`code` text NOT NULL,
	`program_id` text,
	`max_uses` integer,
	`used_count` integer DEFAULT 0 NOT NULL,
	`expires_at` integer,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vouchers_clinic_id_code_unique` ON `vouchers` (`clinic_id`,`code`);--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`event_id` text NOT NULL,
	`endpoint_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_status_code` integer,
	`last_error` text,
	`next_attempt_at` integer,
	`created_at` integer NOT NULL,
	`delivered_at` integer,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `webhook_endpoints`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `webhook_endpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`clinic_id` text NOT NULL,
	`url` text NOT NULL,
	`secret` text NOT NULL,
	`events` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`clinic_id`) REFERENCES `clinics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prescriptions_consultation_version` ON `prescriptions` (`consultation_id`,`version`);
--> statement-breakpoint
CREATE UNIQUE INDEX `care_plans_consultation_version` ON `care_plans` (`consultation_id`,`version`);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_deliveries_event_endpoint` ON `webhook_deliveries` (`event_id`,`endpoint_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_email` ON `contacts` (`clinic_id`,`email`) WHERE `email` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_phone` ON `contacts` (`clinic_id`,`phone`) WHERE `phone` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_external` ON `contacts` (`clinic_id`,`external_source`,`external_ref`) WHERE `external_ref` IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `api_keys_clinic` ON `api_keys` (`clinic_id`);
--> statement-breakpoint
CREATE INDEX `audit_logs_entity` ON `audit_logs` (`clinic_id`,`entity`,`entity_id`,`at`);
--> statement-breakpoint
CREATE INDEX `care_plans_patient` ON `care_plans` (`patient_id`,`status`,`signed_at` DESC);
--> statement-breakpoint
CREATE INDEX `checkins_patient` ON `checkins` (`patient_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `connector_deliveries_due` ON `connector_deliveries` (`next_attempt_at`) WHERE `status` = 'pending';
--> statement-breakpoint
CREATE INDEX `consultation_requests_queue` ON `consultation_requests` (`clinic_id`,`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `consultations_external_ref` ON `consultations` (`clinic_id`,`external_ref`) WHERE `external_ref` IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `contact_stage_history_contact` ON `contact_stage_history` (`contact_id`,`at`);
--> statement-breakpoint
CREATE INDEX `contacts_recent` ON `contacts` (`clinic_id`,`created_at` DESC);
--> statement-breakpoint
CREATE INDEX `contacts_stage` ON `contacts` (`clinic_id`,`stage`);
--> statement-breakpoint
CREATE INDEX `contacts_sync` ON `contacts` (`clinic_id`,`updated_at`,`id`);
--> statement-breakpoint
CREATE INDEX `events_pending` ON `events` (`created_at`) WHERE `delivered_at` IS NULL;
--> statement-breakpoint
CREATE INDEX `external_context_patient` ON `external_context` (`patient_id`,`source`,`recorded_at` DESC);
--> statement-breakpoint
CREATE INDEX `llm_calls_clinic_time` ON `llm_calls` (`clinic_id`,`created_at` DESC);
--> statement-breakpoint
CREATE INDEX `oauth_clients_clinic` ON `oauth_clients` (`clinic_id`);
--> statement-breakpoint
CREATE INDEX `otp_codes_lookup` ON `otp_codes` (`subject_type`,`clinic_id`,`email`,`created_at` DESC);
--> statement-breakpoint
CREATE INDEX `password_tokens_email_idx` ON `password_tokens` (`email`,`created_at`);
--> statement-breakpoint
CREATE INDEX `reminders_due` ON `reminders` (`patient_id`,`due_at`) WHERE `read_at` IS NULL;
--> statement-breakpoint
CREATE INDEX `skin_photos_consultation` ON `skin_photos` (`consultation_id`);
--> statement-breakpoint
CREATE INDEX `voucher_redemptions_clinic` ON `voucher_redemptions` (`clinic_id`,`voucher_id`);
--> statement-breakpoint
CREATE INDEX `voucher_redemptions_patient` ON `voucher_redemptions` (`patient_id`);
--> statement-breakpoint
CREATE INDEX `voucher_redemptions_request` ON `voucher_redemptions` (`request_id`);
--> statement-breakpoint
CREATE INDEX `vouchers_program` ON `vouchers` (`program_id`);
--> statement-breakpoint
CREATE INDEX `webhook_deliveries_due` ON `webhook_deliveries` (`next_attempt_at`) WHERE `status` = 'pending';
--> statement-breakpoint
CREATE INDEX `webhook_deliveries_endpoint` ON `webhook_deliveries` (`endpoint_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `webhook_endpoints_clinic` ON `webhook_endpoints` (`clinic_id`);
--> statement-breakpoint
-- Audit log append-only.
CREATE TRIGGER `audit_logs_no_update` BEFORE UPDATE ON `audit_logs` BEGIN SELECT RAISE(ABORT, 'Audit log tidak dapat diubah.'); END;
--> statement-breakpoint
CREATE TRIGGER `audit_logs_no_delete` BEFORE DELETE ON `audit_logs` BEGIN SELECT RAISE(ABORT, 'Audit log tidak dapat dihapus.'); END;
--> statement-breakpoint
-- Resep yang sudah diterbitkan dan rencana yang sudah ditandatangani tidak dapat diubah (buat versi baru).
CREATE TRIGGER `prescriptions_immutable` BEFORE UPDATE ON `prescriptions`
WHEN OLD.`status` IN ('issued', 'superseded') AND (
  NEW.`items` IS NOT OLD.`items` OR NEW.`consultation_id` <> OLD.`consultation_id` OR NEW.`version` <> OLD.`version`
  OR NEW.`issued_at` IS NOT OLD.`issued_at` OR NEW.`issued_by` IS NOT OLD.`issued_by`
  OR (OLD.`status` = 'superseded' AND NEW.`status` <> 'superseded')
  OR (OLD.`status` = 'issued' AND NEW.`status` NOT IN ('issued', 'superseded')))
BEGIN SELECT RAISE(ABORT, 'Resep yang sudah diterbitkan tidak dapat diubah. Buat versi baru.'); END;
--> statement-breakpoint
CREATE TRIGGER `care_plans_immutable` BEFORE UPDATE ON `care_plans`
WHEN OLD.`status` IN ('signed', 'superseded') AND (
  NEW.`content` IS NOT OLD.`content` OR NEW.`summary` IS NOT OLD.`summary` OR NEW.`version` <> OLD.`version`
  OR NEW.`signed_at` IS NOT OLD.`signed_at` OR NEW.`signed_by` IS NOT OLD.`signed_by`
  OR NEW.`signature_hash` IS NOT OLD.`signature_hash`
  OR (OLD.`status` = 'superseded' AND NEW.`status` <> 'superseded')
  OR (OLD.`status` = 'signed' AND NEW.`status` NOT IN ('signed', 'superseded')))
BEGIN SELECT RAISE(ABORT, 'Rencana yang sudah ditandatangani tidak dapat diubah. Buat versi baru.'); END;
