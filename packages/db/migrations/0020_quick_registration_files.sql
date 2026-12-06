-- Hasil analisa kulit (gambar/PDF) yang ditempel admin ke pendaftaran Form Cepat. Idempoten. Pola RLS sama dengan 0019.
CREATE TABLE IF NOT EXISTS quick_registration_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL REFERENCES quick_registrations(id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  bytes integer NOT NULL CHECK (bytes > 0),
  created_by uuid REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quick_registration_files_reg ON quick_registration_files (registration_id, created_at DESC);
--> statement-breakpoint
ALTER TABLE quick_registration_files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE quick_registration_files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON quick_registration_files;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON quick_registration_files
  USING (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid))
  WITH CHECK (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON quick_registration_files TO aevia_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON quick_registration_files FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON quick_registration_files FROM authenticated';
  END IF;
END $$;
