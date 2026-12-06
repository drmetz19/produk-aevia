# Deploy: Cloudflare Workers + D1 + R2 (pengganti Supabase + Vercel)

Semua di satu akun Cloudflare: 3 Worker dari satu repo, 1 database D1, 1 bucket R2. Tidak ada layanan database lain.

| Bagian | Di mana | Isi |
| --- | --- | --- |
| `aevia-api` | Worker (`apps/api`, `wrangler.jsonc`) | REST API Fastify + OpenAPI JSON + Cron Trigger dispatcher tiap menit |
| `aevia-web` | Worker via OpenNext (`apps/web`) | Web pasien per klinik (`/c/:slug`) |
| `aevia-console` | Worker via OpenNext (`apps/console`) | Konsol staf, admin klinik, admin platform |
| Database | Cloudflare D1 `aevia` (binding `DB`) | Skema SQLite + migrasi di `packages/db/migrations-d1` |
| Berkas | R2 bucket privat `aevia-files` | Foto klinis & aset merek; hanya lewat URL bertanda tangan API |

## Catatan teknis

- **Isolasi antarklinik** (dulu RLS Postgres): setiap kueri di `withTenant(clinicId, …)` diperiksa penjaga di `packages/db/src/tenant.ts`. Kueri ke tabel milik klinik yang tidak menyaring `clinic_id` klinik aktif ditolak (error, bukan data bocor). Test di `packages/db/src/tenant.test.ts`.
- **Tanpa transaksi interaktif** (D1 menolak `BEGIN`): penulisan yang harus atomik memakai `batch` atau satu `UPDATE … WHERE … RETURNING` bersyarat (mis. klaim kuota voucher, tanda tangan rencana).
- **Kekekalan** resep, rencana bertanda tangan, dan audit log dijaga trigger SQLite (`RAISE(ABORT)`) di migrasi.
- **Sinkron CRM** (dulu trigger plpgsql): `emitEvent` dan `onPatientCreated` di `packages/db/src/crm-sync.ts`.
- Fastify berjalan sebagai server `node:http` di dalam Worker (`httpServerHandler` dari `cloudflare:node`), lihat `apps/api/src/worker/index.ts`. Db dibuat per permintaan dari binding D1 dan diteruskan lewat AsyncLocalStorage.
- Workers melarang membuat kode dari string. Router Fastify (`find-my-way`) di-patch tanpa `new Function` (`patches/find-my-way@9.9.0.patch`, dipasang otomatis oleh pnpm).
- Dev & test di Node memakai Miniflare (D1 yang sama dengan produksi). Di bundel Worker, `miniflare` diganti stub (`alias` di `wrangler.jsonc`). Swagger UI (`/docs`) dimatikan di Worker; `/v1/openapi.json` tetap ada.

## 1. Buat resource (sekali)

> Status 6 Des 2026: D1 `aevia` (APAC, id sudah di `apps/api/wrangler.jsonc`) dan R2 `aevia-files` **sudah dibuat**, dan migrasi `0001_base.sql` sudah terpasang (tercatat di tabel `d1_migrations`). Lewati langkah ini; mulai dari admin platform pertama dan secret.

```bash
cd apps/api
npx wrangler login
npx wrangler d1 create aevia --location apac     # salin database_id ke wrangler.jsonc (GANTI_DENGAN_ID_D1)
npx wrangler r2 bucket create aevia-files
npx wrangler d1 migrations apply aevia --remote   # buat semua tabel
```

Jangan seed di produksi. Admin platform pertama:

```bash
npx wrangler d1 execute aevia --remote --command "INSERT INTO platform_admins (id, email, name, created_at) VALUES (lower(hex(randomblob(16))), 'anda@domain.id', 'Nama Anda', unixepoch()*1000)"
```

### Secret API (`apps/api`)

```bash
npx wrangler secret put JWT_SECRET          # openssl rand -base64 48
npx wrangler secret put ENCRYPTION_KEY      # openssl rand -hex 32 — jangan hilang
npx wrangler secret put CRON_SECRET         # openssl rand -hex 24
npx wrangler secret put MAILKETING_API_TOKEN
npx wrangler secret put OTP_FROM_EMAIL
npx wrangler secret put CONSOLE_URL         # URL console, untuk link atur password staf
npx wrangler secret put ANTHROPIC_API_KEY   # opsional
```

`NODE_ENV=production` dan `STORAGE_DRIVER=r2` sudah ada di `vars`.

## 2. Deploy

**Cara termudah (tanpa komputer):** GitHub Actions `Deploy Cloudflare` (`.github/workflows/deploy-cloudflare.yml`). Isi secret repo `CLOUDFLARE_API_TOKEN`, `MAILKETING_API_TOKEN`, `OTP_FROM_EMAIL`; workflow mengisi secret Worker, menjalankan migrasi, lalu deploy API, web, dan console ke `*.<subdomain>.workers.dev`. Berjalan otomatis tiap push ke `main` (dan sementara ke `claude/aevia-d1`), atau manual dari tab Actions.

Cara manual dari komputer:

```bash
pnpm install --frozen-lockfile
pnpm --filter @aevia/api deploy:cf
pnpm --filter @aevia/web build:cf && pnpm --filter @aevia/web deploy:cf
pnpm --filter @aevia/console build:cf && pnpm --filter @aevia/console deploy:cf
```

Migrasi baru di kemudian hari: tambah berkas `packages/db/migrations-d1/NNNN_nama.sql`, lalu `npx wrangler d1 migrations apply aevia --remote` sebelum deploy API.

Isi `vars` di `apps/web/wrangler.jsonc` dan `apps/console/wrangler.jsonc` (ganti `GANTI` dengan subdomain workers.dev akun, atau domain sendiri):

| Variabel | web | console | Keterangan |
| --- | :-: | :-: | --- |
| `API_URL` | ✔ | ✔ | URL Worker API |
| `API_PUBLIC_URL` | | ✔ | URL API yang dijangkau browser (foto di konsol) |
| `PATIENT_WEB_URL` | | ✔ | URL web pasien, untuk link undangan WhatsApp di Pasien baru |
| `PLATFORM_HOSTS` | ✔ | | Host platform yang bukan domain klinik |

## 3. Uji lokal (tanpa akun Cloudflare)

```bash
pnpm dev                                    # API Node + D1 lokal (Miniflare, .data/d1) berisi klinik demo
# atau persis seperti produksi:
cd apps/api
npx wrangler d1 migrations apply aevia --local
npx wrangler dev --var NODE_ENV:development # API di :8787, D1 & R2 lokal; kode OTP tercetak di log
```

Web/console: `pnpm build:cf` lalu `npx wrangler dev --var API_URL:http://localhost:8787 --var API_PUBLIC_URL:http://localhost:8787`.

## 4. Setelah jalan

Project Supabase `Aevia konsult` dan project Vercel `aevia-web`, `aevia-api`, `aevia-console` tetap dibiarkan (paket gratis). Hapus hanya bila dr. Metz memintanya.
