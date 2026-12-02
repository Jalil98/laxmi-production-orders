# Catatan Keamanan - LAXMI Production v2.2

Tanggal audit: 18 November 2026. Lapisan keamanan v1.8 dan v2.0 tetap berlaku.

## Baru di v2.1

- OTP tidak bisa mati diam-diam: di production server menolak menyala jika `OTP_MODE` bukan `email` atau SMTP belum diisi.
  Jika email gagal dikirim, login ditolak (tidak pernah jatuh ke mode tanpa OTP).
- Tidak ada lagi jalan pintas superadmin tanpa email. Email tidak bisa dikosongkan dari menu admin maupun server.
- `SESSION_SECRET` ditolak jika berupa teks contoh/placeholder atau variasi karakternya kurang dari 16.
- Password superadmin dari `.env` dicek kekuatannya dan wajib diganti saat masuk pertama.
- Hapus akun: akun tidak bisa masuk, sesi & kode OTP-nya dihapus, superadmin terakhir dan akun sendiri tidak bisa dihapus.
- Alamat yang tidak dikenal dibalas 404; file `.env*` tidak pernah bisa diunduh.

## Lapisan keamanan

| Area | Perlindungan |
|---|---|
| Login | Nama pengguna atau email + password (bcrypt cost 12) + kode OTP 6 angka lewat email. OTP disimpan sebagai HMAC (bukan teks asli), berlaku 10 menit, maks. 5 percobaan, kirim ulang paling cepat 60 detik |
| Batas percobaan | Login: 8 gagal per IP+username, 30 per IP (15 menit). OTP: 15 percobaan, 6 kirim ulang per 15 menit |
| Sesi | Disimpan di PostgreSQL, cookie `httpOnly` + `SameSite`, dibuat ulang saat login, habis setelah 8 jam tidak dipakai. Belum memasukkan OTP = belum login |
| Akun | Akun nonaktif langsung tidak bisa memakai sesi yang masih terbuka. Reset password menghapus semua sesi akun itu. Password sementara wajib diganti sebelum aplikasi bisa dipakai |
| Superadmin | Tidak bisa menonaktifkan atau menurunkan perannya sendiri; minimal selalu ada satu superadmin aktif |
| Hak akses | Diperiksa di server untuk setiap permintaan: Halimah (order), produksi (data produksi), superadmin (semua + akun) |
| CSRF | Perubahan data dari situs lain ditolak (cek Origin) |
| Input | Batas panjang setiap kolom, format tanggal/HP/email, tanggal kirim tidak boleh lampau, jenis file dicek dari isi file, maks. 200 KB per foto |
| Data bersamaan | Nomor versi order: penyimpanan yang bertabrakan ditolak (409), tidak menimpa diam-diam |
| Jejak | Riwayat perubahan (audit log) untuk login, akun, order, produksi, folder |
| Ekspor CSV | Aman dari formula injection saat dibuka di Excel |
| Header | CSP ketat (tanpa skrip/font dari luar), `X-Frame-Options`, `nosniff`, `Referrer-Policy` |
| File server | Hanya folder `public` yang bisa dibuka. Alamat lain (misalnya `/.env`, `/server.js`) dibalas 404 |
| Firewall hosting | Semua perubahan data memakai POST, sehingga tidak diblokir ModSecurity yang menolak PUT/PATCH/DELETE |

## Hasil uji (17-18 Nov 2026)

- Akses `/api/orders`, `/api/images/1`, `/api/users` tanpa login: 401.
- Login dari situs lain: 403.
- Password benar tanpa OTP lalu memanggil API: 401.
- OTP salah 5 kali: dikunci, harus kirim ulang kode.
- `/.env`, `/.env.backup-asli`, `/server.js`: 404.
- Dua pengguna menyimpan order yang sama: yang kedua mendapat peringatan, isiannya tetap ada.
- `npm audit`: 0 kerentanan.

## Wajib saat online

1. File `.env`, `.env.backup-asli`, dan `.env.*` lain JANGAN di-upload ke hosting atau GitHub.
   Kunci di `.env.backup-asli` sudah dianggap bocor: jangan dipakai lagi, buat `SESSION_SECRET` baru untuk server.
2. `TRUST_PROXY=true` hanya di cPanel/Passenger, Railway, atau tunnel. Di LAN biasa (`http://IP:3000`) wajib `false`,
   karena jika `true` alamat IP bisa dipalsukan untuk mengakali batas percobaan login.
3. HTTPS aktif dan `COOKIE_SECURE=true`.
4. `OTP_MODE=email` (jangan `log` atau `off` di server online).
5. Setiap staf punya email sendiri yang aktif.
6. Backup database rutin (lihat DEPLOY-CPANEL.md Langkah 9).
7. Jalankan `npm audit` setiap beberapa bulan.

## Data pribadi & GitHub

- Data customer (nama, nomor HP, foto order) dan data staf (nama, email, password hash) **hanya** disimpan di database server.
- Repositori hanya berisi kode, dokumentasi, dan tangkapan layar dari **data fiktif**.
- Pengaman berlapis mencegah file rahasia ikut ter-push: `.gitignore`, `npm run check:secrets`, hook `pre-commit` & `pre-push`
  (`npm run hooks:install`), dan GitHub Actions. Panduan lengkap: [docs/PANDUAN-GITHUB.md](docs/PANDUAN-GITHUB.md).
- Pakai repositori **Private**, aktifkan two-factor authentication, secret scanning, dan push protection di GitHub.

## Melaporkan masalah keamanan

Jangan membuka Issue publik untuk celah keamanan. Laporkan langsung ke pengelola aplikasi (superadmin / tim digital
Laxmi Tailors) lewat jalur internal, sertakan langkah untuk mengulang masalahnya. Jika sebuah password atau kunci
diduga bocor, segera ganti di pengaturan server, lalu laporkan.

