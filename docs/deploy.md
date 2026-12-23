# Deploy: Cloudflare Workers + D1 + R2

Semua di satu akun Cloudflare: 3 Worker dari satu repo, 1 database D1, 1 bucket R2. Tidak ada layanan database atau hosting lain (Supabase, Neon, dan Vercel sudah tidak dipakai).

| Bagian | Di mana | Isi |
| --- | --- | --- |
| `aevia-api` | Worker (`apps/api`, `wrangler.jsonc`) | REST API Fastify + OpenAPI JSON (`/v1/openapi.json`) + Cron Trigger dispatcher tiap menit |
| `aevia-web` | Worker via OpenNext (`apps/web`) | Web pasien per klinik (`/c/:slug`), domain klinik |
| `aevia-console` | Worker via OpenNext (`apps/console`) | Konsol staf klinik dan admin platform |
| Database | Cloudflare D1 `aevia` (binding `DB`) | Skema SQLite + migrasi di `packages/db/migrations-d1` |
| Berkas | R2 bucket privat `aevia-files` (binding `FILES`) | Foto klinis, hasil analisa, aset merek; hanya lewat URL bertanda tangan API |
| `apps/mcp` | Proses Node (`pnpm --filter @aevia/mcp start:http`) | Server MCP Streamable HTTP, opsional; belum berjalan di Workers |

## Catatan teknis

- **Isolasi antarklinik** (D1 tidak punya RLS): setiap kueri di `withTenant(clinicId, …)` diperiksa penjaga di `packages/db/src/tenant.ts`. Kueri ke tabel milik klinik yang tidak menyaring `clinic_id` klinik aktif ditolak (galat, bukan data bocor). Tabel baru milik klinik wajib didaftarkan di `TENANT_TABLES`. Test: `packages/db/src/tenant.test.ts`.
- **Tanpa transaksi interaktif** (D1 menolak `BEGIN`): penulisan yang harus atomik memakai `batch` atau satu `UPDATE … WHERE … RETURNING` bersyarat.
- **Kekekalan** resep, rencana bertanda tangan, dan audit log dijaga trigger SQLite (`RAISE(ABORT)`) di migrasi.
- **Sinkron CRM**: `emitEvent` dan `onPatientCreated` di `packages/db/src/crm-sync.ts`.
- Fastify berjalan sebagai server `node:http` di dalam Worker (`httpServerHandler` dari `cloudflare:node`), lihat `apps/api/src/worker/index.ts`. Db dibuat per permintaan dari binding D1.
- Workers melarang membuat kode dari string. Router Fastify (`find-my-way`) di-patch tanpa `new Function` (`patches/find-my-way@9.9.0.patch`, dipasang otomatis pnpm).
- Dev dan test di Node memakai Miniflare (D1 yang sama dengan produksi). Di bundel Worker, `miniflare` diganti stub (`alias` di `wrangler.jsonc`). Swagger UI (`/docs`) dimatikan di Worker.

## 1. Buat resource (sekali)

> Status 6 Des 2026: D1 `aevia` (APAC, id sudah di `apps/api/wrangler.jsonc`) dan R2 `aevia-files` sudah dibuat. Lewati bagian ini; mulai dari admin platform pertama dan secret.

```bash
cd apps/api
npx wrangler login
npx wrangler d1 create aevia --location apac     # salin database_id ke wrangler.jsonc
npx wrangler r2 bucket create aevia-files
npx wrangler d1 migrations apply aevia --remote  # buat semua tabel
```

### Admin platform pertama (langkah manual, sekali)

Tidak ada seed di produksi dan tidak ada layar untuk membuat admin platform pertama, jadi baris pertama di tabel `platform_admins` dimasukkan sendiri lewat `wrangler d1 execute`. Ganti nilai di dalam tanda `<...>`:

```bash
cd apps/api
npx wrangler d1 execute aevia --remote --command "INSERT INTO platform_admins (id, email, name, created_at) VALUES (lower(hex(randomblob(16))), '<email-admin>', '<nama-admin>', unixepoch()*1000)"
```

Kolom `created_at` berisi milidetik sejak epoch (`unixepoch()*1000`). Email harus unik. Console masuk dengan email + password, dan admin baru belum punya password: buka `/masuk`, klik "Lupa atau belum punya password?", isi email yang sama persis, lalu atur password dari link di email. Setelah itu buat klinik dari menu Admin → Klinik.

Cara cepat tanpa email: `node scripts/siapkan-akun-klinik.mjs --email <email-admin> --remote` dari `apps/api` membuat admin super beserta password acak dan empat klinik (drmetz, drmetz-jakarta, sukhmaraga, aging-gracefully) lengkap dengan admin klinik ber-password. Password hanya tampil di terminal dan tersimpan di `~/aevia-akun-produksi.txt` (izin 600). Uji dulu dengan `--local`. Periksa hasilnya:

```bash
npx wrangler d1 execute aevia --remote --command "SELECT id, email, name FROM platform_admins"
```

Jangan menjalankan `pnpm db:seed` di produksi (data demo hanya untuk dev dan staging).

### Secret API (`apps/api`)

```bash
npx wrangler secret put JWT_SECRET          # openssl rand -base64 48
npx wrangler secret put ENCRYPTION_KEY      # openssl rand -hex 32; jangan hilang atau diganti
npx wrangler secret put CRON_SECRET         # openssl rand -hex 24
npx wrangler secret put MAILKETING_API_TOKEN
npx wrangler secret put OTP_FROM_EMAIL      # mis. Klinik Anda <masuk@domain.id>
npx wrangler secret put CONSOLE_URL         # URL console, untuk tautan atur password staf
npx wrangler secret put ANTHROPIC_API_KEY   # opsional
```

`NODE_ENV=production` dan `STORAGE_DRIVER=r2` sudah ada di `vars` pada `wrangler.jsonc`. Produksi menolak start tanpa pengirim email OTP (Mailketing atau Resend), `JWT_SECRET` kurang dari 32 karakter, atau `ENCRYPTION_KEY` kosong.

## 2. Deploy

**Otomatis:** GitHub Actions `Deploy Cloudflare` (`.github/workflows/deploy-cloudflare.yml`) berjalan **tiap push ke `main`** (atau manual dari tab Actions). Urutannya: migrasi D1 remote, isi secret Worker, lalu deploy API, web, dan console. Artinya **menggabungkan PR yang berisi migrasi baru langsung menjalankan migrasi itu di D1 produksi**. Secret repo yang dibutuhkan: `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers" + izin D1 Edit), `MAILKETING_API_TOKEN`, `OTP_FROM_EMAIL`. `JWT_SECRET`, `ENCRYPTION_KEY`, dan `CRON_SECRET` dibuat acak sekali di Worker bila belum ada.

**Manual dari komputer:**

```bash
pnpm install --frozen-lockfile
pnpm --filter @aevia/api deploy:cf
pnpm --filter @aevia/web build:cf && pnpm --filter @aevia/web deploy:cf
pnpm --filter @aevia/console build:cf && pnpm --filter @aevia/console deploy:cf
```

Migrasi baru: tambah `packages/db/migrations-d1/NNNN_nama.sql`, uji lokal, lalu `npx wrangler d1 migrations apply aevia --remote` sebelum deploy API (workflow melakukannya otomatis).

### Matriks environment

| Variabel | api | web | console | Keterangan |
| --- | :-: | :-: | :-: | --- |
| `JWT_SECRET` | ✔ | | | Secret Worker. Min. 32 karakter acak |
| `ENCRYPTION_KEY` | ✔ | | | Secret Worker. 32 byte hex; mengenkripsi rahasia webhook/konektor |
| `CRON_SECRET` | ✔ | | | Secret Worker. `/v1/internal/dispatch` menjawab 503 bila kosong |
| `MAILKETING_API_TOKEN` | ✔ | | | Pengirim email OTP (diutamakan). Produksi wajib Mailketing atau Resend |
| `RESEND_API_KEY` | ✔ | | | Alternatif bila tidak memakai Mailketing |
| `OTP_FROM_EMAIL` | ✔ | | | Email pengirim, harus terdaftar/terverifikasi di penyedia email |
| `CONSOLE_URL` | ✔ | | | URL console untuk tautan atur password staf |
| `ANTHROPIC_API_KEY` | ✔ | | | Opsional. Tanpa ini mode LLM tidak bisa dinyalakan; Sovia memakai skrip |
| `ANTHROPIC_MODEL` | ✔ | | | Opsional. Default `claude-sonnet-5-5` |
| `SELF_SIGNUP` | ✔ | | | `vars` di `apps/api/wrangler.jsonc`: `"on"` (juga `"true"`/`"1"`, huruf besar/kecil bebas) membuka pendaftaran klinik mandiri (console `/daftar`). Tanpa var atau nilai lain: mati (`POST /v1/public/clinic-signup` 404, `/daftar` menampilkan "Pendaftaran belum dibuka") |
| `STAFF_JOIN_CODE` | ✔ | | | `vars` di `apps/api/wrangler.jsonc`: `"on"` (juga `"true"`/`"1"`) membuka gabung staf dengan kode undangan (console `/gabung`). Tanpa var atau nilai lain: mati (`POST /v1/public/staff-join` dan `/v1/staff/team/join-code` 404, bagian "Kode undangan" di Pengaturan → Staf disembunyikan, `/gabung` menampilkan "Belum dibuka") |
| `CLIENT_IP_SECRET` | ✔ | ✔ | ✔ | Disarankan. Rahasia SAMA di api, web, console (`wrangler secret put CLIENT_IP_SECRET` di tiap Worker; buat: `openssl rand -hex 32`). Lihat bagian "Pembatas laju Form Cepat" |
| `API_URL` | | ✔ | ✔ | `vars` di `wrangler.jsonc`: URL Worker API |
| `API_PUBLIC_URL` | | ✔ | ✔ | `vars` di `wrangler.jsonc`: URL API yang dijangkau browser (foto dan logo klinik di web dan console) |
| `PATIENT_WEB_URL` | | | ✔ | URL web pasien, untuk tautan undangan WhatsApp |
| `PLATFORM_HOSTS` | | ✔ | | Host platform yang bukan domain klinik |
| `DEFAULT_CLINIC_SLUG` | | ✔ | | `vars` di `apps/web/wrangler.jsonc`: klinik yang dibuka di alamat utama web (`/` dialihkan ke `/c/<slug>`). Sengaja **kosong** di repo: selama kosong, atau slug tidak ditemukan API, `/` menampilkan beranda AEVIA netral (status 200, tanpa data klinik). Pemilik mengisinya setelah klinik dibuat di console dan `/v1/clinics/<slug>/public` menjawab 200, lalu deploy ulang web. Isi lewat `wrangler.jsonc` dan commit (PR), **jangan lewat dasbor Cloudflare**: setiap deploy dari main menimpa var dasbor dengan nilai di `wrangler.jsonc` |

Rahasia jangan di-commit; `.env.example` hanya contoh untuk dev lokal. Web dan console tidak butuh `JWT_SECRET`: token sesi dipegang cookie httpOnly (`sid_<slug>` web, `ssid` konsol) dan diverifikasi API.

### Cron dispatcher

`triggers.crons` di `apps/api/wrangler.jsonc` memicu dispatcher tiap menit (retry webhook/konektor, pengingat). Tidak butuh penjadwal luar.

### Domain klinik

Tambahkan domain klinik sebagai custom domain Worker `aevia-web` di Cloudflare. Admin klinik mengisi domain di Pengaturan → Merek; admin platform memverifikasinya (Admin → Klinik). Setelah itu `proxy.ts` memetakan host ke `/c/:slug`.

## 3. Urutan deploy pertama

1. D1 + R2 dibuat, `migrations apply --remote`, admin platform pertama (bagian 1).
2. Secret API; deploy `aevia-api`. Cek `GET /health` dan `/v1/openapi.json`.
3. Deploy `aevia-web` dan `aevia-console` dengan `API_URL`.
4. Admin platform masuk di konsol (OTP via email), membuat klinik pertama.
5. Uji alur: pasien masuk, assessment, permintaan konsultasi, staf menerima.
6. (Opsional) `apps/mcp`.

## 4. Pemeriksaan keamanan sebelum rilis

- [ ] `JWT_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET` acak dan berbeda; tersimpan hanya sebagai secret Worker.
- [ ] Bucket R2 `aevia-files` privat (tanpa domain publik/r2.dev); berkas hanya lewat URL bertanda tangan API.
- [ ] Penjaga tenant aktif: `pnpm --filter @aevia/db test` lulus, tabel milik klinik terdaftar di `TENANT_TABLES`.
- [ ] Email OTP terkirim dari domain terverifikasi; tidak ada kode OTP di log produksi.
- [ ] Data seed demo tidak ada di D1 produksi.

## 5. Uji lokal (tanpa akun Cloudflare)

```bash
pnpm dev                                    # API Node + D1 lokal (Miniflare, .data/d1) berisi klinik demo
pnpm test                                   # seluruh suite; D1 diuji di Miniflare
# atau persis seperti produksi:
cd apps/api
npx wrangler d1 migrations apply aevia --local
npx wrangler dev --var NODE_ENV:development # API di :8787, D1 dan R2 lokal; kode OTP tercetak di log
```

Web/console: `pnpm build:cf` lalu `npx wrangler dev --var API_URL:http://localhost:8787 --var API_PUBLIC_URL:http://localhost:8787`.

## Sebelum dan sesudah merge hotfix tautan kontak (PR #14)

1. **Sebelum merge**: dari `apps/api` jalankan `npx wrangler d1 migrations list aevia --remote` (hanya membaca) dan pastikan `0001_base.sql` dan `0002_branches_quick_form.sql` tercatat terpasang. Merge ke main menjalankan migrasi `0003` (indeks, `IF NOT EXISTS`) di D1 produksi lewat workflow deploy.
2. **Segera setelah merge**: isi `CLIENT_IP_SECRET` dengan nilai yang sama di tiga Worker (lihat bagian di bawah). Tanpa itu pembatas IP dilonggarkan, dan semua pengunjung web berbagi satu jatah per alamat keluar Worker (hanya pagar per nomor yang efektif).

## Audit tautan kontak sebelum membagikan hasil apa pun (wajib, hanya baca)

Hotfix tautan kontak (PR #14) baru tayang setelah PR #6 berjalan sejak 18 Des 2026 15.24 WIB. Selama itu form publik bisa menaruh email penyerang pada kontak orang lain, lalu mengadopsinya saat login. **Sebelum dokter membagikan hasil apa pun di produksi** (PR gerbang bagikan), pemilik harus memeriksa kontak yang tertaut akun sejak waktu itu. Query ini hanya membaca (dari `apps/api`):

```
npx wrangler d1 execute aevia --remote --command "SELECT c.id AS kontak, c.name, c.phone AS hp_kontak, c.email AS email_kontak, p.name AS akun, p.email AS email_akun, datetime(c.updated_at/1000,'unixepoch') AS diubah_utc, (SELECT count(*) FROM quick_registrations q WHERE q.clinic_id=c.clinic_id AND q.contact_id=c.id) AS kunjungan, (SELECT count(*) FROM quick_registrations q WHERE q.clinic_id=c.clinic_id AND q.contact_id=c.id AND q.phone<>c.phone) AS kunjungan_beda_hp FROM contacts c JOIN patients p ON p.id=c.patient_id AND p.clinic_id=c.clinic_id WHERE c.patient_id IS NOT NULL AND c.updated_at >= 1797582240000 ORDER BY c.updated_at DESC"
```

Tandai baris yang `kunjungan` > 0 atau `kunjungan_beda_hp` > 0 dan pastikan akun (`email_akun`) memang orang yang punya kunjungan itu (cocokkan dengan klinik). Yang meragukan: lepas tautannya (lewat layar "Tautkan ke akun" di Ruang konsul bila sudah ada, atau minta bantuan pengembang) sebelum membagikan hasil.

Catatan perilaku: setelah hasil dibagikan, suntingan catatan/rekomendasi berikutnya langsung terlihat pasien (keputusan pemilik); hanya berkas baru yang tertutup sampai dibagikan lagi.

## Pembatas laju Form Cepat (CLIENT_IP_SECRET)

Form Cepat dan tautan unggah QR bersifat publik, jadi dibatasi per pengunjung. Web dan console memanggil API dari Worker ke Worker, sehingga bagi API semua pengunjung tiba dari alamat keluar yang sama. Agar tiap pengunjung punya jatah sendiri, web dan console meneruskan IP pengunjung lewat header `x-aevia-client-ip` bersama `x-aevia-client-ip-secret`, dan API hanya memercayainya bila rahasia itu sama dengan env `CLIENT_IP_SECRET`.

- Isi `CLIENT_IP_SECRET` dengan nilai yang SAMA di tiga Worker: `aevia-api`, `aevia-web`, `aevia-console` (secret, bukan var).
  Workflow deploy mengisinya otomatis: bila salah satu Worker belum punya, satu nilai acak baru ditulis ke ketiganya.
- Kosong atau tidak cocok: header IP diabaikan (tidak bisa dipalsukan). Pembatas IP lalu dilonggarkan (60 kiriman per alamat, isi ulang 1 per detik) supaya pengunjung sah tidak saling mengunci, dan pagar per nomor WhatsApp (5 kiriman, isi ulang 1 per 5 menit) tetap berlaku.
- Terisi dan cocok: tiap pengunjung dibatasi sendiri (10 kiriman, isi ulang 1 per menit).

## Login staf (password)

Staf dan admin platform masuk dengan **email + password** di console (`/masuk`). Password tidak pernah dikirim atau diketik oleh admin:

1. Admin platform membuat klinik, lalu admin klinik otomatis menerima email **"Atur password akun staf Anda"** (tautan berlaku 72 jam).
2. Admin klinik mengundang staf (Pengaturan → Staf); staf menerima email yang sama.
3. Lupa password atau tautan kedaluwarsa: console `/lupa-password` (tautan reset berlaku 60 menit, maks 3 permintaan per jam).
4. 5 kali salah password: akun terkunci 15 menit. Login kode email (`/masuk/kode`) tetap tersedia sebagai cadangan.

Hash password (scrypt) disimpan di tabel `staff_credentials`, terpisah dari `staff`. Pasien masuk dengan kode OTP.

## Akun mandiri: daftar klinik dan gabung dengan kode

Dua jalan membuat akun staf tanpa admin platform (keduanya ditautkan dari `/masuk`):

1. **Daftar klinik** (`/daftar` → `POST /v1/public/clinic-signup`, hanya bila `SELF_SIGNUP` = `"on"`): nama klinik, alamat (slug), nama, email. Klinik langsung aktif (mode co-brand) dengan pendaftar sebagai admin klinik, parameter kulit bawaan, dan audit `clinic.create` (`actor_type` system, `via: self_signup`). Akun belum punya password sampai link atur password (72 jam) di email dipakai, jadi link itu sekaligus verifikasi email. Sampai email dibuktikan, klinik ditandai `clinic_settings` key `signup_pending` (`{email, created_at}`) dan diperlakukan sebagai tidak ada di semua jalur publik (`/v1/clinics/<slug>/public`, cabang, program, Form Cepat, aset logo, OTP pasien, resolusi domain): web `/c/<slug>` menjawab 404. Penanda dihapus saat admin pendaftar membuat password lewat link atau masuk dengan kode OTP email. Bila 72 jam lewat tanpa itu, pendaftaran, undangan staf, atau kode undangan berikutnya dengan slug/email yang sama membebaskannya: klinik tertunda tidak dihapus (audit_logs append-only), tetapi slug-nya diganti `~r-<id>`, email stafnya diganti `released+<id>@released.invalid` dan dinonaktifkan, link password lamanya dihapus, dan audit `clinic.signup_released` ditulis di klinik itu (klinik pengganti mencatat `released_pending` di audit `clinic.create`). Klinik tertunda yang masih baru tetap menjawab 409. Slug cadangan (admin, api, console, www, aevia, aevia-*, masuk, daftar, gabung, demo, dll.) ditolak.
2. **Gabung dengan kode** (`/gabung` → `POST /v1/public/staff-join`, hanya bila `STAFF_JOIN_CODE` nyala): admin klinik membuat kode di Pengaturan → Staf (peran, masa berlaku 1–30 hari, batas 1–100 pemakaian). Kode berperan Admin klinik (akses penuh, termasuk data pasien) wajib sekali pakai dan berlaku maksimal 3 hari (skema core dan layanan; kode tersimpan yang melanggar aturan ini dianggap tidak berlaku). Pembuat kode (`created_by`, id staf) disimpan di value; kode hanya berlaku selama pembuatnya masih admin klinik aktif (dicek sebelum klaim dan di dalam UPDATE klaim atomik), jadi menonaktifkan admin langsung menggugurkan kodenya. Kode 10 karakter tampil sekali; yang disimpan hanya HMAC-nya (`clinic_settings` key `staff_join_code`). Satu kode per klinik: buat baru = kode lama gugur; bisa dicabut. Kode salah, kedaluwarsa, habis, atau dicabut dijawab sama (400 `join_code_invalid`).

Pembatas laju (memori isolate Worker, pagar kasar): daftar maks. 3 klinik dan 10 percobaan per IP per jam (percobaan yang gagal tetap dihitung, untuk membatasi penelusuran email); gabung 10 percobaan per IP dan 20 per kode per jam. IP yang dipakai: IP pengunjung yang diteruskan console bila `CLIENT_IP_SECRET` cocok, atau `cf-connecting-ip` bila API dipanggil langsung dari internet (batas ketat yang sama; header `x-aevia-client-ip` tanpa secret yang cocok diabaikan). Hanya panggilan Worker-ke-Worker tanpa secret (`cf-connecting-ip` berawalan `2a06:98c0:3600:`, alamat keluar Cloudflare Workers, atau tanpa `cf-connecting-ip` sama sekali) yang memakai batas longgar bersama: 20 klinik / 60 percobaan per jam (gabung 60 per jam), karena semua pengunjung console tiba dari alamat itu. Jadi isi `CLIENT_IP_SECRET` di api dan console agar pengunjung console tidak berbagi jatah. Isian tersembunyi `website` (honeypot) yang terisi ditolak dengan galat umum.

Menutup pendaftaran: ubah `SELF_SIGNUP` menjadi `"off"` di `apps/api/wrangler.jsonc` lalu rilis API. Menutup gabung dengan kode (terpisah): ubah `STAFF_JOIN_CODE` menjadi `"off"`; kode yang sudah dibuat tetap tersimpan tetapi tidak bisa dipakai selama penanda mati. Klinik yang mendaftar sendiri bisa dicari di audit: `action = 'clinic.create'` dengan `after` berisi `"via":"self_signup"`.
