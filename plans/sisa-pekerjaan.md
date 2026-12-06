# Sisa pekerjaan — AEVIA (per 2026-10-23, diperbarui 2026-12-06)

Status: MVP 12/12 fase selesai; produksi berdiri (Supabase "Aevia konsult" + Vercel aevia-web/api/console), belum ada pasien sungguhan.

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

## B. Vercel (dicek via MCP 2026-10-23)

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

## C. Teknis — butuh izin terapkan ke database produksi

- [ ] Terapkan migrasi `0015_crm_contacts` lalu `0016_advisor_fixes` (urutan ini) — `pnpm db:migrate` dengan `DATABASE_URL` produksi, atau lewat Supabase. Tanpa 0015, endpoint CRM gagal; fitur lain tidak terpengaruh

## D. Keputusan dr. Metz / bisnis (menyusul)

- [ ] **Harga & isi paket DrMetz** — produksi masih memakai angka contoh seed: Konsultasi Healthy Aging Rp450.000 · Pendampingan Kulit 8 Minggu Rp1.850.000 · Komposisi Tubuh 12 Minggu Rp2.950.000 (ubah di console → Pengaturan → Program)
- [ ] Tinjauan klinis bank pertanyaan assessment v0 (tidur, energi, aktivitas, stres, kulit, tujuan)
- [ ] Parameter default analisis kulit (Melasma & hiperpigmentasi, Eritema vaskular, Komedo & porfirin, TEWL & dehidrasi, Overall skin score)
- [ ] Kriteria verifikasi profesional
- [ ] Standar minimum lintas klinik (sebelum klinik partner ke-2)
- [ ] Model afiliasi
- [ ] Nama asisten klinik (default "Sovia"; nama baru perlu persetujuan admin AEVIA)

## E. Integrasi pihak ketiga

- [ ] KlinikSistem: pasang kontrak AEVIA (inbound + webhook) di aplikasi KlinikSistem — docs/integrasi/kliniksistem.md
- [ ] Beauty Code: isi alamat, ID klinik, dan kunci API `tracker:read` di console → Pengaturan → Integrasi — docs/integrasi/beautycode.md

## F. Uji coba sebelum buka ke pasien

- [ ] Satu alur penuh di produksi: pasien masuk → consent → assessment → konsultasi → SOAP/resep → rencana bertanda tangan → check-in. Pakai email khusus uji; audit log append-only, jadi jejak uji tidak bisa dihapus bersih
- [ ] Email OTP benar-benar sampai (bukan spam) dari domain klinik

## G. Opsional — performa saat data membesar (Supabase advisor, level INFO)

- [ ] 33 foreign key tanpa indeks penutup (mayoritas `clinic_id`) — tambahkan bila query/hapus mulai lambat
- [ ] 13 indeks "belum terpakai" — wajar karena belum ada trafik; tinjau ulang setelah 1–2 bulan pemakaian

## I. Cabang + Form Cepat (2026-12-06)

- [x] Migrasi `0019_branches_quick_form`: tabel `clinic_branches` + `quick_registrations` (RLS per klinik); cabang DrMetz otomatis dibuat: **DrMetz Bhayangkara**, **DrMetz Cibadak**, **DrMetz & Go (Online)**
- [x] Web pasien `/c/drmetz/daftar` — Form Cepat tanpa login (pilih cabang, nama, WA, layanan, jadwal); tautan QR per cabang `/c/drmetz/daftar?cabang=bhayangkara&via=qr`
- [x] Pendaftar otomatis jadi kontak CRM (dicocokkan lewat nomor WA, tag `cabang:<slug>`); pendaftaran ganda digabung
- [x] Console → **Pendaftaran cabang**: filter per cabang/status, tombol WhatsApp, ubah status (lead CRM maju ke "contacted")
- [x] Simulasi uji: `pnpm --filter @aevia/api simulasi:cabang [jumlah-per-cabang]` (database sementara, aman) + 6 tes otomatis
- [x] Alamat sementara = nama cabang (keputusan dr. Metz 2026-12-06)
- [ ] Nomor WhatsApp, alamat lengkap, jam buka tiap cabang — tombol "Chat cabang" muncul setelah WA diisi
- [ ] Terapkan migrasi 0019 ke produksi (`pnpm db:migrate`) — sebelum/bersamaan dengan pindah database
- [ ] Cetak QR per cabang untuk meja resepsionis
- [ ] (Lanjutan) kelola cabang dari console Pengaturan

## J. Database Neon + hosting Cloudflare — PRD: plans/prd-ekosistem-neon.md

- [x] Keputusan 2026-12-06: **semua database di Neon**, hosting Cloudflare (mengganti keputusan D1; fondasi D1 dihapus, ada di commit 9e2aedc)
- [x] Dokter 2026-12-06: tidak pakai Vercel & Supabase lagi (entry Vercel API + driver Supabase Storage dihapus dari kode)
- [~] Fase 1 database AEVIA di Neon: struktur siap (project `aevia`, 19 migrasi, RLS teruji); Hyperdrive `aevia-neon` tersambung; sisa isi konfigurasi DrMetz baru
- [~] Fase 2 API ke Workers: kode siap, lulus di `wrangler dev`; ter-deploy (aevia-api.projectcuan15.workers.dev); sisa Dokter isi Secret Mailketing (`MAILKETING_API_TOKEN`, `OTP_FROM_EMAIL`) di Cloudflare, lalu uji langsung
- [~] Fase 3 R2 + Cron Triggers: kode siap, ikut deploy Fase 2
- [ ] Fase 4 web/console/MCP ke Workers (OpenNext)
- [ ] Fase 5 konektor KlinikSistem & BeautyCode · Fase 6 go-live, arsipkan Supabase & Vercel lama

## H. Di luar cakupan MVP (roadmap)

Pembayaran/checkout · video call bawaan · analisis foto otomatis AI · modul Body Type · aplikasi native · penautan akun lintas klinik · Konektor.id · DrMetz Ecosystem
