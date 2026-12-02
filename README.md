<div align="center">

<img src="public/img/logo-laxmi-gold.webp" alt="Logo Laxmi Tailors" width="150">

# LAXMI Production

**Aplikasi internal manajemen pesanan produksi Laxmi Tailors**
Dari order masuk, kartu Production Order A4, sampai input produksi oleh tim penjahit.

![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-1d3150)
![PostgreSQL 14+](https://img.shields.io/badge/PostgreSQL-14%2B-1d3150)
![Versi](https://img.shields.io/badge/versi-2.2.0-b69a70)
![Lisensi](https://img.shields.io/badge/lisensi-privat-a3241b)

</div>

![Daftar Order](docs/images/daftar-order.jpg)

> Semua tangkapan layar di dokumen ini memakai **data contoh fiktif** (nama, nomor HP `0000`, email `example.com`).
> Tidak ada data customer atau staf asli di repositori ini.

## Daftar isi

- [Alur kerja](#alur-kerja)
- [Fitur](#fitur)
- [Peran pengguna](#peran-pengguna)
- [Teknologi & struktur folder](#teknologi--struktur-folder)
- [Menjalankan di komputer sendiri](#menjalankan-di-komputer-sendiri)
- [Pengaturan `.env`](#pengaturan-env)
- [Perintah](#perintah)
- [Deploy online](#deploy-online)
- [Keamanan & data pribadi](#keamanan--data-pribadi)
- [Bekerja dengan GitHub](#bekerja-dengan-github)
- [Jika ada masalah](#jika-ada-masalah)
- [Riwayat versi & lisensi](#riwayat-versi--lisensi)

## Alur kerja

```mermaid
flowchart LR
    A[Admin order<br>membuat order] --> B[Kartu Production Order A4<br>JPG / PDF / cetak]
    A --> C[Daftar Order<br>folder, filter, tenggat]
    C --> D[Tim produksi<br>mengisi Input Produksi]
    D --> B
    D --> E{Selesai?}
    E -- Ya --> F[Ditandai selesai<br>lalu diarsipkan]
    E -- Belum --> D
```

1. **Admin order** membuat order: gambar master, sketsa, foto detail, data customer, ukuran, dan tanggal kirim.
2. Aplikasi langsung membuat **kartu Production Order A4** yang bisa diunduh (JPG/PDF) atau dicetak.
3. **Tim produksi** mengisi jenis pekerjaan, extra, fitting, follow up, dan urgent. Data ini ikut tampil di kartu.
4. Order ditandai **Selesai**, lalu bisa diarsipkan. Semua perubahan tercatat di riwayat.

## Fitur

### Masuk dua langkah (password + kode OTP email)

| Masuk | Kode OTP |
|---|---|
| ![Halaman masuk](docs/images/login.jpg) | ![Kode OTP](docs/images/otp.jpg) |

- Masuk dengan **nama pengguna atau email**, lalu kode 6 angka yang dikirim ke email (berlaku 10 menit, maks. 5 percobaan).
- Di server online (production), OTP **wajib**: server menolak menyala jika email pengirim (SMTP) belum diatur.
- Batas percobaan masuk per akun dan per jaringan, sesi habis setelah 8 jam tidak dipakai.
- Maskot kelinci menutup mata saat password atau kode diketik.

### Daftar Order, folder, dan filter

![Folder produk](docs/images/folder.jpg)

- Tampilan **grid** berfoto atau **daftar** ringkas, dengan status, tenggat (H-3, lewat 3 hari), tanda URGENT, dan info produksi (extra, alasan urgent, fitting).
- **Folder produk** dengan seret-lepas, pencarian di semua folder, filter status & tenggat, dan urutan tanggal kirim.
- Pilih banyak order sekaligus: **unduh semua kartunya dalam satu PDF** atau pindahkan ke folder.
- Order bisa diubah, ditandai selesai, dibatalkan (dengan alasan), dipulihkan, diarsipkan, atau dihapus permanen.

<details>
<summary>Tampilan daftar (klik untuk melihat)</summary>

![Tampilan daftar](docs/images/tampilan-daftar.jpg)

</details>

### Form order

![Form order](docs/images/form-order.jpg)

- Gambar master wajib, sketsa opsional, sampai 10 foto detail. Bisa langsung dari **kamera laptop atau HP**.
- Semua foto **dikompres otomatis** maks. 200 KB (WebP) sebelum diunggah.
- Nomor bon unik (tidak peka huruf besar/kecil) dan dicek **sebelum** foto dikompres; tanggal kirim tidak boleh lampau.
- Jika koneksi putus saat menyimpan, menekan Simpan lagi **tidak membuat order dobel**.
- Jika dua orang mengubah order yang sama, isian **digabung per kolom**; kolom yang diubah keduanya wajib dipilih dulu.

### Kartu Production Order A4

| Halaman kartu | Hasil unduhan (JPG 2480 x 3508 px) |
|---|---|
| ![Halaman kartu](docs/images/halaman-kartu.jpg) | ![Kartu A4](docs/images/kartu-a4.jpg) |

- Unduh **JPG** resolusi cetak atau **PDF A4**, atau cetak langsung (Ctrl+P hanya mencetak kartu).
- Catatan dan alasan urgent selalu tampil utuh: foto mengecil dulu, lalu huruf, lalu catatan dibagi dua kolom.
  Jika tetap tidak muat, kartu diberi tanda merah **CATATAN TERPOTONG** dan ada peringatan sebelum unduh/cetak.
- Riwayat perubahan lengkap per order, termasuk nilai **sebelum dan sesudah**:

![Riwayat perubahan](docs/images/riwayat.jpg)

### Input Produksi

![Input Produksi](docs/images/input-produksi.jpg)

- Daftar berfoto, pencarian (termasuk catatan & extra), urut tenggat terdekat/urgent, tab Aktif/Selesai/Semua.
- Isian yang belum disimpan menjadi **draf**: tidak hilang saat pencarian, ganti tab, atau pindah halaman. Jumlah draf tampil di menu.
- Dua staf produksi mengisi order yang sama: kolom berbeda **digabung otomatis**, kolom yang sama **ditandai dan wajib dipilih**:

![Bentrok isian digabung per kolom](docs/images/bentrok.jpg)

### Kelola akun, penyimpanan, dan riwayat (superadmin)

![Kelola akun](docs/images/kelola-akun.jpg)

- Tambah, ubah, nonaktifkan, **hapus** akun, dan reset password satu orang (password sementara wajib diganti).
  Akun yang dihapus tetap tercatat namanya di order & riwayat, dan tidak dibuat ulang saat server restart.
- Ekspor semua order ke CSV, statistik penyimpanan, bersihkan foto arsip lama, dan padatkan database.
- Riwayat aktivitas seluruh aplikasi, bisa dimuat sampai data paling lama.

### Tampilan HP

![Tampilan HP](docs/images/tampilan-hp.jpg)

Responsif sampai lebar 320 px: sidebar di laptop, menu bawah di HP. Bisa dipakai dengan keyboard (Tab, Esc). Font tersimpan lokal (tanpa Google Fonts).

## Peran pengguna

| Peran | Kode peran di database | Bisa melakukan |
|---|---|---|
| Superadmin | `superadmin` | Semua menu + Kelola Akun, ekspor, perawatan database, riwayat seluruh aplikasi |
| Admin order | `halimah` | Membuat, mengubah, membatalkan, mengarsipkan order; folder; unduh kartu; ekspor CSV |
| Produksi | `production` | Input Produksi, tandai selesai, lihat & unduh kartu |

## Teknologi & struktur folder

- **Server:** Node.js 20+, Express 4, PostgreSQL 14+ (`pg`), sesi di database (`connect-pg-simple`), `helmet` (CSP ketat), `express-rate-limit`, `multer`, `bcryptjs`, `nodemailer`.
- **Tampilan:** HTML, CSS, dan JavaScript modul tanpa framework. `html2canvas` + `jsPDF` (dimuat saat dibutuhkan) untuk kartu A4.
- **Foto** disimpan di database (BYTEA), hanya bisa dibuka setelah masuk.

```text
laxmi-production/
├── server.js              # server Express: API, keamanan, sesi
├── lib/
│   ├── db.js              # koneksi & migrasi database
│   ├── mail.js            # pengiriman kode OTP lewat SMTP
│   └── validate.js        # validasi input & aturan password
├── db/migrations/         # perubahan struktur database (001, 002, ...), dijalankan otomatis
├── scripts/               # migrate, create-admin, reset-password, set-email, check-secrets
├── public/                # tampilan (index.html, css/, js/, fonts/, img/)
├── docs/images/           # tangkapan layar README (data fiktif)
├── .githooks/             # pemeriksaan otomatis sebelum commit & push
├── .github/               # GitHub Actions & Dependabot
├── seed.js                # akun demo untuk uji coba lokal saja
└── start-laxmi.bat        # jalankan di Windows dengan sekali klik
```

## Menjalankan di komputer sendiri

**Butuh:** Node.js 20 atau lebih baru, dan PostgreSQL 14 atau lebih baru.

```bash
# 1. Ambil kode
git clone https://github.com/<akun-anda>/laxmi-production.git
cd laxmi-production

# 2. Pasang library
npm install

# 3. Buat file konfigurasi dari contoh, lalu isi (lihat tabel di bawah)
cp .env.example .env          # Windows: copy .env.example .env

# 4. Buat database kosong (sekali saja)
createdb laxmi_production

# 5. Jalankan
npm start
```

Buka `http://localhost:3000`. Struktur database dibuat otomatis saat server menyala.

**Untuk uji coba tanpa email:** isi `OTP_MODE=log` di `.env`; kode OTP akan muncul di jendela terminal.
**Akun demo (hanya di komputer sendiri):** `npm run seed:demo` membuat akun `admin`, `order`, `produksi1`, `produksi2`
(password tampil di layar). Perintah ini ditolak di server production.

Di Windows cukup klik dua kali `start-laxmi.bat`: menyalakan database, menunggu server siap, lalu membuka browser.

## Pengaturan `.env`

| Variabel | Keterangan |
|---|---|
| `DATABASE_URL` | Alamat database PostgreSQL |
| `DATABASE_SSL` | `true` hanya jika database meminta SSL (Supabase, Neon). Lokal/cPanel: `false` |
| `SESSION_SECRET` | Teks acak minimal 32 karakter (bukan teks contoh). Buat dengan `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `COOKIE_SECURE` | `true` jika dibuka lewat `https://`; `false` jika lewat `http://` |
| `TRUST_PROXY` | `true` di cPanel/Railway/tunnel; **`false` di komputer sendiri atau jaringan kantor (LAN)** |
| `OTP_MODE` | `email` (wajib di production), `log` atau `off` (hanya uji coba di komputer sendiri) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Akun email pengirim kode OTP |
| `SUPERADMIN_*`, `HALIMAH_*`, `REZA_*`, `IKIM_*` | Akun awal (`_PASSWORD`, `_EMAIL`, `_NAME`), hanya dibuat jika belum ada. Email wajib; password wajib diganti saat masuk pertama |

File `.env` **tidak pernah** di-commit. Yang ada di repositori hanya `.env.example` dengan nilai kosong.

## Perintah

| Perintah | Kegunaan |
|---|---|
| `npm start` | Menyalakan server |
| `npm run dev` | Menyalakan server dan restart otomatis saat kode diubah |
| `npm run setup` | Menjalankan migrasi database saja |
| `npm run create-admin -- <username> <email> "Nama"` | Membuat superadmin baru (password sementara tampil di layar) |
| `npm run reset-password -- <username>` | Reset password satu akun |
| `npm run set-email -- <username> <email>` | Mengisi email satu akun dari server |
| `npm run seed:demo` | Akun demo, hanya untuk uji coba lokal |
| `npm run check:secrets` | Memeriksa tidak ada file rahasia / data pribadi sebelum push |
| `npm run hooks:install` | Memasang pemeriksaan otomatis sebelum setiap commit & push |

## Deploy online

- **cPanel (disarankan):** [DEPLOY-CPANEL.md](DEPLOY-CPANEL.md)
- **Railway:** [DEPLOY-RAILWAY.md](DEPLOY-RAILWAY.md)

Saat deploy, yang di-upload hanya kode. Password dan kunci diisi di pengaturan hosting (Environment variables), bukan di file.

## Keamanan & data pribadi

Ringkasan (detail di [SECURITY.md](SECURITY.md)):

- **Data customer & staf hanya ada di database server**, tidak pernah di repositori: nama, nomor HP, email, foto order, password (disimpan sebagai hash bcrypt), dan kode OTP (disimpan sebagai HMAC).
- Masuk dua langkah dengan OTP email, sesi di database, cookie `httpOnly`, perlindungan CSRF, batas percobaan masuk, dan CSP ketat.
- Hak akses diperiksa di server untuk setiap permintaan. Foto hanya bisa dibuka setelah masuk.
- Riwayat perubahan mencatat siapa mengubah apa dan kapan.
- File `.env`, backup database, ekspor CSV, foto `uploads/`, dan kartu hasil unduhan **diblokir** oleh `.gitignore`, pemeriksa `check:secrets`, hook commit/push, dan GitHub Actions.

## Bekerja dengan GitHub

Panduan langkah demi langkah (termasuk cara aman membuat repositori privat dan push pertama):
**[docs/PANDUAN-GITHUB.md](docs/PANDUAN-GITHUB.md)**

Ringkasnya:

```bash
npm install
npm run hooks:install     # sekali saja setelah clone
npm run check:secrets     # harus "lolos" sebelum push
git add .
git status                # pastikan tidak ada .env, .csv, .sql, uploads/
git commit -m "Pesan perubahan"
git push
```

Setiap push otomatis diperiksa GitHub Actions (tab **Actions**): file rahasia, sintaks, migrasi database, dan audit library.

## Jika ada masalah

| Gejala | Solusi |
|---|---|
| `Cannot find module '...'` | Jalankan `npm install` (biasanya setelah memperbarui kode) |
| `ECONNREFUSED` / "Database sedang bermasalah" | PostgreSQL belum menyala atau `DATABASE_URL` salah |
| Server berhenti dengan pesan `[CONFIG]` | Baca pesannya: biasanya SMTP belum diisi atau `SESSION_SECRET` lemah |
| Kode OTP tidak datang | Cek folder Spam dan pengaturan `SMTP_*`. Untuk uji coba lokal pakai `OTP_MODE=log` |
| "Akun belum punya email" | Staf: superadmin mengisi di Kelola Akun. Superadmin: `npm run set-email -- <username> <email>` |
| Masuk berhasil tapi kembali ke layar login | `COOKIE_SECURE=true` padahal dibuka lewat `http://` |
| Commit dibatalkan "DIBATALKAN: ditemukan file..." | Ada file rahasia yang ikut. Lihat [docs/PANDUAN-GITHUB.md](docs/PANDUAN-GITHUB.md#e-jika-commit-dibatalkan) |

## Riwayat versi & lisensi

- Perubahan per versi: [CHANGELOG.md](CHANGELOG.md)
- Lisensi: perangkat lunak privat milik Laxmi Tailors. Lihat [LICENSE](LICENSE).
