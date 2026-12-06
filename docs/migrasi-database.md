# Rencana pindah database: Neon + Cloudflare

**Keputusan 2026-12-06 (diubah dari D1 ke Neon):** semua database ekosistem DrMetz memakai **Neon (Postgres)**. Hosting di **Cloudflare** (Workers + Hyperdrive, R2, Cron Triggers). PRD lengkap dan status terbaru ada di [`plans/prd-ekosistem-neon.md`](../plans/prd-ekosistem-neon.md).

## Kenapa berubah dari D1

Keputusan awal "D1, tanpa Neon" diambil sebelum diketahui bahwa kliniksistem, beauty-code-tracker, workspacedrmetz, dan qilens **sudah** memakai Neon. Dengan fakta itu:

| | D1 | Neon |
| --- | --- | --- |
| Aplikasi lain | Harus ditulis ulang (±250 tabel) | Tidak berubah |
| AEVIA | Tulis ulang lapisan data (tanpa RLS, tanpa transaksi interaktif) | Pindah dari Supabase hampir tanpa ubah kode; RLS tetap |
| Kapasitas | 10 GB per database | Bisa diperbesar bertahap |

Fondasi D1 (`packages/d1`) sempat dibangun dan sudah dihapus dari kode; bila perlu dilihat lagi, ada di riwayat git (commit `9e2aedc`).

## Kondisi sekarang

- AEVIA: Supabase Postgres (Seoul), foto di Supabase Storage, API/web/console di Vercel.
- Aplikasi lain: Neon (Singapura) + Cloudflare Workers.

## Langkah

1. **Database AEVIA di Neon** (project `aevia`, region `aws-ap-southeast-1`). Migrasi 0001–0019 apa adanya. Role `aevia_app` (NOLOGIN, NOSUPERUSER, NOBYPASSRLS) dibuat migrasi 0001; role pemilik Neon (`neondb_owner`) boleh `CREATE ROLE`. Runtime memakai koneksi pooled (`-pooler`), migrasi memakai koneksi langsung. Lalu `DATABASE_URL` API di Vercel diarahkan ke Neon.
2. **API ke Workers (Hono) + Hyperdrive.** Driver `pg` lewat Hyperdrive; `withTenant` (transaksi + `SET LOCAL ROLE`) tetap jalan.
3. **R2 + Cron Triggers** menggantikan Supabase Storage dan Vercel Cron.
4. **Web & console ke Workers** (OpenNext).
5. **Konektor ekosistem** sesuai `docs/integrasi/`.
6. **Go-live:** pindah konfigurasi (belum ada pasien sungguhan), uji simulasi penuh, arahkan domain, arsipkan Supabase dan Vercel.
