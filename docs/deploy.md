# Deploy: Neon + Cloudflare

**Keputusan 2026-12-06:** Supabase dan Vercel tidak dipakai lagi. Database di **Neon** (Postgres, Singapura), aplikasi di **Cloudflare** (Workers + Hyperdrive, R2, Cron Triggers). Status terbaru dan rencana per fase ada di [`plans/prd-ekosistem-neon.md`](../plans/prd-ekosistem-neon.md).

| Bagian | Tempat | Status |
| --- | --- | --- |
| Database | Neon project `aevia` (`aws-ap-southeast-1`) | Siap: 19 migrasi, RLS teruji |
| API (`apps/api`) | Cloudflare Worker `aevia-api` (`wrangler.jsonc`) | Siap dideploy; tinggal disambungkan ke Neon (Hyperdrive) |
| Foto klinis & aset merek | R2 bucket privat `aevia-photos` | Driver siap |
| Dispatcher webhook | Cron Triggers tiap menit | Siap |
| Web pasien (`apps/web`), console (`apps/console`), MCP (`apps/mcp`) | Cloudflare Workers (OpenNext) | Fase 4: belum dipindah (`vercel.json` lama masih ada di folder masing-masing) |

## 1. Database Neon

1. Project `aevia` sudah dibuat (Singapura, Postgres 17). Ambil dua connection string dari Neon (Dashboard → Connect), **jangan di-commit**:
   - **Langsung** (tanpa `-pooler`): untuk migrasi dan untuk Hyperdrive.
   - Pooled (`-pooler`): untuk server Node biasa bila dipakai.
2. **Role aplikasi `aevia_app`** dibuat migrasi 0001 (`NOLOGIN NOSUPERUSER NOBYPASSRLS`). Role pemilik Neon (`neondb_owner`) boleh `CREATE ROLE`, jadi tidak perlu langkah manual. `aevia_app` **harus bukan superuser dan tanpa BYPASSRLS**: itulah yang membuat isolasi antarklinik (RLS) berlaku.
3. Migrasi (idempoten, tercatat di `_migrations`; jangan jalankan dua migrasi bersamaan):
   ```bash
   DATABASE_URL='<koneksi langsung Neon>' pnpm db:migrate
   ```
4. Data demo hanya untuk staging: `DATABASE_URL=… pnpm db:seed`. **Jangan seed di produksi.** Admin platform pertama dimasukkan manual:
   ```sql
   INSERT INTO platform_admins (email, name) VALUES ('anda@perusahaan.id', 'Nama Anda');
   ```

## 2. API di Cloudflare Workers

Kode: `apps/api/src/worker.ts` (entry), `apps/api/wrangler.jsonc` (konfigurasi). Semua perintah dari folder `apps/api`.

1. **Hyperdrive ke Neon** (sekali; pakai koneksi langsung Neon):
   ```bash
   npx wrangler hyperdrive create aevia-neon --connection-string='<koneksi langsung Neon>'
   ```
   Salin `id` yang keluar ke `hyperdrive[0].id` di `wrangler.jsonc` (menggantikan `000…`).
2. **Bucket R2 privat:**
   ```bash
   npx wrangler r2 bucket create aevia-photos
   ```
3. **Secret** (tiap perintah meminta nilainya; tidak tersimpan di repo):
   ```bash
   npx wrangler secret put JWT_SECRET
   ```
   Ulangi untuk `ENCRYPTION_KEY`, `CRON_SECRET`, `MAILKETING_API_TOKEN` (atau `RESEND_API_KEY`), `OTP_FROM_EMAIL`, dan bila dipakai `ANTHROPIC_API_KEY`. Variabel biasa (`CONSOLE_URL`, `ANTHROPIC_MODEL`, `NODE_ENV=production`) boleh di `vars` pada `wrangler.jsonc`.
4. **Deploy:**
   ```bash
   pnpm --filter @aevia/api deploy:worker
   ```
5. Cek `GET /health`, `GET /v1/openapi.json`, lalu uji alur (lihat bagian 4).

### Cara kerja di Workers

- **Lapisan HTTP sendiri** (`apps/api/src/http/kernel.ts`), bukan Fastify. Fastify membuat kode saat runtime (`new Function`) yang dilarang di Workers. Lapisan ini meniru perilaku yang dipakai AEVIA (validasi zod, preHandler, CORS, parser body per modul, OpenAPI 3.1, `inject` untuk tes) dan berjalan sama di Node (`server.ts`) maupun Workers.
- **Koneksi database per request.** Workers melarang objek koneksi dipakai lintas request, jadi `worker.ts` membuka koneksi Hyperdrive tiap request dan menutupnya setelah respons. `withTenant` (transaksi + `SET LOCAL ROLE aevia_app`) tetap jalan.
- **Foto** disimpan di R2 dan tidak pernah publik: URL bertanda tangan menunjuk ke `/v1/files/:id` di API.
- **Swagger UI `/docs`** hanya di server Node; di Workers yang tersedia `/v1/openapi.json`.
- **Rate limit integrasi** ada di memori tiap isolate (pagar kasar), sama seperti sebelumnya di serverless.

### Uji lokal dengan runtime Workers

```bash
cd apps/api
npx wrangler dev
```

`wrangler dev` memakai `localConnectionString` Hyperdrive di `wrangler.jsonc` (Postgres lokal, database `aevia_dev`) dan R2 lokal. Isi `.dev.vars` (tidak di-commit) dengan `JWT_SECRET`, `CRON_SECRET`, `NODE_ENV=development`. Cron dapat dipicu manual: `curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled"`.

## 3. Environment

| Variabel | api (Worker) | web | console | mcp | Keterangan |
| --- | :-: | :-: | :-: | :-: | --- |
| `HYPERDRIVE` (binding) | ✔ | | | | Koneksi Neon lewat Hyperdrive (lihat 2.1) |
| `PHOTOS` (binding R2) | ✔ | | | | Bucket privat `aevia-photos` |
| `JWT_SECRET` | secret | | | | Min. 32 karakter acak (`openssl rand -base64 48`). Produksi menolak nilai bawaan |
| `ENCRYPTION_KEY` | secret | | | | 32 byte: `openssl rand -hex 32`. Mengenkripsi rahasia webhook/konektor. **Jangan hilang atau diganti** tanpa memutar semua rahasia. Bila sebelumnya sudah dipakai di sistem lama, pakai nilai yang sama |
| `CRON_SECRET` | secret | | | | Dipakai handler `scheduled` untuk memanggil `/v1/internal/dispatch` (503 bila kosong) |
| `ANTHROPIC_API_KEY` | secret | | | | Opsional. Tanpa ini mode LLM tidak dapat dinyalakan klinik; Sovia memakai skrip |
| `ANTHROPIC_MODEL` | var | | | | Opsional. Default `claude-sonnet-5-5` |
| `MAILKETING_API_TOKEN` | secret | | | | Pengirim email OTP (diutamakan). **Produksi wajib salah satu: Mailketing atau Resend** |
| `RESEND_API_KEY` | secret | | | | Alternatif bila tidak memakai Mailketing |
| `OTP_FROM_EMAIL` | var | | | | Mis. `Klinik Anda <masuk@domain.id>` |
| `CONSOLE_URL` | var | | | | URL console untuk link atur password staf |
| `API_URL` | | ✔ | ✔ | | URL API dari server Next.js |
| `API_PUBLIC_URL` | | | ✔ | | URL API yang dapat dijangkau browser (foto di konsol) |
| `PLATFORM_HOSTS` | | ✔ | | | Host platform yang bukan domain klinik |
| `AEVIA_API_URL` | | | | ✔ | URL API untuk server MCP |

Server Node (`pnpm --filter @aevia/api dev` atau `tsx src/server.ts`) tetap bisa dipakai dengan `DATABASE_URL` biasa; foto lalu disimpan di disk (`UPLOADS_DIR`).

## 4. Urutan go-live

1. Neon: migrasi, admin platform pertama, konfigurasi klinik DrMetz dan 3 cabang.
2. API Worker: Hyperdrive, R2, secret, deploy. Cek `/health`.
3. Web dan console (Fase 4) dengan `API_URL` ke Worker.
4. Uji alur: pasien masuk → assessment → permintaan konsultasi → staf menerima; Form Cepat tiap cabang.
5. Arahkan domain, lalu arsipkan project Supabase dan Vercel lama setelah stabil.

## 5. Pemeriksaan keamanan sebelum rilis

- [ ] `JWT_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET` acak dan berbeda; tersimpan hanya sebagai secret Cloudflare.
- [ ] Bucket R2 `aevia-photos` privat (tanpa domain publik / r2.dev).
- [ ] `aevia_app` bukan superuser dan tanpa BYPASSRLS (`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname='aevia_app'` → `f, f`).
- [ ] Email OTP terkirim dari domain terverifikasi; tidak ada kode OTP di log produksi.
- [ ] Data seed demo tidak ada di database produksi.

## 6. Menjalankan test terhadap Postgres sungguhan

```bash
AEVIA_TEST_PG_URL=postgres://owner:pw@localhost:5432/postgres pnpm test
```

Setiap test membuat database sementara (role pemilik butuh `CREATEDB`) dan menghapusnya setelahnya. Aktif hanya bila variabel itu diisi; default test memakai PGlite.


## Login staf (password)

Staf dan admin platform masuk dengan **email + password** di console (`/masuk`). Password tidak pernah dikirim atau diketik oleh admin:

1. Admin platform membuat klinik → admin klinik otomatis menerima email **"Atur password akun staf Anda"** (link berlaku 72 jam).
2. Admin klinik mengundang staf (Pengaturan → Staf) → staf menerima email yang sama.
3. Lupa password / link kedaluwarsa → console `/lupa-password` (link reset berlaku 60 menit, maks 3 permintaan per jam).
4. 5× salah password → akun terkunci 15 menit. Login kode email (`/masuk/kode`) tetap tersedia sebagai cadangan.

Hash password (scrypt) disimpan di tabel `staff_credentials`, terpisah dari `staff`, dan hanya bisa dibaca koneksi pemilik. Pasien tetap masuk dengan kode OTP.

Migrasi `0014_staff_passwords.sql` wajib dijalankan di database produksi sebelum fitur ini dipakai.
