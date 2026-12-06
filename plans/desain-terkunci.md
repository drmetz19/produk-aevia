# Desain terkunci — AEVIA Consult (Brand Identity Guideline navy/copper)
Sumber: AEVIA Brand Identity Guideline + "Guidance for Better Aging" (dikirim Dokter 2026-12-06), acuan dashboard klinis bergaya gelap-hangat. Mengganti desain "Clinical Sanctuary" cyan (dinilai terlalu datar). `design/stitch/` kini hanya acuan ALUR/tata letak, bukan warna atau logo.
## Token (default cobrand; whitelabel tetap menimpa --brand-* dari data klinik)
- Rasio warna 60/30/10: navy #0B1F3A (60: sidebar, hero, judul, tombol primer) · ivory #F7F4EF + sand #E9DDD2 (30: kanvas & latar lembut) · copper #C9825A (10: garis, ikon, angka sorotan, tombol aksen). Deep #071426 untuk gradasi gelap. Slate #697386 caption, body #4A5568.
- Nama util Tailwind tetap: `navy` #0B1F3A · `copper` #C9825A (BUKAN untuk teks kecil) · `copper-ink` #9A5A35 (teks/link copper, AA di ivory/putih) · `copper-light` #E8B48F (copper di latar gelap) · `deep` #071426 · `ivory` #F7F4EF · `sand` #E9DDD2 · border #E6DED4 / kuat #D4C6B6. Warna status tidak berubah.
- Tombol primer `--brand-primary-action` = navy #0B1F3A. Tombol aksen (mis. "Kirim ke pendaftaran") = copper, teks deep.
- Font: **DM Serif Display** 400 untuk judul editorial (h1, judul seksi, angka statistik) · **Manrope** 400–700 untuk UI dan isi · mono untuk tiket/ID/tautan. h1 tidak boleh `font-bold` (serif hanya 400).
- Radius 10 (tombol/input) · 20 (kartu) · 24 (hero) · pill untuk badge & filter. Kartu: putih + border #E6DED4 + `shadow-soft`; hover `shadow-hover`.
## Komponen
- Logo ("The Continuous Path"): monogram pita **ΛV** — Λ navy bergradasi lalu sapuan copper bergradasi yang naik ke kanan — + wordmark garis tipis **"ΛEVIΛ"** (A tanpa palang, spasi lebar) + sub-baris "CONSULT" (`@aevia/ui/logo`: `AeviaMark`, `AeviaWordmark`, `AeviaLogo`, `PoweredByAevia`). Latar gelap: `tone="light"` (Λ ivory). Jangan diputar, diregangkan, atau diberi efek neon.
- Co-branding: baris kecil "program by" + monogram + ΛEVIΛ (`PoweredByAevia`; label bisa "powered by") di header web pasien cobrand, hero console, dan footer halaman Pendaftaran. Whitelabel: tanpa AEVIA.
- Console: sidebar gradasi navy→deep, logo terang, item aktif = latar putih 10% + garis copper kiri; kartu profil di bawah. Konten kanvas ivory.
- Hero halaman console: kartu radius 24, gradasi radial navy, cahaya copper samar, eyebrow copper muda huruf besar spasi lebar, judul serif besar, 3 kartu statistik kaca (angka serif).
- Halaman Pendaftaran cabang: hero + statistik → dua kartu (kiri "Daftarkan pasien" 4 isian: cabang, nama, WhatsApp, keluhan; kanan "Tautan langsung Form Cepat" per cabang dengan Salin/Buka/Bagikan) → filter pill → kartu pendaftar (avatar inisial, badge status, kotak putus-putus "Hasil analisa kulit" berisi thumbnail/PDF + unggah "Kirim ke pendaftaran", baris WhatsApp/status/catatan).
- Halaman masuk: panel kiri gradasi navy + monogram besar samar + "Guidance for Better Aging." serif + "HEALTHY AGING. TOGETHER."; kanan kartu putih ber-shadow.
- Ikon: lucide-react 1.75px; ikon di lingkaran sand (copper-ink) atau navy (copper muda).
## Aturan
- Mobile-first (390) + desktop (1280/1440); grid pakai `grid-cols-[minmax(0,1fr)]` agar tautan panjang tidak melebarkan halaman; kontras WCAG AA (teks copper selalu `copper-ink`); fokus 2px ring copper.
- Jangan menambah warna/font di luar token. Jangan menampilkan data contoh yang tidak ada di produk.
- Copy tetap Verbal Identity (tanpa "wajib, gagal, permanen, garansi, instan, miracle"); hasil analisa selalu "bukan diagnosis"; whitelabel tanpa kata "AEVIA" kecuali syarat & ketentuan.
