# Sisa pekerjaan — AEVIA (per 2026-10-23, diperbarui 2026-12-21)

## Status 2026-12-21 (cek ulang)

- [x] Produksi hidup: api, web (`aevia.biz.id` → `/c/drmetz`), console. Typecheck dan test lulus
- [ ] Klinik `drmetz` masih kosong (0 cabang, 0 program) sehingga Form Cepat dan pilihan program belum jalan → Dokter jalankan `plans/prod-sql-drmetz-cabang-program.sql` (3 cabang; 3 program, harga "Segera hadir", akses terbuka)
- [ ] Klinik lama `drmetz-bhayangkara`: cek isi (`plans/prod-sql-cek-drmetz-bhayangkara.sql`), lalu arsipkan (`plans/prod-sql-arsip-drmetz-bhayangkara.sql`)
- [ ] Nomor WhatsApp, alamat, jam buka cabang (keputusan Dokter: menyusul)
- [x] Kode: `www.aevia.biz.id` dibelokkan ke `aevia.biz.id`; `CLIENT_IP_SECRET` diisi otomatis oleh deploy (tayang setelah PR digabung)

Status: MVP 12/12 fase selesai. Platform berjalan di **Cloudflare Workers + D1 + R2** (panduan: `docs/deploy.md`); Supabase, Neon, dan Vercel tidak dipakai lagi. Belum ada pasien sungguhan.

> Bagian A–C dan G di bawah adalah catatan sejarah dari masa Supabase + Vercel (Okt 2026) dan dipertahankan sebagai riwayat; yang masih berlaku ada di bagian D–F dan I–K.

## A. Sudah dicek & beres (2026-10-23)

- [x] typecheck 7/7 · test 248 lulus (mode paralel, berulang) · smoke produksi 150 cek
- [x] Suite paralel stabil (hookTimeout 60 dtk) dan runner migrasi toleran nama tanpa `.sql`
- [x] `aevia_app` bukan superuser, tanpa BYPASSRLS
- [x] `anon`/`authenticated` tanpa hak di tabel public
- [x] Semua tabel klinis ber-RLS (hanya `clinics` tanpa RLS — disengaja, direktori brand publik)
- [x] Bucket `skin-photos` privat
- [x] Tidak ada data seed demo di produksi (tak ada email `.test`, hanya klinik `drmetz`)
- [x] Kode: produksi menolak start tanpa pengirim email OTP, `JWT_SECRET` < 32 karakter, atau `ENCRYPTION_KEY` kosong → kode OTP tidak pernah masuk log produksi
- [x] Migrasi 0016 dibuat (temuan Supabase advisor): `search_path` tetap untuk fungsi guard + kebijakan RLS dihitung sekali per query

## B. Vercel (riwayat; sudah digantikan Cloudflare, lihat bagian J)

- [x] Production ketiga project **READY** dari `main` (8a3f5ed, 9 Okt); tanpa error runtime 7 hari terakhir
- [x] `aevia-api.vercel.app/health` → `{"status":"ok"}`; `/v1/clinics/drmetz/public` → data klinik (API ↔ database tersambung)
- [x] Web pasien `aevia-web-theta.vercel.app/c/drmetz` tampil; console `aevia-console.vercel.app/masuk` tampil
- [x] Env aevia-api lengkap (DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY, CRON_SECRET, Mailketing + OTP_FROM_EMAIL, Supabase storage, ANTHROPIC_API_KEY); web `API_URL`, console `API_URL` + `API_PUBLIC_URL` → `https://aevia-api.vercel.app`
- [ ] Tandai `MAILKETING_API_TOKEN` & `ANTHROPIC_API_KEY` sebagai Sensitive (label "Needs Attention"; tidak mendesak)
- [ ] Alamat web pasien `aevia-web-theta.vercel.app` kurang rapi untuk dibagikan — pertimbangkan domain sendiri (mis. `app.drmetz.id`) + `PLATFORM_HOSTS`
- [ ] Project `aevia-mcp` belum ada — hanya perlu bila MCP lewat HTTP dipakai (Claude Desktop/Code)

## B2. Branch digabung ke `main` (2026-10-24)

- [x] `claude/tender-keller-k5vr8h` — CRM: API kontak + fase lead (migrasi `0015_crm_contacts`) → PR #1
- [x] `claude/hopeful-shannon-g57fxf` — dokumentasi MCP → PR #2
- [x] `claude/busy-ramanujan-xbdou2` — perbaikan tes, runner migrasi, migrasi 0016, tombol "Menyimpan…", region Seoul, daftar ini
- [ ] Hapus branch lama yang sudah tercakup di `main` (mis. `claude/ecstatic-tesla-d8c6g4`)

## C. Teknis — migrasi database (riwayat)

- [x] Migrasi Postgres lama (0015, 0016, dst.) tidak dipakai lagi: skema D1 dimulai dari `packages/db/migrations-d1/0001_base.sql`. Migrasi D1 berikutnya berjalan otomatis lewat workflow deploy saat push ke `main`

## D. Keputusan dr. Metz / bisnis (menyusul)

- [x] **Harga DrMetz**: tetap "Segera hadir" (Dokter 2026-12-22). Isi paket mengikuti 3 program contoh. Catatan lama: — produksi masih memakai angka contoh seed: Konsultasi Healthy Aging Rp450.000 · Pendampingan Kulit 8 Minggu Rp1.850.000 · Komposisi Tubuh 12 Minggu Rp2.950.000 (ubah di console → Pengaturan → Program)
- [x] Tinjauan klinis bank pertanyaan assessment v0 (tidur, energi, aktivitas, stres, kulit, tujuan) — disetujui Dokter 2026-12-22
- [x] Parameter default analisis kulit (disetujui Dokter 2026-12-22) (Melasma & hiperpigmentasi, Eritema vaskular, Komedo & porfirin, TEWL & dehidrasi, Overall skin score)
- [ ] Kriteria verifikasi profesional
- [ ] Standar minimum lintas klinik (sebelum klinik partner ke-2)
- [ ] Model afiliasi
- [x] Nama asisten klinik: tetap "Sovia" (Dokter 2026-12-22)

## E. Integrasi pihak ketiga

- [ ] KlinikSistem: pasang kontrak AEVIA (inbound + webhook) di aplikasi KlinikSistem — docs/integrasi/kliniksistem.md
- [ ] Beauty Code: isi alamat, ID klinik, dan kunci API `tracker:read` di console → Pengaturan → Integrasi — docs/integrasi/beautycode.md

## F. Uji coba sebelum buka ke pasien

- [ ] Satu alur penuh di produksi: pasien masuk → consent → assessment → konsultasi → SOAP/resep → rencana bertanda tangan → check-in. Pakai email khusus uji; audit log append-only, jadi jejak uji tidak bisa dihapus bersih
- [ ] Email OTP benar-benar sampai (bukan spam) dari domain klinik

## G. Opsional — performa saat data membesar

- [ ] Tinjau indeks D1 (`EXPLAIN QUERY PLAN`) setelah 1–2 bulan pemakaian; tambahkan indeks hanya untuk query yang terbukti lambat (catatan advisor Supabase lama tidak berlaku lagi)

## I. Cabang + Form Cepat (2026-12-06)

- [x] Migrasi `0019_branches_quick_form`: tabel `clinic_branches` + `quick_registrations` (RLS per klinik); cabang DrMetz otomatis dibuat: **DrMetz Bhayangkara**, **DrMetz Cibadak**, **DrMetz & Go (Online)**
- [x] Web pasien `/c/drmetz/daftar` — Form Cepat tanpa login (pilih cabang, nama, WA, layanan, jadwal); tautan QR per cabang `/c/drmetz/daftar?cabang=bhayangkara&via=qr`
- [x] Pendaftar otomatis jadi kontak CRM (dicocokkan lewat nomor WA, tag `cabang:<slug>`); pendaftaran ganda digabung
- [x] Console → **Pendaftaran cabang**: filter per cabang/status, tombol WhatsApp, ubah status (lead CRM maju ke "contacted")
- [x] Simulasi uji: `pnpm --filter @aevia/api simulasi:cabang [jumlah-per-cabang]` (database sementara, aman) + 6 tes otomatis
- [x] Alamat sementara = nama cabang (keputusan dr. Metz 2026-12-06)
- [x] Tampilan baru sesuai Brand Guideline AEVIA (navy/copper, DM Serif Display + Manrope, monogram AV, "Program by AEVIA") — console & web pasien
- [x] Console: form singkat admin (cabang, nama, WhatsApp, keluhan) + tautan langsung per cabang (salin/buka/bagikan)
- [x] Hasil analisa kulit (gambar/PDF ≤ 10 MB) dikirim langsung ke pendaftaran; migrasi 0020 sudah di Neon, uji R2 produksi lulus
- [x] Hasil analisa tahap 1 (staf & dokter): kompres otomatis di browser (sisi terpanjang 2048 px, WebP), seri maks 10 foto/sesi, zoom 1–8× + geser, anotasi titik/area + tingkat, keterangan per foto, catatan dokter + rekomendasi (template per klinik di Pengaturan → Rekomendasi). Migrasi 0021 sudah di Neon
- [x] Worker API versi tahap 1 sudah live di produksi (izin Dokter 2026-12-06, versi baadf92c)
- [ ] Hasil analisa tahap 2: before–after (slider & berdampingan) antar tanggal
- [x] Form Cepat: unggah ≤ 10 foto wajah langsung di form, atau QR otomatis untuk unggah dari HP/tablet tanpa login (berlaku 2 jam); tombol "QR unggah dari HP" juga di kartu pendaftar
- [x] Migrasi `0022_upload_links` di Neon + Worker live (izin Dokter 2026-12-06, versi 749906c8)
- [x] Fase 4 kode: console & web di Workers (OpenNext), lulus uji `wrangler dev`
- [ ] Deploy `aevia-console` (console.aevia.biz.id) & `aevia-web` (aevia.biz.id, www) — izin Dokter sudah ada (2026-12-06), tapi deploy dari sesi Claude gagal: proxy sesi mengganti izin unggah aset Cloudflare (401). Jalur: Cloudflare Workers Builds (sambung repo GitHub di dashboard; root `apps/console` / `apps/web`, build `npx opennextjs-cloudflare build`, deploy `npx wrangler deploy`)
- [ ] Setelah domain Cloudflare jalan: hapus/arsipkan project Vercel + `vercel.json` (`apps/web` dan `apps/console` `vercel.json` sudah dihapus; `apps/mcp/vercel.json` dipertahankan karena MCP HTTP belum dipindah ke Cloudflare)
- [ ] Dokter coba QR di produksi: daftar pasien → "QR — unggah dari HP" → scan dengan HP
- [x] Tahap 3: pasien melihat hasil analisanya sendiri di member area (permintaan Dokter 2026-12-06): web pasien `/c/<slug>/hasil` (foto + tanda, sebelum/sesudah antar kunjungan, catatan dan rekomendasi dokter, tautan laporan), hanya-baca; API `GET /v1/me/analysis-results` dan `/v1/me/analysis-files/:id` terikat ke token pasien. Syarat tampil: kontak CRM pasien tertaut (email sama) dan staf sudah mengisi hasil
- [x] Tahap 3 lanjutan: tombol "Bagikan ke pasien" / "Tarik kembali" per kunjungan di Ruang konsul (migrasi 0004); hasil baru terlihat pasien setelah dibagikan, tercatat siapa dan kapan
- [ ] Logo masing-masing klinik tampil di console & tampilan hasil analisa, berdampingan dengan "program by AEVIA"
- [ ] Hapus pendaftaran uji "Uji Sistem AEVIA" (Cibadak) bersama akun uji sebelum go-live
- [ ] Nomor WhatsApp, alamat lengkap, jam buka tiap cabang — tombol "Chat cabang" muncul setelah WA diisi
- [x] Migrasi 0019, 0020 & 0021 sudah di Neon produksi
- [x] Tautan langsung dokter per cabang: `/masuk?ke=/pendaftaran?cabang=<slug>` (setelah masuk langsung ke pendaftaran cabang itu)
- [ ] Akun dokter sungguhan per cabang (peran profesional) menggantikan akun "Coba Admin …"
- [ ] Cetak QR per cabang untuk meja resepsionis
- [ ] (Lanjutan) kelola cabang dari console Pengaturan

## J. Hosting Cloudflare + database D1 — panduan: docs/deploy.md

- [x] Keputusan akhir: **Cloudflare Workers + D1 + R2** (menggantikan rencana Neon di `plans/prd-ekosistem-neon.md`, yang kini hanya riwayat). Supabase dan Vercel tidak dipakai lagi
- [x] API (`aevia-api`), web, dan console berjalan sebagai Worker; berkas di R2 `aevia-files`; Cron Trigger tiap menit menggantikan Vercel Cron
- [x] Driver Supabase Storage dan paket `@supabase/supabase-js` dihapus dari `apps/api`; hanya driver `local` (dev) dan `r2` (produksi)
- [ ] Admin platform pertama dimasukkan manual ke `platform_admins` lewat `wrangler d1 execute` (perintahnya ada di `docs/deploy.md`, bagian 1)
- [ ] Isi ulang data asli di D1 produksi (data Neon lama tidak ikut) dan hapus akun uji sebelum go-live
- [ ] Konektor KlinikSistem & BeautyCode, lalu go-live

## H. Di luar cakupan MVP (roadmap)

Pembayaran/checkout · video call bawaan · analisis foto otomatis AI · modul Body Type · aplikasi native · penautan akun lintas klinik · Konektor.id · DrMetz Ecosystem
- [ ] Dokter mencoba Ruang konsul (`/konsul`) di tablet ruang praktik setelah console tayang di Cloudflare; catat yang perlu diubah
- [ ] QR dari alat skin analyzer: kode baca QR + tarik foto sudah ada (uji lokal lulus). Uji dengan QR alat asli; bila halaman alatnya dimuat lewat JavaScript, penarik foto perlu disesuaikan. Tautan dari QR juga belum disimpan di data pasien
- [x] Produksi: migrasi 0023 di Neon + deploy API (tautan laporan, batas 30 foto), 2026-12-06
- [ ] Penarik foto MoreMe AI+ (`share.metis.imoreme.com`): belum dicocokkan dengan halaman laporan asli (akses dari sesi kerja ditolak karena berisi data pasien). Uji dari console dengan QR asli
- [x] Pindahkan fitur cabang (Form Cepat, Ruang konsul, tautan/QR, foto, unggah HP, template rekomendasi) ke basis D1 `main`, 2026-12-14. Uji lokal di D1: 189 tes API lulus, typecheck semua paket lulus, alur browser (tautan dari QR, tautan manual, unggah foto, formulir publik, unggah HP) lulus
- [x] (2026-12-18) Gabungkan PR #6 ke `main` (keputusan Dokter). Saat digabung, deploy otomatis menjalankan migrasi D1 0002 dan menayangkan API + web + console
- [ ] Setelah tayang: uji login + Ruang konsul di produksi D1, isi ulang data uji (data Neon lama tidak ikut), pastikan `api.aevia.biz.id` sudah mengarah ke Worker D1
- [ ] Satukan "Pasien baru" (form sederhana) dengan Form Cepat cabang bila Dokter mau satu pintu saja
- [ ] Hapus `vercel.json` dan arsipkan project Vercel + project Neon `aevia` setelah produksi D1 stabil
- [x] Produksi D1 tayang 2026-12-18: secret GitHub diisi, migrasi 0002 terpasang, API + web + console ter-deploy; 3 cabang ditambahkan ke klinik `drmetz-bhayangkara`
- [ ] Domain `aevia.biz.id` + `console.aevia.biz.id` ke Worker baru (kode siap; tayang saat PR digabung), lalu Dokter uji login, Form Cepat, Ruang konsul di produksi
