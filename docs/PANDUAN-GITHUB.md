# Panduan GitHub: menyimpan kode dengan aman

Panduan ini untuk menaruh kode LAXMI Production di GitHub **tanpa** membocorkan password, data customer, atau data staf.

## Aturan utama

1. **Repositori harus Private.** Kode ini aplikasi internal; jangan dibuat Public.
2. **Yang boleh di-push hanya kode dan dokumentasi.** Tidak boleh: `.env`, `.env.backup-asli`, backup database (`.sql`, `.dump`),
   ekspor CSV/Excel, folder `uploads/`, kartu Production Order hasil unduhan, kunci SSH, atau tangkapan layar berisi data asli.
3. **Password & kunci diisi di server** (Setup Node.js App di cPanel, atau Variables di Railway), bukan di file.
4. **Jika ada password yang sempat ter-push, anggap sudah bocor:** segera ganti password/kunci itu. Menghapus file di commit
   berikutnya TIDAK cukup, karena riwayat git tetap menyimpannya.

Semua aturan ini dijaga otomatis oleh empat lapis pengaman:

| Lapis | Kapan berjalan | Fungsi |
|---|---|---|
| `.gitignore` | Saat `git add` | File rahasia & data asli tidak ikut ditambahkan |
| Hook `pre-commit` | Saat `git commit` | Commit dibatalkan jika ada file/isi rahasia |
| Hook `pre-push` | Saat `git push` | Pemeriksaan terakhir sebelum kode naik ke GitHub |
| GitHub Actions | Setelah push | Pemeriksaan yang sama di server GitHub, plus uji migrasi & audit library |

## A. Persiapan sekali saja

### 1. Pasang Git

- Windows: unduh dari <https://git-scm.com/download/win>, pasang dengan pilihan bawaan.
- Cek: buka terminal, ketik `git --version`.

Atur nama dan email untuk commit. Pakai **email privat dari GitHub** supaya email pribadi tidak tercatat di riwayat publik:
buka GitHub > Settings > Emails, centang **Keep my email addresses private**, salin alamat `...@users.noreply.github.com`.

```bash
git config --global user.name "Nama Anda"
git config --global user.email "12345678+akun-anda@users.noreply.github.com"
```

### 2. Aktifkan keamanan akun GitHub

- **Two-factor authentication** (Settings > Password and authentication).
- Settings > Emails: centang **Block command line pushes that expose my email**.

### 3. Buat repositori Private

1. GitHub > tombol **New** (repositori baru).
2. Nama: `laxmi-production`. Pilih **Private**.
3. **Jangan** centang "Add a README", ".gitignore", atau "license" (sudah ada di zip).
4. Klik **Create repository**.

### 4. Aktifkan perlindungan rahasia di repositori

Di halaman repositori > **Settings** > **Code security** (atau "Advanced Security"):

- **Secret scanning**: Enable.
- **Push protection**: Enable (GitHub menolak push yang berisi token/kunci yang dikenali).
- **Dependabot alerts** dan **Dependabot security updates**: Enable.

> Beberapa fitur ini untuk repositori private butuh paket GitHub tertentu. Jika tidak tersedia, lapis pengaman di zip
> (hook + `check:secrets` + Actions) tetap berjalan.

## B. Push pertama

Ekstrak zip, lalu buka terminal **di dalam folder** `laxmi-production` (folder yang berisi `package.json`).

```bash
# 1. Pasang library (dibutuhkan pemeriksa & hook)
npm install

# 2. Mulai git & pasang hook pengaman
git init
git branch -M main
npm run hooks:install

# 3. Periksa: harus muncul "Pemeriksaan keamanan lolos"
npm run check:secrets

# 4. Tambahkan file, lalu LIHAT daftar file yang akan di-commit
git add .
git status
```

Pastikan daftar di `git status` **tidak** memuat `.env`, `.env.backup-asli`, `node_modules/`, `uploads/`, file `.csv`, `.sql`
(selain `db/migrations/`), atau `.pem`. Jika ada, lihat [Jika file rahasia terlanjur ditambahkan](#jika-file-rahasia-terlanjur-ditambahkan).

```bash
# 5. Commit & push
git commit -m "LAXMI Production v2.2"
git remote add origin https://github.com/<akun-anda>/laxmi-production.git
git push -u origin main
```

Saat diminta login, gunakan **GitHub Desktop**, **Git Credential Manager** (otomatis di Git for Windows), atau
**Personal access token**. Jangan menulis token di file atau di alamat remote.

Buka tab **Actions** di GitHub: pemeriksaan "Pemeriksaan" harus berwarna hijau.

## C. Pekerjaan sehari-hari

```bash
git pull                          # ambil perubahan terbaru dulu
# ... ubah kode ...
npm run check:secrets
git add .
git status                        # selalu lihat dulu apa yang akan di-commit
git commit -m "Perbaiki tampilan kartu A4"
git push
```

Untuk perubahan besar, sebaiknya pakai cabang (branch) lalu Pull Request:

```bash
git checkout -b perbaikan-kartu
# ... ubah, commit ...
git push -u origin perbaikan-kartu
# lalu buka GitHub > Compare & pull request
```

Disarankan juga mengaktifkan **branch protection** untuk `main` (Settings > Branches): wajibkan Pull Request dan
pemeriksaan "Pemeriksaan" lolos sebelum merge.

## D. Tangkapan layar & data pribadi

- Tangkapan layar untuk dokumentasi **hanya** dari data contoh (akun demo, nama fiktif, nomor HP berisi `0000`,
  email `@example.com`). Jangan memotret layar yang berisi order customer asli.
- Jangan menaruh nama, nomor HP, atau email customer/staf asli di Issue, Pull Request, atau pesan commit.
  Sebut nomor order (misalnya "order #152") saja.
- Hasil unduhan kartu (`Production-Order-*.jpg/pdf`) dan ekspor CSV berisi data customer: simpan di luar folder proyek.

## E. Jika commit dibatalkan

Pesan `DIBATALKAN: ditemukan file/isi yang tidak boleh masuk GitHub` berarti pengaman bekerja. Baca daftar file di pesannya:

| Pesan | Yang perlu dilakukan |
|---|---|
| `file .env ...` / `salinan .env ...` | `git rm --cached .env` (atau nama filenya). File tetap ada di komputer, hanya tidak ikut di-commit |
| `ekspor data ...` / `backup/dump database ...` | Pindahkan file itu ke luar folder proyek, lalu `git rm --cached <file>` |
| `nilai rahasia .env tertulis di file` | Hapus password/kunci dari file tersebut; isi di `.env` atau pengaturan hosting saja |
| `alamat database lengkap dengan password` | Ganti dengan contoh, misalnya `postgresql://user:PASSWORD@localhost:5432/nama_db` |

Peringatan `PERHATIAN (cek manual)` tentang nomor HP/email tidak membatalkan commit, tetapi periksa apakah itu data asli.

### Jika file rahasia terlanjur ditambahkan

Belum di-commit:

```bash
git rm --cached .env
git status
```

Sudah di-commit tetapi **belum** di-push:

```bash
git rm --cached .env
git commit --amend --no-edit
```

Sudah **ter-push** ke GitHub:

1. **Segera ganti** semua password/kunci yang ada di file itu: `SESSION_SECRET`, password database, `SMTP_PASS`,
   password akun di `*_PASSWORD`. Ini langkah paling penting.
2. Hapus file dari riwayat git dengan `git filter-repo` (<https://github.com/newren/git-filter-repo>), lalu `git push --force`.
3. Hubungi GitHub Support untuk membersihkan salinan cache jika repositori pernah publik.

## F. Daftar periksa sebelum push

- [ ] Repositori berstatus **Private**
- [ ] `npm run check:secrets` lolos
- [ ] `git status` tidak memuat `.env*`, `node_modules/`, `uploads/`, `.csv`, `.sql` (selain migrasi), `.pem`
- [ ] Tidak ada password/kunci di kode, dokumentasi, atau pesan commit
- [ ] Tangkapan layar hanya berisi data fiktif
- [ ] Tab Actions hijau setelah push
