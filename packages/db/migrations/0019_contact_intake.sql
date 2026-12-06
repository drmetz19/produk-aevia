-- Form Pasien Baru (admin klinik): intake terstruktur yang diisi staf dari HP.
-- Data kontak klinik (bukan rekam medis); RLS mengikuti kebijakan tenant_isolation tabel contacts (0015).
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS intake jsonb;
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES staff(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS contacts_recent ON contacts (clinic_id, created_at DESC);
