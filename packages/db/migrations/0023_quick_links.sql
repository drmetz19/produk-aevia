-- Tautan laporan per pendaftaran (mis. laporan MoreMe AI+ dari QR alat): daftar {label, url}. Idempoten.
ALTER TABLE quick_registrations ADD COLUMN IF NOT EXISTS links jsonb NOT NULL DEFAULT '[]'::jsonb;
