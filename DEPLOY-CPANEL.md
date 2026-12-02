# Deploy LAXMI Production ke cPanel

> Di panduan ini, `<akun>` adalah nama akun cPanel Anda (awalan nama database/user PostgreSQL, terlihat di
> halaman PostgreSQL Databases), dan `<domain-anda>` adalah domain Anda. Ganti sesuai hosting Anda.
> Jangan menulis nama akun, password, atau alamat server asli ke file yang di-push ke GitHub.

Hasil akhir: aplikasi online di `https://produksi.<domain-anda>`, database PostgreSQL di hosting yang sama,
kode OTP login dikirim dari email `produksi@<domain-anda>`.

Perkiraan waktu: 30 sampai 45 menit. Semua langkah lewat cPanel di browser.

> **Penting sebelum mulai**
> - Database lama `<akun>_laxmi` JANGAN dipakai atau diubah. Buat database baru khusus aplikasi ini.
> - File berikut JANGAN ikut di-upload: `.env`, `.env.backup-asli` (berisi kunci rahasia lama), `.env.*` lainnya,
>   folder `node_modules`, folder `uploads`.
> - `TRUST_PROXY=true` hanya untuk cPanel/Passenger (dan tunnel). Saat aplikasi dijalankan di jaringan kantor (LAN)
>   biasa lewat `http://IP-komputer:3000`, nilainya harus `false`.

---

## Langkah 1: Buat subdomain

1. cPanel > **Domains** > **Create A New Domain**.
2. Domain: `produksi.<domain-anda>`. Matikan centang "Share document root". Document root biarkan
   `produksi.<domain-anda>` (folder ini tidak dipakai untuk kode, hanya pelengkap).
3. Klik **Submit**.
4. cPanel > **SSL/TLS Status** > centang `produksi.<domain-anda>` > **Run AutoSSL**. Tunggu sampai gembok hijau.

## Langkah 2: Buat database PostgreSQL baru

1. cPanel > **PostgreSQL Databases**.
2. **Create New Database**: `produksi` (nama lengkapnya menjadi `<akun>_produksi`).
3. **Add New User**: misalnya `produksi` (menjadi `<akun>_produksi`), password acak panjang. Simpan password ini.
4. **Add User To Database**: pilih user dan database tadi, klik **Submit** (beri semua hak akses).

Alamat database nanti:
```
postgresql://<akun>_produksi:PASSWORD_DB@localhost:5432/<akun>_produksi
```
Jika password mengandung simbol seperti `@ : / # ?`, ganti simbol itu dengan kode URL (contoh `@` menjadi `%40`)
atau buat password yang hanya huruf dan angka.

## Langkah 3: Buat email pengirim OTP

1. cPanel > **Email Accounts** > **Create**.
2. Username: `produksi`, domain `<domain-anda>`, password acak panjang. Simpan password ini.
3. Klik **Connect Devices** pada akun tersebut, catat **Outgoing Server** (biasanya `mail.<domain-anda>`,
   port SMTP **465**, SSL).

## Langkah 4: Upload kode

1. Di laptop, siapkan folder aplikasi tanpa `node_modules`, `uploads`, `.env`, dan `.env.backup-asli`.
   Cara paling aman: pakai file zip rilis (`laxmi-production-v2.0.zip`) yang sudah bersih.
2. cPanel > **File Manager** > buka folder home (`/home/<akun>`), buat folder baru `laxmi-production`.
   Folder ini di LUAR `public_html` supaya kode tidak bisa diunduh orang.
3. Masuk ke folder itu, **Upload** file zip, lalu klik kanan > **Extract**. Pastikan `server.js` dan `package.json`
   berada langsung di `/home/<akun>/laxmi-production/`, bukan di subfolder.
4. Hapus file zip setelah diekstrak. Periksa sekali lagi: tidak boleh ada file `.env.backup-asli` di folder ini
   (aktifkan **Settings > Show Hidden Files** di File Manager untuk melihat file berawalan titik).

## Langkah 5: Buat aplikasi Node.js

1. cPanel > **Setup Node.js App** > **Create Application**.
2. Isi:
   - **Node.js version**: 20 atau lebih baru (pilih yang tertinggi).
   - **Application mode**: Production.
   - **Application root**: `laxmi-production`
   - **Application URL**: `produksi.<domain-anda>`
   - **Application startup file**: `server.js`
3. Bagian **Environment variables**, tambahkan:

| Nama | Nilai |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | alamat dari Langkah 2 |
| `DATABASE_SSL` | `false` |
| `DB_POOL_MAX` | `5` |
| `SESSION_SECRET` | teks acak minimal 32 karakter (buat baru, jangan pakai yang lama) |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `true` |
| `OTP_MODE` | `email` |
| `SMTP_HOST` | `mail.<domain-anda>` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | `produksi@<domain-anda>` |
| `SMTP_PASS` | password email dari Langkah 3 |
| `MAIL_FROM` | `LAXMI Produksi <produksi@<domain-anda>>` |
| `SUPERADMIN_USERNAME` | misalnya `admin` |
| `SUPERADMIN_NAME` | `Nurdin` |
| `SUPERADMIN_EMAIL` | email Anda |
| `SUPERADMIN_PASSWORD` | password awal Anda (minimal 10 karakter, huruf besar, huruf kecil, angka; tidak memuat nama pengguna). Wajib diganti saat masuk pertama |
| `HALIMAH_EMAIL`, `HALIMAH_PASSWORD` | email dan password awal Halimah |
| `REZA_EMAIL`, `REZA_PASSWORD` | email dan password awal Reza |
| `IKIM_EMAIL`, `IKIM_PASSWORD` | email dan password awal Ikim |

   Jangan isi `PORT`; Passenger mengaturnya sendiri.
   Semua `*_EMAIL` wajib diisi: akun tanpa email tidak dibuat, karena kode masuk dikirim ke email.
   Jika SMTP belum diisi atau `SESSION_SECRET` masih lemah, aplikasi sengaja **tidak mau menyala** (lihat log, Langkah 8).
   Akun hanya dibuat jika belum ada. Setelah semua orang login dan mengganti password, variabel `*_PASSWORD`
   boleh dihapus dari daftar ini.

   Cara membuat `SESSION_SECRET`: buka situs pembuat password acak, pilih 64 karakter huruf dan angka.

4. Klik **Create**.
5. Klik **Run NPM Install**, tunggu selesai (1 sampai 3 menit).
6. Klik **Restart**.

Database dibuat dan diperbarui otomatis saat aplikasi menyala (tidak perlu menjalankan perintah apa pun).

## Langkah 6: Cek

1. Buka `https://produksi.<domain-anda>/api/health`. Harus tampil `{"ok":true}`.
   - Jika tampil pesan database belum siap, cek kembali `DATABASE_URL` lalu **Restart**.
   - Jika halaman tidak terbuka sama sekali, buka log (Langkah 8) dan cari baris `[CONFIG]`.
   - Jika data dipindah dari laptop dan ada nomor bon kembar (misalnya `LX-001` dan `lx-001`), nomor kedua otomatis
     diberi akhiran `-DUP<nomor>` saat pembaruan database. Cari di Riwayat aktivitas: "Nomor bon kembar dari data lama", lalu perbaiki.
2. Buka `https://produksi.<domain-anda>`, login dengan akun superadmin. Kode 6 angka masuk ke email.
   Jika email tidak datang dalam 1 menit, cek folder Spam, lalu cek log (Langkah 8).
3. Menu **Kelola Akun**: pastikan semua staf punya email. Staf tanpa email tidak bisa login.

## Langkah 7: Uji fitur yang sering diblokir firewall hosting (ModSecurity)

Beberapa hosting memblokir permintaan tertentu. Aplikasi ini sudah memakai POST untuk semua perubahan data,
tetapi tetap uji sekali:

1. Buat order baru dengan foto, lalu **Ubah order**.
2. Isi **Input Produksi** lalu **Simpan data produksi**.
3. Buat folder, ubah nama folder, pindahkan order, hapus folder.
4. Batalkan lalu pulihkan satu order.

Jika ada yang gagal dengan pesan "Forbidden" atau halaman error 403/406: cPanel > **ModSecurity**, lihat log
untuk domain `produksi.<domain-anda>`, lalu minta support hosting Anda menonaktifkan aturan yang memblokir
(sebutkan ID aturannya), atau matikan ModSecurity khusus subdomain ini.

## Langkah 8: Melihat log dan restart

- Log aplikasi: File Manager > `laxmi-production/stderr.log` (atau sesuai yang ditampilkan di Setup Node.js App).
- Setelah mengubah variabel atau mengganti file kode: **Setup Node.js App** > **Restart**.

## Langkah 9: Backup

- Otomatis: aktifkan backup harian di hosting (JetBackup jika tersedia) dan pastikan database PostgreSQL ikut.
- Manual: cPanel > **Backup** > **Download a PostgreSQL Database Backup** > `<akun>_produksi`. Lakukan
  minimal seminggu sekali dan simpan di Google Drive.
- Data CSV (tanpa foto): menu **Kelola Akun** > **Ekspor semua order (CSV)**.
- Hemat kuota disk: menu **Kelola Akun** > **Hapus foto detail** (order yang diarsipkan lebih dari sekian hari) (gambar master dan thumbnail tetap),
  lalu **Padatkan database** agar ukurannya benar-benar turun. Lakukan pemadatan di luar jam kerja: selama prosesnya, semua staf tidak bisa membuka atau menyimpan order.
- Menghapus akun bawaan (Halimah/Reza/Ikim/superadmin awal): akun tidak akan dibuat ulang saat restart, tetapi sebaiknya hapus juga variabel `*_PASSWORD`-nya di Setup Node.js App.

## Memperbarui aplikasi ke versi baru

1. Unduh zip versi baru, upload ke `laxmi-production`, ekstrak dan timpa file lama.
   File `.env` tidak ada di cPanel (semua variabel ada di Setup Node.js App), jadi aman ditimpa.
2. **Run NPM Install**, lalu **Restart**.
3. Buka `/api/health` untuk memastikan `{"ok":true}`.

## Lupa password

- Staf: superadmin membuka **Kelola Akun** > **Reset password**. Password sementara tampil sekali, staf wajib
  menggantinya saat login.
- Superadmin belum punya email (tidak bisa menerima kode masuk): jalankan di Terminal seperti di bawah, ganti
  perintah terakhir dengan `npm run set-email -- admin email-anda@domain.com`.
- Superadmin lupa password: cPanel > **Terminal** (atau SSH), lalu:
  ```
  source /home/<akun>/nodevenv/laxmi-production/20/bin/activate && cd ~/laxmi-production
  DATABASE_URL='alamat-database-dari-langkah-2' npm run reset-password -- admin
  ```
  (Perintah `source ...` bisa disalin dari bagian atas halaman Setup Node.js App. Password sementara tampil di
  layar dan wajib diganti saat login.)
