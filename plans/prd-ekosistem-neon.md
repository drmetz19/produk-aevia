# PRD — Ekosistem DrMetz di Neon + Cloudflare

> **Dokumen hidup.** Diperbarui setiap ada keputusan atau kemajuan. Bagian "Status" dan "Riwayat perubahan" selalu mencerminkan keadaan terakhir.

## Status (terakhir diperbarui 2026-12-14)

> **Perubahan arah 2026-12-14:** AEVIA Consult sekarang memakai **Cloudflare D1**, bukan Neon (lihat keputusan 21–22 di `plans/keputusan.md`). Baris Fase 1–4 di bawah adalah catatan era Neon; aplikasi lain di ekosistem (kliniksistem, beauty-code-tracker, dst.) tetap di Neon.

| Bagian | Status |
| --- | --- |
| Keputusan database: **Neon untuk semua** | ✅ Disetujui 2026-12-06 |
| Keputusan hosting: **tanpa Vercel & Supabase** | ✅ Ditegaskan Dokter 2026-12-06 |
| Fase 1 — Database AEVIA di Neon | 🟡 Struktur siap (project `aevia`, 22 migrasi, RLS teruji). Sisa: sambungkan API ke Neon lewat Hyperdrive (dibantu Dokter), isi konfigurasi DrMetz (baru, tanpa salin dari Supabase) |
| Fase 2 — API AEVIA ke Cloudflare Workers | ✅ Live di https://api.aevia.biz.id (cadangan: aevia-api.projectcuan15.workers.dev). Diuji langsung: health 200, OpenAPI 100 path, 404, query ke Neon via Hyperdrive (~0,26 dtk). Secret Mailketing terpasang sebagai Secret oleh Dokter. Sisa: uji login OTP setelah data DrMetz diisi |
| Fase 3 — Foto ke R2, tugas terjadwal ke Cron Triggers | ✅ Cron tiap menit jalan di produksi; unggah ke R2 teruji di produksi (hasil analisa kulit Form Cepat) |
| Fase 4 — Web pasien & console ke Workers | 🟡 Kode siap (OpenNext, Next 16.5). Diuji di runtime Worker lokal: alur QR console + pendaftaran pasien lulus. Menunggu izin deploy ke `console.aevia.biz.id` & `aevia.biz.id` |
| Pindah ke D1 + fitur cabang di D1 | ✅ Tayang 2026-12-18 (migrasi D1 0002, API + web + console). Sisa: domain `aevia.biz.id`/`console.aevia.biz.id` dan uji login oleh Dokter |
| Fase 5 — Konektor ekosistem (KlinikSistem, BeautyCode) | ⬜ Belum mulai (kontrak API sudah ada di `docs/integrasi/`) |
| Fase 6 — Go-live, arsipkan Supabase & Vercel lama | ⬜ Belum mulai |

## Riwayat perubahan

| Tanggal | Perubahan |
| --- | --- |
| 2026-12-18 | **Produksi D1 tayang.** PR #6 digabung; deploy pertama terlewati karena secret GitHub belum ada, lalu Dokter mengisi `CLOUDFLARE_API_TOKEN` (izin Workers + D1), `MAILKETING_API_TOKEN`, `OTP_FROM_EMAIL` dan deploy ulang berhasil (migrasi 0002, API, web, console). Klinik produksi `drmetz-bhayangkara` diberi 3 cabang. Domain `aevia.biz.id`, `console.aevia.biz.id`, `api.aevia.biz.id` dipasang sebagai custom domain di `wrangler.jsonc` (PR lanjutan). |
| 2026-12-14 | **Fitur cabang dipindahkan ke D1** (Dokter: "pindahkan semuanya"). `main` sudah berpindah ke Cloudflare D1 dengan deploy otomatis GitHub Actions, sehingga PR #6 bentrok. Cabang kerja digabung dengan `main`; modul cabang (Form Cepat, Pendaftaran, Ruang konsul, tautan/QR, foto, unggah HP, template rekomendasi) ditulis ulang untuk D1: 5 tabel baru di migrasi `0002_branches_quick_form.sql`, 4 tabel masuk penjaga `clinic_id`, transaksi diganti batch. Lapisan HTTP buatan sendiri dan migrasi Neon 0019–0023 dihapus (ikut `main`). Menu console: Ruang konsul, Pendaftaran cabang, Pasien baru, Antrean. Uji: 189 tes API, typecheck semua paket, alur browser di D1 lokal lulus. Belum tayang; data uji Neon tidak dipindahkan. |
| 2026-12-06 | **Ruang Konsul disusun ulang mengikuti desain Stitch dari Dokter** ("Doctor Consultation"): kepala pasien, ringkasan kunjungan, kartu tautan laporan (QR + banyak tautan yang bisa diklik, tambah/hapus), anamnesis, detail foto terpilih; kanan: pembanding before/after (slider geser, berdampingan, satu foto) antar kunjungan pasien yang sama, seri foto, assessment + plan. Tautan dari QR alat (MoreMe AI+) kini tersimpan otomatis. Batas foto naik 10 → 30. Migrasi 0023 (`quick_registrations.links`) + endpoint `POST /v1/staff/quick-registrations/:id/links`. Migrasi 0023 dijalankan di Neon dan API di-deploy (versi ed1abc04) atas izin Dokter. Kartu tautan mendapat tombol "Unggah gambar QR → jadi tautan". |
| 2026-12-06 | **Baca QR dari alat skin analyzer** (koreksi Dokter: QR-nya berasal dari alat, bukan dibuat AEVIA). Admin mengunggah gambar/screenshot QR di kolom foto yang sama; console membaca tautannya di browser (jsQR), lalu server console membuka halaman itu dan menarik foto hasil (maks 10) ke pendaftaran. Tautan dibatasi ke alamat web publik. Tanpa perubahan API/DB. Diuji lokal dengan halaman tiruan; belum diuji dengan QR alat asli. |
| 2026-12-06 | **Ruang Konsul untuk dokter** (permintaan Dokter: dashboard dokter yang elegan untuk melihat hasil foto). Halaman baru console `/konsul`: antrean pasien hari ini urut kedatangan, panggung foto gelap dengan seri foto dan tanda, panel keluhan + catatan dokter + rekomendasi, tombol "Tandai konsultasi selesai". Memakai API yang sudah ada (tanpa migrasi, tanpa deploy API). Diuji lokal di desktop, tablet, HP. |
| 2026-12-06 | **Fase 4 dimulai: console & web pasien ke Cloudflare Workers** (Dokter: lepas dari Vercel). Next.js dinaikkan 16.3.8 → 16.5.0 (syarat adapter OpenNext Cloudflare ≥ 16.4.5), `@opennextjs/cloudflare` 1.20.20 + `wrangler.jsonc` per aplikasi: Worker `aevia-console` → `console.aevia.biz.id`, `aevia-web` → `aevia.biz.id` + `www`. Ukuran bundel ±1,2 MB gzip per Worker. IP klien dibaca dari `cf-connecting-ip`. Uji di `wrangler dev`: Form Cepat foto + QR + unggah dari HP, dan pendaftaran pasien publik lulus. Tes 14/14. |
| 2026-12-06 | **Form Cepat: foto langsung atau QR unggah dari HP** (permintaan Dokter). Admin memilih salah satu saat mendaftarkan pasien: (1) unggah hingga 10 foto wajah langsung di form (dikompres otomatis), atau (2) QR yang dibuat otomatis, discan dari HP/tablet skin analyzer, lalu foto masuk ke pendaftaran itu tanpa login. QR juga bisa dibuat dari kartu pendaftar yang sudah ada. Tautan berlaku 2 jam, hanya hash token yang disimpan, unggah publik dibatasi per IP, nama pasien disingkat di halaman HP. Migrasi `0022_upload_links` (tabel `quick_upload_links`). Tes 14/14 tugas lulus; diuji lokal ujung ke ujung. Atas izin Dokter: migrasi 0022 dijalankan di Neon (RLS aktif, hanya pemilik DB) dan Worker di-deploy (versi 749906c8). Uji produksi: health 200, token palsu 404, buat QR tanpa sesi 401. |
| 2026-12-06 | Hasil analisa tahap 1 (zoom, anotasi, keterangan, catatan, template rekomendasi, seri 10 foto, kompres otomatis). Migrasi 0021 diterapkan ke Neon; Worker tahap 1 live di api.aevia.biz.id. |
| 2026-12-06 | Keputusan awal: Cloudflare D1, tanpa Neon. Fondasi D1 dibangun (commit 9e2aedc). |
| 2026-12-06 | **Keputusan diubah: semua database di Neon.** Alasan: kliniksistem, beauty-code-tracker, workspacedrmetz, dan qilens ternyata sudah di Neon; AEVIA sendiri Postgres. Fondasi D1 dihapus dari kode (tetap ada di riwayat git, commit 9e2aedc). PRD ini dibuat. |
| 2026-12-06 | Fase 1: project Neon `aevia` dibuat (Singapura, Postgres 17, id `rapid-art-54171013`). 19 migrasi dijalankan lewat konektor Neon (jaringan sesi ini tidak bisa konek langsung). Hasil: 39 tabel (sama dengan Supabase), RLS di 38 tabel, role `aevia_app` bukan superuser & tanpa BYPASSRLS, uji isolasi antarklinik lulus. |
| 2026-12-06 | **Dokter: tidak pakai Vercel & Supabase lagi**; langkah menyambung API ke Neon dibantu Dokter nanti. Konfigurasi DrMetz diisi baru (tidak disalin dari Supabase). Entry Vercel API dan driver Supabase Storage dihapus dari kode. |
| 2026-12-06 | Fase 2–3 (kode): Fastify ternyata tidak bisa jalan di Workers (membuat kode saat runtime, dilarang di Workers). Diganti lapisan HTTP sendiri (`apps/api/src/http/kernel.ts`) yang meniru perilaku Fastify, sehingga 100 route dan seluruh tes tidak ditulis ulang. Entry Worker (`worker.ts`): koneksi Neon via Hyperdrive per request, foto di R2, Cron Triggers tiap menit. Hasil: 179 tes API lulus (PGlite & Postgres sungguhan), 11 tes MCP lulus; di `wrangler dev`: health, OpenAPI (100 path), Form Cepat cabang Cibadak, login staf, isolasi antarklinik, unggah ke R2, cron, 20 request paralel semuanya lulus. |
| 2026-12-06 | **Fase 2 deploy pertama.** Hyperdrive `aevia-neon` (id `3489e0fa…`) dibuat Dokter ke Neon `rapid-art-54171013`. Worker `aevia-api` ter-deploy dengan R2 `aevia-files`, Cron `* * * * *`, `NODE_ENV=production`, dan secret acak JWT_SECRET/ENCRYPTION_KEY/CRON_SECRET. Email OTP lewat Mailketing (pengirim terverifikasi: domain aginggracefully.site); token & alamat pengirim diisi Dokter langsung sebagai Secret di Cloudflare agar tidak lewat sesi. |
| 2026-12-06 | **API live di Cloudflare.** Dokter mengisi `MAILKETING_API_TOKEN` + `OTP_FROM_EMAIL` sebagai Secret (token Mailketing sempat terlihat sebagai Text → diganti token baru). Uji produksi: health, OpenAPI, query Neon, Cron lulus. Database Neon belum berisi klinik; berikutnya isi konfigurasi DrMetz baru. |
| 2026-12-06 | **Data uji DrMetz di Neon** (atas permintaan Dokter): klinik `drmetz`, 3 cabang (Bhayangkara, Cibadak, DrMetz & Go), 3 program, 2 akun uji password `coba.bhayangkara@drmetz.test` dan `coba.cibadak@drmetz.test` (peran clinic_admin; akun staf berlaku untuk seluruh klinik, bukan per cabang). Login password lulus di API Cloudflare. Preview Vercel branch ini (web & console) sementara diarahkan ke API Cloudflare lewat env khusus branch; production Vercel tidak diubah. Akun uji dihapus sebelum go-live. |
| 2026-12-06 | **Domain aevia.biz.id** ditambahkan Dokter ke Cloudflare (status pending: nameserver di registrar masih rayxopanel, harus diganti ke `ara`/`corey.ns.cloudflare.com`). `api.aevia.biz.id` sudah dipasang sebagai custom domain Worker `aevia-api` (aktif otomatis begitu zona aktif). Rencana: `console.aevia.biz.id` (console), `aevia.biz.id` (web pasien) di Fase 4. |
| 2026-12-06 | **Tampilan baru sesuai Brand Guideline + Form Cepat admin** (permintaan Dokter: desain cyan terlalu datar). Ada 3 perubahan:<br>• Warna navy/copper/ivory, DM Serif Display + Manrope, monogram AV, dan baris "Program by AEVIA" di console dan web pasien.<br>• Console Pendaftaran cabang punya form singkat admin (cabang, nama, WhatsApp, keluhan), tautan langsung per cabang (salin/buka/bagikan WA), dan unggah hasil analisa kulit (JPG/PNG/WebP/PDF ≤ 10 MB) ke pendaftaran.<br>• Migrasi `0020_quick_registration_files` dijalankan di Neon; Worker di-deploy ulang.<br>Uji produksi: daftar lewat admin, unggah ke R2, dan buka berkas lulus. Semua tes lulus (14 tugas typecheck+tes). |
| 2026-12-06 | **Domain aevia.biz.id aktif** (nameserver sudah ke Cloudflare). `https://api.aevia.biz.id/health` → 200; API kini bisa diakses lewat domain sendiri (workers.dev tetap cadangan). Sisa Fase 4: `console.aevia.biz.id` dan `aevia.biz.id` untuk web. |

## Problem Statement

DrMetz punya beberapa aplikasi yang tumbuh terpisah: AEVIA Consult (konsultasi healthy aging), KlinikSistem (operasional klinik: pasien, janji temu, rekam medis, kasir, stok), BeautyCode Tracker (konsultasi online, CRM, challenge, program belajar), Workspace DrMetz (dokumen, PO, rapat), dan QiLens (kursus). Datanya tersebar: AEVIA di Supabase, sisanya di Neon. Akibatnya:

- Pasien yang sama tercatat berkali-kali di sistem berbeda dan tidak saling kenal.
- Hasil konsultasi AEVIA tidak otomatis jadi reservasi di cabang.
- Biaya dan perawatan infrastruktur terpecah di tiga penyedia (Supabase, Vercel, Neon + Cloudflare).

## Solution

1. **Satu penyedia database: Neon (Postgres).** Semua aplikasi memakai Neon, di region yang sama (Singapura, `aws-ap-southeast-1`). AEVIA dipindah dari Supabase ke Neon tanpa menulis ulang, karena sama-sama Postgres; pengaman antarklinik (RLS) tetap berlaku.
2. **Satu penyedia hosting: Cloudflare.** Aplikasi di Workers (terhubung ke Neon lewat Hyperdrive), foto di R2, tugas terjadwal di Cron Triggers.
3. **Satu identitas pasien lintas aplikasi.** Pasien dikenali lewat nomor HP yang dinormalkan ke format `62…` (dan email bila ada). Data tidak dipindah; aplikasi saling bertukar lewat API dan webhook bertanda tangan.
4. **Bisa diperbesar bertahap.** Mulai di paket Neon yang cukup untuk sekarang; kapasitas komputasi dan penyimpanan dinaikkan saat pasien bertambah, tanpa pindah database lagi.

## Inventaris sistem (dicek 2026-12-06)

| Sistem | Database sekarang | Hosting | Isi utama |
| --- | --- | --- | --- |
| AEVIA Consult | Supabase Postgres (39 tabel) → **Neon** | Vercel → **Workers** | Assessment, konsultasi, SOAP, resep, rencana, progres, voucher, CRM, Form Cepat cabang |
| KlinikSistem | Neon `kliniksistem` (84 tabel) | Workers | Pasien, janji temu, rekam medis, kasir, stok, fee, WA |
| BeautyCode Tracker | Neon `beauty-code-tracker` (120 tabel) | Workers | Konsultasi online, CRM, challenge, program belajar, log harian, voucher |
| Workspace DrMetz | Neon `workspacedrmetz` (25 tabel) | Workers | Dokumen, PO, rapat, cabang, divisi |
| QiLens | Neon `qilens` (24 tabel) | Workers | Kursus, akses, order |

Yang belum jelas: **"Nexora"**, tidak ditemukan di akun Cloudflare maupun Neon (lihat Pertanyaan terbuka).

## User Stories

### Pasien
1. As a pasien, I want cukup mendaftar sekali dengan nomor HP, sehingga klinik mengenali saya di konsultasi online maupun di cabang.
2. As a pasien, I want setelah konsultasi AEVIA disetujui, jadwal saya langsung tercatat di cabang pilihan, sehingga tidak perlu mengulang data di resepsionis.
3. As a pasien, I want melihat riwayat kunjungan cabang di progres AEVIA, sehingga perjalanan perawatan saya utuh.

### Staf cabang
4. As a resepsionis, I want pendaftaran Form Cepat dan booking AEVIA muncul di KlinikSistem, sehingga hanya satu daftar antrean yang dipantau.
5. As a resepsionis, I want status kunjungan dan pembayaran di KlinikSistem otomatis terkirim balik ke AEVIA.

### Dokter
6. As a dokter, I want melihat ringkasan assessment dan rencana AEVIA saat pasien datang ke cabang (bila pasien memberi consent).

### Tim CRM / marketing
7. As a tim CRM, I want kontak dan fase lead dari AEVIA dan BeautyCode tersambung, sehingga satu orang tidak dihubungi dua kali.

### Pemilik / admin
8. As a dr. Metz, I want semua data ada di satu penyedia (Neon) yang bisa diperbesar, sehingga tidak perlu pindah database lagi saat tumbuh.
9. As a admin, I want setiap pertukaran data lintas aplikasi tercatat (audit + log webhook), sehingga bisa ditelusuri bila ada selisih.

## Fase pelaksanaan

1. **Database AEVIA di Neon.** Buat project Neon `aevia` (Singapura). Jalankan migrasi 0001–0019 (termasuk role `aevia_app` tanpa BYPASSRLS). Sambungkan API (Worker) ke Neon lewat Hyperdrive; langkah ini dibantu Dokter.
2. **API AEVIA ke Cloudflare Workers.** Fastify diganti lapisan HTTP ringan yang jalan di Node dan Workers (bukan Hono: dengan meniru API Fastify, route & tes tidak perlu ditulis ulang). Koneksi Neon lewat Hyperdrive (driver `pg`, transaksi `withTenant` tetap jalan). Selesai bila seluruh tes lulus dan alur utama lulus di runtime Workers.
3. **Foto & tugas terjadwal.** Driver penyimpanan R2 (bucket privat, URL bertanda tangan) menggantikan Supabase Storage; dispatcher webhook dijalankan Cron Triggers tiap menit.
4. **Web pasien & console ke Workers** (OpenNext), domain diarahkan.
5. **Konektor ekosistem.** Kontrak sudah ada: `docs/integrasi/kliniksistem.md` (booking keluar, status kunjungan & pembayaran masuk), `docs/integrasi/beautycode.md`, `docs/integrasi/crm.md`. Yang dibangun: sisi penerima di KlinikSistem & BeautyCode, pencocokan pasien lewat nomor HP, dan Form Cepat cabang ikut terkirim ke KlinikSistem.
6. **Go-live.** Belum ada pasien sungguhan, jadi cukup mengisi konfigurasi baru di Neon (klinik DrMetz, 3 cabang, program, voucher, staf). Uji simulasi penuh, arahkan domain, arsipkan Supabase dan project Vercel lama.

Selama pindah, sistem yang sekarang tetap jalan sampai pengganti lulus uji, jadi tidak ada masa layanan mati.

## Implementation Decisions

- **Neon, bukan D1:** 4 dari 5 aplikasi sudah di Neon; D1 tidak punya RLS, tidak punya transaksi interaktif, dan dibatasi 10 GB per database. Pindah AEVIA ke Neon hampir tanpa perubahan kode.
- **Project Neon terpisah per aplikasi, region sama.** Tiap aplikasi tetap punya migrasi dan siklus rilisnya sendiri; gangguan satu aplikasi tidak menjatuhkan yang lain. Penyatuan ke satu project (schema per aplikasi) tetap terbuka nanti bila perlu query gabungan langsung.
- **Integrasi lewat API + webhook HMAC,** bukan akses langsung ke database aplikasi lain. Sudah ada di AEVIA: kunci API per klinik, OAuth client-credentials, webhook keluar bertanda tangan, MCP.
- **Kunci pasien lintas aplikasi = nomor HP `62…`** (normalisasi sama dengan Form Cepat), email sebagai cadangan. Consent tetap per aplikasi/klinik.
- **Hyperdrive** untuk koneksi Workers → Neon (pooling + cache). Koneksi dibuka per request (Workers melarang objek I/O dipakai lintas request) dan app memakai `Db` yang diteruskan ke koneksi request aktif (AsyncLocalStorage).
- **Lapisan HTTP sendiri, bukan Fastify/Hono:** Fastify dilarang di Workers (`new Function`). Lapisan pengganti meniru bagian Fastify yang dipakai (validasi zod sebelum preHandler, serialisasi respons lewat skema yang membuang kolom tak terdaftar, CORS, parser body per modul, OpenAPI 3.1, `inject`). Swagger UI `/docs` hanya di Node; Workers menyajikan `/v1/openapi.json`.
- **Rate limit integrasi** tetap di memori per isolate (pagar kasar). Bila perlu akurat lintas isolate: Durable Object.

## Testing Decisions

- Seluruh suite dijalankan terhadap Postgres sungguhan (`AEVIA_TEST_PG_URL`) dan Neon staging sebelum produksi dialihkan.
- Alur utama diuji di runtime Workers lokal (`wrangler dev` + Postgres lokal + R2 lokal) sebelum deploy.
- Tes isolasi antarklinik (RLS) wajib lulus di Neon dengan role `aevia_app`.
- Simulasi Form Cepat (`pnpm --filter @aevia/api simulasi:cabang`) dijalankan ulang di setiap fase.
- Konektor diuji dengan kontrak di `docs/integrasi/` (tanda tangan HMAC, percobaan ulang, idempoten).

## Out of Scope

- Menulis ulang KlinikSistem, BeautyCode, Workspace, atau QiLens.
- Menggabungkan semua tabel ke satu database (bisa dipertimbangkan nanti).
- Pembayaran/checkout di AEVIA, aplikasi native.

## Pertanyaan terbuka

1. **Nexora** itu mencakup aplikasi apa saja? Belum ditemukan di Cloudflare/Neon.
2. Paket Neon berbayar: kapan dinaikkan (semua project masih paket gratis, batas 1 GB per cabang database).
3. Data cabang: nomor WhatsApp, alamat lengkap, jam buka tiap cabang.
4. Konektor mana yang didahulukan setelah Fase 1 (usulan: KlinikSistem, karena langsung dipakai di cabang).
5. Akses akun Cloudflare untuk membuat Hyperdrive, bucket R2, dan secret (ENCRYPTION_KEY: pakai nilai lama bila ada rahasia webhook yang sudah tersimpan; kalau belum ada, buat baru).
