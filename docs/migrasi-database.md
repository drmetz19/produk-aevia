# Persiapan pindah database: Neon vs Cloudflare D1

Status: **analisis + rencana, belum dieksekusi** (per 2026-12-06). Produksi sekarang: Supabase Postgres (Seoul, `ap-northeast-2`) + Supabase Storage (bucket `skin-photos`) + Vercel (`icn1`).

## Rekomendasi: Neon (Postgres) — bukan D1

| | **Neon** (Postgres serverless) | **Cloudflare D1** (SQLite) |
| --- | --- | --- |
| Kode yang berubah | Hampir nol: ganti `DATABASE_URL` | Tulis ulang lapisan data |
| 19 migrasi SQL | Jalan apa adanya (`pnpm db:migrate`) | Semua ditulis ulang ke SQLite |
| Isolasi antarklinik (RLS + role `aevia_app`) | Tetap utuh | **Tidak ada RLS/role di SQLite** → isolasi harus dipindah ke kode aplikasi (risiko kebocoran data pasien antarklinik) |
| Trigger PL/pgSQL (audit append-only, resep/rencana tak bisa diubah, CRM auto-fase) | Tetap utuh | Tidak ada PL/pgSQL; trigger SQLite terbatas → logika pindah ke kode |
| Tipe `uuid`, `jsonb`, `text[]`, `timestamptz`, `FOR UPDATE` (kuota voucher atomik) | Didukung | Tidak ada; perlu emulasi |
| Driver Drizzle | Sama (`node-postgres`) | Ganti ke `drizzle-orm/d1` + skema baru |
| Tes (280 tes, PGlite) | Tetap berlaku | Sebagian besar perlu ditulis ulang |
| Perkiraan kerja | 0,5–1 hari (termasuk pindah data & uji) | Beberapa minggu + audit keamanan ulang |

Alasan utama: keamanan data klinis AEVIA bertumpu pada **Postgres RLS + trigger**. D1 menghapus keduanya. Neon mempertahankan semuanya, dan tetap bisa dipakai dari Cloudflare lewat **Hyperdrive** bila nanti hosting dipindah ke Cloudflare.

### Jalur "semua Cloudflare" yang masuk akal (bertahap)

1. **Sekarang:** database → Neon (region `aws-ap-southeast-1`, Singapura — paling dekat ke pasien Indonesia). Hosting tetap Vercel; pindahkan region fungsi `icn1` → `sin1` di `apps/*/vercel.json` dan `.vc-config.json` bundel API.
2. **Nanti (opsional):** foto klinis Supabase Storage → **Cloudflare R2** (perlu driver `r2` baru di `apps/api/src/storage`, URL bertanda tangan S3-compatible).
3. **Nanti (opsional):** web & console → Cloudflare Workers (OpenNext). API Fastify → Workers perlu adaptasi (`nodejs_compat`), koneksi ke Neon lewat Hyperdrive. Ini proyek terpisah; tidak wajib untuk pindah database.

## Langkah pindah ke Neon (saat disetujui)

1. Buat project Neon, region **AWS Singapore (`aws-ap-southeast-1`)**, Postgres 17. Catat dua URL: **direct** (untuk migrasi/pg_dump) dan **pooled** (`-pooler`, untuk runtime API — aman karena AEVIA hanya memakai `SET LOCAL` di dalam transaksi).
2. Buat branch `staging` di Neon untuk uji coba (gratis, terpisah dari produksi).
3. Skema: `DATABASE_URL='<neon-direct>?sslmode=require' pnpm db:migrate`. Role pemilik Neon (`neondb_owner`) boleh `CREATE ROLE`, jadi `aevia_app` (NOSUPERUSER, NOBYPASSRLS) dibuat otomatis oleh migrasi 0001. Bila ditolak, jalankan manual:
   ```sql
   CREATE ROLE aevia_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
   GRANT aevia_app TO neondb_owner;
   ```
4. Uji isolasi di Neon sebelum memindah data (membuat database sementara per file tes lalu menghapusnya):
   ```bash
   AEVIA_TEST_PG_URL='<neon-direct-staging>?sslmode=require' pnpm test
   ```
5. Pindah data (jeda singkat penulisan; belum ada pasien sungguhan sehingga risikonya kecil):
   ```bash
   pg_dump '<supabase-direct>' --schema=public --data-only --disable-triggers -Fc -f aevia.dump
   pg_restore -d '<neon-direct>' --data-only --disable-triggers aevia.dump
   ```
   `--disable-triggers` mencegah trigger CRM/audit berjalan ulang saat impor (perlu role pemilik). Cek jumlah baris tabel utama sebelum/sesudah.
6. Ganti env Vercel `aevia-api`: `DATABASE_URL` → Neon pooled + `?sslmode=require`. Region → `sin1`. Redeploy, cek `/health` dan `/v1/clinics/drmetz/public`.
7. Storage foto tetap di Supabase dulu (`STORAGE_DRIVER=supabase`) sampai driver R2 siap; Supabase project jangan dihapus sebelum itu.
8. Setelah 1–2 minggu stabil: arsipkan project Supabase (setelah foto dipindah).

## Yang perlu diputuskan pemilik produk

- Setuju Neon (rekomendasi) atau tetap ingin D1 meski isolasi RLS hilang?
- Akun/organisasi Neon & Cloudflare mana yang dipakai (tagihan atas nama klinik atau AEVIA)?
- Waktu jeda pindah data (rekomendasi: sebelum pasien sungguhan pertama).
