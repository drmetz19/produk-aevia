# Rencana pindah ke Cloudflare (D1)

**Keputusan dr. Metz (2026-12-06):** pakai **Cloudflare D1**, sebisa mungkin semua di D1, tidak pakai Neon. Neon hanya boleh untuk bagian yang terpaksa. Rencana di bawah tidak memakai Neon sama sekali.

Kondisi sekarang: database Supabase Postgres (Seoul) dan foto di Supabase Storage. API (Fastify), web, dan console di-hosting di Vercel. Akun Cloudflare sudah punya Workers lain (`kliniksistem`, `beauty-code-tracker`, `workspacedrmetz`, dan lain-lain), jadi AEVIA akan menyatu di sana.

## Yang sudah terbangun dan harus dipindah

- **Skema:** 19 migrasi (±1.260 baris SQL), 39 tabel, 11 fungsi/trigger PL/pgSQL.
- **API:** ±5.700 baris (15 modul Fastify), 43 file yang memakai Drizzle.
- **Tes:** 280 tes otomatis. Ini jaring pengaman selama pindah: setiap modul dianggap selesai bila tesnya lulus di atas D1.

## Konsekuensi D1 dan cara menanganinya

| Hal di Postgres | Di D1 (SQLite) | Penanganan |
| --- | --- | --- |
| RLS + role `aevia_app` (isolasi antarklinik di database) | Tidak ada | Satu lapisan repositori wajib yang selalu menyaring `clinic_id`. Query mentah tanpa repositori dilarang, dijaga lint dan tes. Tes isolasi yang sudah ada tetap dipertahankan. |
| Transaksi interaktif (`withTenant`, `FOR UPDATE`) | D1 tidak punya `BEGIN`/`COMMIT`; yang ada `batch()` atomik | Penulisan + audit + event dikirim dalam satu `batch()`. Kuota voucher memakai `UPDATE … WHERE used_count < max_uses` lalu cek jumlah baris yang berubah. |
| Trigger PL/pgSQL (audit append-only, resep/rencana bertanda tangan tidak bisa diubah, CRM auto-fase) | Trigger SQLite ada tetapi lebih sederhana | Penjaga immutability tetap sebagai trigger SQLite (`RAISE(ABORT)`). Logika CRM auto-fase dipindah ke kode aplikasi. |
| `uuid`, `jsonb`, `text[]`, `timestamptz` | `TEXT`/`INTEGER` | uuid dibuat di aplikasi, JSON disimpan sebagai `TEXT`, waktu sebagai ISO/epoch ms. |
| Fastify di Vercel | D1 hanya bisa dipakai dari Worker | API dipindah ke **Cloudflare Workers (Hono)**. Skema Zod di `packages/core` tetap dipakai, begitu juga OpenAPI. |
| Supabase Storage (foto kulit) | — | **R2** (bucket privat, URL bertanda tangan). |
| Vercel Cron (webhook dispatcher) | — | **Cron Triggers** Workers. |

## Fase

1. ✅ **Fondasi D1 (selesai, `packages/d1`):** skema Drizzle `sqlite-core`, satu migrasi D1 awal (hasil gabungan 19 migrasi), lapisan repositori ber-`clinic_id`, dan trigger immutability. Tes jalan di D1 lokal (Miniflare).
2. **API ke Workers:** port modul per modul ke Hono di atas D1 (auth/OTP → klinik/cabang/Form Cepat → assessment → konsultasi + voucher → klinis/resep/rencana → progres → pengaturan → integrasi/CRM/webhook). Setiap modul selesai bila tesnya lulus.
3. **Storage & cron:** driver R2 dan Cron Triggers.
4. **Web & console:** dipindah ke Workers (OpenNext). Alternatifnya tetap di Vercel dan hanya `API_URL` yang diarahkan ke Worker.
5. **Pindah data & go-live:** belum ada pasien sungguhan, jadi yang dipindah cukup konfigurasi (klinik DrMetz, program, voucher, staf, cabang). Lalu uji simulasi penuh dan arahkan domain. Supabase diarsipkan setelah stabil.

Fitur baru (seperti Form Cepat) dibangun lagi di versi D1 pada Fase 2. Selama pindah, versi Postgres yang sekarang tetap jalan sampai versi D1 lulus uji, supaya tidak ada masa layanan mati.
