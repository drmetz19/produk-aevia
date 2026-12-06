-- Hasil analisa tahap 1: keterangan + anotasi per foto, catatan & rekomendasi per pendaftaran, template rekomendasi per klinik. Idempoten.
ALTER TABLE quick_registration_files ADD COLUMN IF NOT EXISTS caption text;
--> statement-breakpoint
ALTER TABLE quick_registration_files ADD COLUMN IF NOT EXISTS annotations jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
GRANT UPDATE ON quick_registration_files TO aevia_app;
--> statement-breakpoint
ALTER TABLE quick_registrations ADD COLUMN IF NOT EXISTS analysis_note text;
--> statement-breakpoint
ALTER TABLE quick_registrations ADD COLUMN IF NOT EXISTS recommendations jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS clinic_recommendation_templates (
  clinic_id uuid PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid REFERENCES staff(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE clinic_recommendation_templates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE clinic_recommendation_templates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON clinic_recommendation_templates;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON clinic_recommendation_templates
  USING (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid))
  WITH CHECK (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON clinic_recommendation_templates TO aevia_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON clinic_recommendation_templates FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON clinic_recommendation_templates FROM authenticated';
  END IF;
END $$;
