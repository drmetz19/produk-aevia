# Deploy: Cloudflare + Neon (pengganti Supabase + Vercel)

Arsitektur: 3 Worker Cloudflare dari satu repo + 1 database Postgres di Neon + 1 bucket R2.

| Bagian | Di mana | Isi |
| --- | --- | --- |
| `aevia-api` | Worker (`apps/api`, `wrangler.jsonc`) | REST API Fastify + OpenAPI JSON + Cron Trigger dispatcher tiap menit |
| `aevia-web` | Worker via OpenNext (`apps/web`) | Web pasien per klinik (`/c/:slug`) |
| `aevia-console` | Worker via OpenNext (`apps/console`) | Konsol staf, admin klinik, admin platform |
| Database | Neon Postgres, lewat Hyperdrive | Skema & migrasi sama persis (RLS per klinik tetap) |
| Berkas | R2 bucket privat `aevia-files` | Foto klinis & aset merek; hanya lewat URL bertanda tangan API |

Kenapa Postgres (bukan D1): isolasi antarklinik memakai Row-Level Security Postgres (`SET LOCAL ROLE aevia_app` + `app.clinic_id`). D1 tidak punya RLS.

## Catatan teknis Worker API

- Fastify berjalan sebagai server `node:http` di dalam Worker (`httpServerHandler` dari `cloudflare:node`), lihat `apps/api/src/worker/index.ts`.
- Workers melarang membuat kode dari string. Router Fastify (`find-my-way`) di-patch tanpa `new Function` (`patches/find-my-way@9.9.0.patch`, dipasang otomatis oleh pnpm). Perilaku sama; semua test lulus.
- Koneksi database dibuka per permintaan (Hyperdrive yang menampung koneksinya), diteruskan lewat AsyncLocalStorage.
- PGlite diganti stub di bundel Worker (`alias` di `wrangler.jsonc`). Swagger UI (`/docs`) dimatikan; `/v1/openapi.json` tetap ada.
- Migrasi TIDAK dijalankan oleh Worker. Jalankan `pnpm db:migrate` dari mesin Anda/CI.

## 1. Neon

1. Buat project, region **AWS Asia Pacific (Singapore)**. Catat connection string role pemilik (mis. `neondb_owner`), **direct** (bukan `-pooler`), dengan `?sslmode=require`.
2. Migrasi:
   ```bash
   DATABASE_URL='postgres://neondb_owner:…@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require' pnpm db:migrate
   ```
   Migrasi 0001 membuat role `aevia_app` (NOLOGIN, tanpa BYPASSRLS). Pemilik Neon boleh `CREATE ROLE`.
3. Jangan seed di produksi. Admin platform pertama:
   ```sql
   INSERT INTO platform_admins (email, name) VALUES ('anda@domain.id', 'Nama Anda');
   ```

## 2. Cloudflare

```bash
cd apps/api
npx wrangler login
npx wrangler r2 bucket create aevia-files
npx wrangler hyperdrive create aevia-db --connection-string='postgres://neondb_owner:…@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
```

Salin `id` Hyperdrive ke `apps/api/wrangler.jsonc` (`GANTI_DENGAN_ID_HYPERDRIVE`).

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

### Deploy

```bash
pnpm install --frozen-lockfile
pnpm --filter @aevia/api deploy:cf
pnpm --filter @aevia/web build:cf && pnpm --filter @aevia/web deploy:cf
pnpm --filter @aevia/console build:cf && pnpm --filter @aevia/console deploy:cf
```

Isi `vars` di `apps/web/wrangler.jsonc` dan `apps/console/wrangler.jsonc` (ganti `GANTI` dengan subdomain workers.dev akun, atau domain sendiri):

| Variabel | web | console | Keterangan |
| --- | :-: | :-: | --- |
| `API_URL` | ✔ | ✔ | URL Worker API |
| `API_PUBLIC_URL` | | ✔ | URL API yang dijangkau browser (foto di konsol) |
| `PATIENT_WEB_URL` | | ✔ | URL web pasien, untuk link undangan WhatsApp di Pasien baru |
| `PLATFORM_HOSTS` | ✔ | | Host platform yang bukan domain klinik |

## 3. Uji lokal (tanpa akun Cloudflare)

```bash
# Postgres lokal yang sudah dimigrasi
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://owner:pw@127.0.0.1:5432/aevia
printf 'NODE_ENV=development\nJWT_SECRET=dev-secret-dev-secret-dev-secret-1234\nCRON_SECRET=dev\n' > apps/api/.dev.vars
cd apps/api && npx wrangler dev --test-scheduled   # API di :8787, R2 lokal otomatis
```

Web/console: `pnpm build:cf` lalu `npx wrangler dev` dengan `.dev.vars` berisi `API_URL=http://127.0.0.1:8787`.

## 4. Setelah jalan

Project Supabase `Aevia konsult` dan project Vercel `aevia-web`, `aevia-api`, `aevia-console` baru dihapus setelah versi Cloudflare dipakai dan dr. Metz setuju.
