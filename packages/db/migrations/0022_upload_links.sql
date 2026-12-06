-- Tautan/QR unggah hasil analisa dari HP tanpa login (hanya hash token yang disimpan; dibaca API sebagai pemilik). Idempoten.
CREATE TABLE IF NOT EXISTS quick_upload_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL REFERENCES quick_registrations(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES staff(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quick_upload_links_reg_idx ON quick_upload_links (registration_id);
--> statement-breakpoint
ALTER TABLE quick_upload_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON quick_upload_links FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON quick_upload_links FROM authenticated';
  END IF;
END $$;
