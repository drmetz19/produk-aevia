-- Cabang klinik + Form Cepat (pendaftaran singkat tanpa login). Idempoten. Pola RLS sama dengan 0018.
-- Cabang = lokasi layanan di bawah satu klinik (tenant); data pasien tetap satu klinik (tidak dipisah per cabang).
CREATE TABLE IF NOT EXISTS clinic_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9-]{2,48}$'),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'offline' CHECK (kind IN ('offline', 'online')),
  address text,
  whatsapp text,
  maps_url text,
  hours text,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, slug)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS quick_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES clinic_branches(id),
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  name text NOT NULL,
  phone text NOT NULL,
  email text,
  service text NOT NULL,
  complaint text,
  preferred_date date,
  preferred_time text CHECK (preferred_time IS NULL OR preferred_time IN ('pagi', 'siang', 'sore', 'malam')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'booked', 'done', 'cancelled')),
  staff_note text,
  source text NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'qr', 'staff', 'simulation')),
  utm jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quick_registrations_list ON quick_registrations (clinic_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quick_registrations_branch ON quick_registrations (branch_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quick_registrations_contact ON quick_registrations (contact_id);
--> statement-breakpoint
ALTER TABLE clinic_branches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE clinic_branches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE quick_registrations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE quick_registrations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON clinic_branches;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON clinic_branches
  USING (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid))
  WITH CHECK (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid));
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON quick_registrations;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON quick_registrations
  USING (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid))
  WITH CHECK (clinic_id = (SELECT nullif(current_setting('app.clinic_id', true), '')::uuid));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON clinic_branches TO aevia_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON quick_registrations TO aevia_app;
--> statement-breakpoint
-- Cabang awal DrMetz (bila klinik drmetz ada): Bhayangkara, Cibadak (offline) + DrMetz & Go (online).
-- Alamat sementara = nama cabang (keputusan dr. Metz 2026-12-06); nomor WhatsApp & alamat lengkap menyusul.
DO $$
DECLARE
  cid uuid;
BEGIN
  SELECT id INTO cid FROM clinics WHERE slug = 'drmetz';
  IF cid IS NULL THEN RETURN; END IF;
  PERFORM set_config('app.clinic_id', cid::text, true);
  INSERT INTO clinic_branches (clinic_id, slug, name, kind, address, sort) VALUES
    (cid, 'bhayangkara', 'DrMetz Bhayangkara', 'offline', 'Bhayangkara', 1),
    (cid, 'cibadak', 'DrMetz Cibadak', 'offline', 'Cibadak', 2),
    (cid, 'drmetz-and-go', 'DrMetz & Go (Online)', 'online', 'DrMetz & Go', 3)
  ON CONFLICT (clinic_id, slug) DO NOTHING;
  PERFORM set_config('app.clinic_id', '', true);
END $$;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON clinic_branches, quick_registrations FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON clinic_branches, quick_registrations FROM authenticated';
  END IF;
END $$;
