# Checklist uji produksi AEVIA (klinik DrMetz)

Panduan ini untuk Dokter (pemilik klinik), bukan untuk programmer. Ikuti dari atas ke bawah dan centang tiap kotak.
Untuk setiap langkah ada **yang diklik** dan **yang harus terlihat**. Bila yang terlihat berbeda, isi tabel
"Catatan bila beda" di bagian paling bawah (cukup nomor langkah, apa yang terlihat, dan tangkapan layar).

Alamat yang diuji:

- Web pasien: **https://aevia.biz.id/c/drmetz**
- Console staf: **https://console.aevia.biz.id**

Semua alur di bawah sudah lulus diuji otomatis di komputer pengembang (lokal). Yang belum bisa diuji di sana
dan hanya bisa dipastikan di produksi: email kode masuk benar-benar sampai, alamat `www`, tampilan di HP/tablet
sungguhan, dan QR dari alat skin analyzer yang asli.

---

## 0. Persiapan (sekali, sebelum mulai)

- [ ] Siapkan **satu email khusus uji** yang bisa Dokter buka, misalnya Gmail baru `ujiaevia.drmetz@gmail.com`.
      Jangan memakai email pasien sungguhan.
- [ ] Siapkan **nomor WhatsApp uji** (nomor Dokter sendiri atau staf), jangan nomor pasien.
- [ ] Siapkan akun staf Dokter untuk console (email + password). Bila belum punya password, di halaman masuk
      console klik **Lupa atau belum punya password?** dan ikuti email **"Atur password akun staf Anda"** /
      **"Atur ulang password Anda"**.
- [ ] Siapkan 2 perangkat: HP (sebagai pasien) dan laptop atau tablet (sebagai staf).
- [ ] Beri nama yang jelas pada data uji, misalnya nama pasien **"UJI Dokter 22Des"**, supaya mudah dikenali.

> **Penting: jejak uji tidak bisa dihapus bersih.** Setiap tindakan klinis (SOAP, resep, rencana, bagikan hasil)
> tercatat di **log audit yang hanya bisa ditambah, tidak bisa dihapus**. Resep yang sudah diterbitkan dan
> rencana yang sudah ditandatangani juga terkunci. Karena itu pakai nama dan email uji yang jelas, dan tulis isi
> yang jelas-jelas uji (misalnya "UJI - abaikan"). Kunjungan uji di Pendaftaran cabang bisa diberi status
> **Batal** setelah selesai.

---

## 1. Form Cepat per cabang + QR

Klinik DrMetz punya 3 cabang: **DrMetz Bhayangkara**, **DrMetz Cibadak**, **DrMetz & Go (Online)**.

### 1a. Ambil tautan tiap cabang dari console

- [ ] Masuk console, klik menu **Pendaftaran cabang** di sisi kiri.
- [ ] Di kotak **Tautan langsung Form Cepat** terlihat 3 cabang di atas, masing-masing dengan alamat, tombol
      **Salin link**, **Buka**, dan **Bagikan** (WhatsApp).
- [ ] Alamatnya berbentuk `https://aevia.biz.id/c/drmetz/daftar?cabang=...` (bukan `localhost`).

### 1b. Buat QR untuk meja resepsionis / brosur

Console → **Pengaturan** → **Cabang** → pada cabang klik **Cetak QR**. Pilih ukuran kertas (A5/A4) lalu cetak.
Poster berisi nama klinik, nama cabang, QR, dan alamat di bawah ini (sudah memuat `&via=qr`, jadi console mencatat
pendaftar datang dari scan QR):

- [ ] Poster tercetak 1 halaman, QR tajam, nama cabang benar.

| Cabang | Alamat untuk QR |
| --- | --- |
| Bhayangkara | `https://aevia.biz.id/c/drmetz/daftar?cabang=bhayangkara&via=qr` |
| Cibadak | `https://aevia.biz.id/c/drmetz/daftar?cabang=cibadak&via=qr` |
| Online | `https://aevia.biz.id/c/drmetz/daftar?cabang=drmetz-and-go&via=qr` |

- [ ] Scan QR Cibadak dengan kamera HP. Terbuka halaman **Daftar di DrMetz** dengan cabang **DrMetz Cibadak**
      sudah terpilih.
- [ ] Isi **Nama lengkap** (nama uji), **Nomor WhatsApp** (nomor uji), pilih **Layanan yang diminati**,
      boleh isi **Ceritakan singkat kebutuhan Anda**. Isi **Email** dengan email uji (opsional). Centang
      persetujuan dihubungi, lalu klik **Kirim pendaftaran**.
- [ ] Terlihat **"Terima kasih, ..."**, nama cabang, dan **Nomor tiket: FC-xxxxxx**. Catat nomor tiketnya.
- [ ] Ulangi sekali untuk **Bhayangkara** dan sekali untuk **Online** (boleh pakai tautan dari tombol **Buka**).

### 1b-2. Assessment tanpa login

- [ ] Buka `https://aevia.biz.id/c/drmetz/cek?cabang=bhayangkara` di HP. Pertanyaan pertama langsung tampil, tanpa kode.
- [ ] Ketuk 13 jawaban, isi nama dan nomor WhatsApp uji, centang persetujuan, klik **Lihat hasil**.
- [ ] Terlihat **Gambaran awal kondisi Anda** dan nomor tiket. Di console → **Pendaftaran cabang**, nama uji muncul
      dengan kotak **Assessment pasien**.
- [ ] Di kotak itu klik **Pasien mencabut persetujuan: hapus assessment**, lalu setujui. Kotaknya hilang, pendaftarannya tetap ada.

### 1c. Pendaftar muncul di console

- [ ] Console → **Pendaftaran cabang**. Klik pil cabang **DrMetz Cibadak**.
- [ ] Di daftar **Pendaftar** terlihat nama uji dengan nomor tiket yang sama, tulisan **Scan QR**, status
      **Baru**, keluhan, dan layanan yang dipilih.
- [ ] Angka di pil cabang bertambah (format: belum dihubungi / total).
- [ ] Ubah status ke **Sudah dihubungi**, klik **Simpan**. Status berubah.
- [ ] Cek 2 cabang lainnya juga muncul di pil cabangnya masing-masing.

---

## 2. Login pasien dengan kode email (OTP)

- [ ] Di HP, buka **https://aevia.biz.id/c/drmetz**. Terlihat halaman DrMetz dengan badge kecil
      **"program by AEVIA"** dan tombol **Mulai assessment**.
- [ ] Buka **https://aevia.biz.id/c/drmetz/masuk**. Isi email uji, klik **Kirim kode masuk**.
- [ ] Terlihat "Kami mengirim kode 6 angka ke ... Kode berlaku 10 menit."
- [ ] Buka kotak masuk email uji. Email berjudul **"Kode masuk Anda"** tiba dalam 1-2 menit.
- [ ] **Cek folder Spam/Promosi.** Bila email masuk Spam, catat (ini perlu dibenahi di pengaturan pengirim email).
- [ ] Ketik kode 6 angka, klik **Masuk**. Pindah ke **Beranda** dengan tulisan "Selamat datang di DrMetz".
- [ ] Coba kode salah sekali: muncul pesan kesalahan, tidak masuk.

---

## 3. Alur konsultasi sampai check-in

### 3a. Pasien: persetujuan, assessment, program, permintaan konsultasi (di HP)

- [ ] Buka **https://aevia.biz.id/c/drmetz/consent**. Nyalakan semua sakelar, klik **Simpan pilihan saya**.
      Kembali ke Beranda.
- [ ] Tab bawah **Assessment** → klik **Mulai assessment**. Terlihat "Pertanyaan 1 dari ..." dan garis kemajuan.
- [ ] Jawab tiap pertanyaan lalu **Lanjut** (pertanyaan isian boleh **Lewati**). Di akhir klik **Lihat hasil**.
- [ ] Terlihat **Gambaran awal kondisi Anda**, tiga area yang layak dibahas, dan kalimat
      "Hasil assessment bukan diagnosis".
- [ ] Tab **Program**. Terlihat 3 program: **Konsultasi Healthy Aging**, **Program Pendampingan Kulit 8 Minggu**,
      **Program Komposisi Tubuh 12 Minggu**, dengan harga **Segera hadir** dan tanpa kode voucher.
- [ ] Klik **Siapkan konsultasi** pada salah satu program. Isi **Tujuan utama konsultasi** (wajib) dan
      **Keluhan** (tulis "UJI - abaikan"), lalu klik **Kirim permintaan konsultasi**.
- [ ] Kembali ke Beranda dengan pesan "Permintaan konsultasi Anda sudah terkirim" dan langkah
      **Permintaan sedang ditinjau**.

### 3b. Staf: terima, jadwalkan, SOAP, resep, rencana (di laptop/tablet)

- [ ] Masuk **https://console.aevia.biz.id/masuk** dengan **Email staf** + **Password**.
      (Cadangan: **Masuk dengan kode email** → **Kirim kode masuk**.)
- [ ] Menu kiri terlihat: **Beranda, Ruang konsul, Pendaftaran cabang, Pasien baru, Antrean**
      (admin klinik juga melihat **Pengaturan** dan **Staf**).
- [ ] Klik **Antrean**. Email pasien uji terlihat. Klik emailnya.
- [ ] Klik **Terima dan jadwalkan**. Isi **Tanggal dan jam (WIB)** dan **Tautan Google Meet atau Zoom**,
      klik **Simpan jadwal**. Muncul tautan **Buka catatan konsultasi**.
- [ ] Di HP pasien, Beranda kini menampilkan jadwal dan tautan pertemuan.
- [ ] Console: klik **Buka catatan konsultasi**. Terlihat tab **SOAP, Skin, Resep, Rencana, Audit**.
- [ ] Tab **SOAP**: isi S, O, A, P (isi uji), klik **Simpan SOAP**. Buka ulang tab: isinya tetap ada.
      Ada keterangan "Catatan internal: tidak terlihat oleh pasien".
- [ ] Tab **Resep**: isi item 1 (nama obat/produk uji), klik **Simpan draf resep**, lalu **Terbitkan resep**.
      Terlihat "Pasien melihat versi 1". Resep terbit tidak bisa diubah lagi (perubahan membuat versi baru).
- [ ] Tab **Rencana**: isi **Yang dibahas**, **Prioritas Anda**, **Fokus Anda saat ini**, **Langkah berikutnya**,
      satu metrik (misal "Jam tidur", satuan "jam", saat ini 5, target 7), dan tanggal tinjau. Klik
      **Simpan draf rencana**. Centang kotak konfirmasi, klik **Tandatangani rencana**.
- [ ] Terlihat "Rencana yang dilihat pasien: versi 1" dan "Ditandatangani ... oleh ... · terkunci".
- [ ] Tab **Audit**: tindakan barusan tercatat.

### 3c. Pasien: melihat rencana, check-in, progres (di HP)

- [ ] Tab **Rencana**. Terlihat "Ditandatangani ...", **Yang dibahas**, **Fokus Anda saat ini**,
      **Langkah berikutnya**, **Yang perlu dipantau** (metrik + target), **Kapan kita tinjau kembali**,
      penjelasan dari Sovia, dan resep yang diterbitkan (hanya baca).
- [ ] Beranda → **Mulai check-in**. Isi nilai, klik **Simpan check-in**.
- [ ] Pindah ke **Progres** dengan pesan "Check-in Anda tersimpan" dan nilai metrik + target.

---

## 4. Ruang konsul di tablet

- [ ] Di tablet, buka console → **Ruang konsul**. Judul **Pasien hari ini**.
- [ ] Pil **Hari ini / Semua** dan pil cabang terlihat. Pendaftar Form Cepat **hari ini** ada di deretan antrean
      atas (pendaftar hari sebelumnya hanya muncul di **Semua**).
- [ ] Ketuk pendaftar uji. Terlihat nama, nomor tiket, cabang, tombol **WhatsApp**, **Barcode laporan**,
      **Tandai selesai**, keluhan utama, dan kotak foto.
- [ ] Klik **Tambah foto / QR alat**, pilih foto uji (bukan foto pasien). Foto muncul di seri foto.
- [ ] Klik **Perbesar & tandai**: foto terbuka besar dan bisa diberi tanda.
- [ ] Isi catatan di **Assessment (evaluasi foto)**, pilih 1-2 rekomendasi, klik **Simpan catatan & rekomendasi**.
- [ ] Coba tampilan **Satu foto / Slider geser / Berdampingan** (butuh 2 foto atau kunjungan sebelumnya).
- [ ] Tampilan nyaman di tablet: tombol mudah diketuk, tidak ada tulisan terpotong. Catat bila ada.

---

## 5. Bagikan hasil analisa ke pasien

> **Wajib sebelum membagikan hasil pasien sungguhan:** jalankan **"Audit tautan kontak sebelum membagikan hasil
> apa pun"** di `docs/deploy.md` (minta bantuan pengembang bila perlu). Untuk uji ini cukup memakai akun uji.

- [ ] Di Ruang konsul, kotak **Akun pasien** bertuliskan "Belum tertaut".
- [ ] Ketik email uji (minimal 3 huruf) di kolom pencarian, klik **Cari**, lalu **Pilih** pada akun yang benar.
- [ ] Muncul pertanyaan konfirmasi "Tautkan kunjungan ... ke akun ...? ... Hasil tidak otomatis dibagikan."
      Klik **Ya, tautkan**. Kotak berubah menjadi "Tertaut ke ..." dengan tombol **Lepas tautan**.
- [ ] Sebelum dibagikan: di HP pasien buka **https://aevia.biz.id/c/drmetz/hasil**. Hasil kunjungan ini
      **belum** terlihat.
- [ ] Console: klik **Bagikan ke pasien**. Kotak berubah hijau: **Sudah dibagikan ke pasien** pada ... oleh ...
- [ ] HP pasien: muat ulang **/c/drmetz/hasil** (atau Beranda → **Hasil analisa kulit**). Terlihat
      **Hasil analisa kulit Anda**, tanggal dan cabang, nomor kunjungan, foto, **Catatan dokter**, dan rekomendasi.
- [ ] Console: klik **Tarik kembali**. Di HP pasien, setelah dimuat ulang, hasil hilang lagi.
- [ ] Catatan: setelah dibagikan, perubahan catatan langsung terlihat pasien; **berkas baru** tetap tertutup
      sampai Anda klik **Bagikan berkas baru**.

---

## 6. QR alat skin analyzer

Ada dua jenis QR:

**a. QR laporan dari alat skin analyzer** (alat menampilkan QR berisi tautan laporan):

- [ ] Foto layar QR dari alat dengan HP/tablet.
- [ ] Ruang konsul → kotak **Tautan laporan & analisa** → **Unggah gambar QR → jadi tautan**, pilih foto QR tadi.
      Tautan laporan bertambah (misal "1/20 tautan").
- [ ] Atau: **Tambah foto / QR alat** lalu pilih gambar QR. Tautannya dibaca dan foto hasil dari laporan alat
      ditarik otomatis ke seri foto. **Ini hanya bisa diuji di produksi dengan alat asli**; catat bila foto
      tidak tertarik atau yang tertarik malah ikon/logo.
- [ ] Klik **Barcode laporan**: QR laporan tampil besar untuk dipindai pasien.

**b. QR unggah dari HP** (untuk mengirim foto dari HP/tablet tanpa login):

- [ ] Console → **Pendaftaran cabang** → pada pendaftar uji klik **QR unggah dari HP**. Muncul QR dan
      "Berlaku sampai pukul ... WIB".
- [ ] Scan dengan HP. Terbuka halaman unggah dengan tombol **Pilih dari galeri** dan **Ambil foto**.
- [ ] Kirim satu foto uji. Terlihat "1 foto terkirim (...). Sudah masuk ke pendaftaran."
- [ ] Di console, foto muncul di pendaftar tersebut (muat ulang bila perlu).

---

## 7. Alamat www

- [ ] Di browser HP ketik **www.aevia.biz.id**. Alamat berubah sendiri menjadi **https://aevia.biz.id/**
      (lalu ke halaman klinik DrMetz).
- [ ] Coba juga **www.aevia.biz.id/c/drmetz/daftar?cabang=cibadak**: harus berpindah ke
      **https://aevia.biz.id/c/drmetz/daftar?cabang=cibadak** (bagian setelah alamat tetap sama).
- [ ] Tidak muncul peringatan "situs tidak aman".

---

## 8. Merapikan setelah uji

- [ ] Pendaftaran cabang: ubah status pendaftar uji menjadi **Batal**.
- [ ] Ruang konsul: bila hasil uji masih dibagikan, klik **Tarik kembali**, lalu **Lepas tautan**.
- [ ] Ingat: resep, rencana bertanda tangan, dan log audit uji **tetap tersimpan** (tidak bisa dihapus).

---

## Catatan bila beda

| No. langkah | Perangkat (HP/tablet/laptop) | Yang terlihat | Yang seharusnya | Tangkapan layar? |
| --- | --- | --- | --- | --- |
| | | | | |
| | | | | |
| | | | | |
