# Deploy LAXMI Production ke Railway

Hasil akhir: aplikasi online 24 jam dengan alamat seperti `https://laxmi-production.up.railway.app`,
database PostgreSQL online, dan foto order tersimpan aman di database.

Yang dibutuhkan:
- Akun GitHub (gratis)
- Akun Railway (railway.com), masuk dengan akun GitHub. Railway meminta kartu kredit/debit untuk paket berbayar.

---

## Langkah 1: Upload kode ke GitHub

1. Buka github.com, klik **New repository**.
2. Nama: `laxmi-production`, pilih **Private**, klik **Create repository**.
3. Di halaman repo yang masih kosong, klik link **uploading an existing file**.
4. Buka folder `laxmi-production` di laptop, pilih **semua isinya** lalu seret ke halaman GitHub.
   - JANGAN ikut upload: folder `node_modules`, folder `uploads`, file `.env`, `.env.backup-asli`, dan file `.env.*` lain.
   - Pastikan `package.json` dan `server.js` berada langsung di halaman utama repo, bukan di dalam subfolder.
5. Klik **Commit changes**.

## Langkah 2: Buat project di Railway

1. Buka railway.com, klik **New Project** lalu **Deploy from GitHub repo**.
2. Pilih repo `laxmi-production`. Railway mulai membangun aplikasi (deploy pertama boleh gagal, karena database belum ada).

## Langkah 3: Tambah database PostgreSQL

1. Di halaman project, klik **+ Create** (atau **+ New**), pilih **Database**, lalu **PostgreSQL**.
2. Tunggu sampai service Postgres berstatus aktif.

## Langkah 4: Isi Variables aplikasi

Klik service aplikasi (`laxmi-production`), buka tab **Variables**, lalu tambahkan satu per satu:

| Nama | Nilai |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (ketik persis, Railway akan menghubungkan ke database otomatis) |
| `DATABASE_SSL` | `false` |
| `SESSION_SECRET` | teks acak panjang, minimal 32 karakter (wajib, server tidak mau jalan jika kurang) |
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `true` |
| `OTP_MODE` | `email` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | akun email pengirim OTP (lihat DEPLOY-CPANEL.md Langkah 3) |
| `SUPERADMIN_USERNAME`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | akun superadmin awal |
| `HALIMAH_EMAIL`, `HALIMAH_PASSWORD` | email dan password awal Halimah |
| `REZA_EMAIL`, `REZA_PASSWORD` | email dan password awal Reza |
| `IKIM_EMAIL`, `IKIM_PASSWORD` | email dan password awal Ikim |

Catatan:
- Jangan isi `PORT`. Railway mengaturnya sendiri.
- `DATABASE_SSL=false` karena aplikasi dan database terhubung lewat jaringan internal Railway.
- Password akun hanya dipakai saat database masih kosong. Setelah akun dibuat, mengubah variabel ini tidak mengganti password.

## Langkah 5: Buat alamat website

1. Masih di service aplikasi, buka tab **Settings**, bagian **Networking**.
2. Klik **Generate Domain**. Railway memberi alamat `https://....up.railway.app`.

## Langkah 6: Deploy ulang dan cek

1. Buka tab **Deployments**, klik **Redeploy** pada deploy terakhir (atau tunggu deploy otomatis setelah variabel disimpan).
2. Buka tab **Logs**. Deploy berhasil jika muncul:
   ```
   [DB] Siap. Mode OTP: email
   ```
3. Buka alamat dari Langkah 5, login dengan akun superadmin. Kode OTP dikirim ke email.
4. Cek cepat: buka `https://alamat-anda/api/health`, hasilnya harus `{"ok":true}`.

---

## Update aplikasi di kemudian hari

Upload file yang berubah ke repo GitHub yang sama (Add file, Upload files, Commit).
Railway otomatis deploy ulang. Struktur database diperbarui otomatis, data tidak hilang.

## Jika ada masalah

| Gejala | Solusi |
|---|---|
| Log: `PostgreSQL tidak berjalan atau alamat/port salah` | Cek `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` dan service Postgres aktif |
| Log: `Pengaturan SSL database tidak cocok` | Ubah `DATABASE_SSL` ke `true`, redeploy |
| Login berhasil tapi langsung kembali ke halaman login | Pastikan `COOKIE_SECURE=true` dan `TRUST_PROXY=true`, dan buka alamat dengan `https://` |
| Tidak bisa login karena belum ada akun | Isi `SUPERADMIN_*` di Variables, redeploy |
| Kode OTP tidak datang | Cek `SMTP_*` dan folder Spam |
| Build gagal: `Cannot find module` | `package.json` harus berada di halaman utama repo, bukan di subfolder |

Data order di laptop tidak ikut pindah. Versi online dimulai dengan database kosong.
