# Riwayat Versi

## 2.2.0
- Akun bawaan yang dihapus superadmin tidak dibuat ulang saat server restart.
- Simpan ulang setelah koneksi putus mengenali order yang sudah tersimpan (juga untuk order bernomor bon). Token baru setiap form Order Baru dibuka.
- Edit order bentrok digabung per kolom; kolom yang diubah dua orang wajib dipilih.
- Tanda "CATATAN TERPOTONG" selalu terlihat di layar, JPG, PDF, dan cetak; tombol Cetak ikut memberi peringatan.
- Draf Input Produksi tetap ada saat pindah halaman (jumlahnya tampil di menu); order selesai dikunci; draf order tidak aktif dibuang dengan pemberitahuan.
- Padatkan database memakai batas waktu kunci dan peringatan yang jelas.
- Timer coba-lagi di halaman masuk tidak mengganggu langkah OTP.
- Batas percobaan masuk dihitung per akun; nomor HP 08xx utuh di CSV; perbaikan thumbnail lebih aman; riwayat akun & folder menampilkan sebelum/sesudah.
- Repositori siap GitHub: pemeriksa rahasia (`npm run check:secrets`), hook commit/push, GitHub Actions, Dependabot.

## 2.1.0
- Masuk dengan email; OTP wajib di production (server tidak menyala tanpa SMTP); tanpa jalan pintas superadmin.
- Hapus akun (riwayat tetap mencatat nama).
- Penggabungan isian Input Produksi per kolom; draf tidak hilang saat pencarian/tab berganti.
- Catatan panjang tampil utuh di kartu A4; info produksi di Daftar Order.
- Migrasi aman untuk nomor bon kembar data lama; riwayat "dari ... menjadi ..."; padatkan database; tampilan HP 320 px.

## 2.0.0
- Masuk dua langkah (password + OTP email), kelola akun staf, reset password per orang.
- Order bisa diubah, ditandai selesai, dibatalkan, dipulihkan, diarsipkan, dihapus.
- Tampilan responsif (HP & tablet), cetak hanya kartu, font lokal, bahasa Indonesia.
- Migrasi database bertahap, server tidak crash saat database gangguan, kompres gzip.
- Riwayat perubahan, ekspor CSV, unduh banyak kartu jadi satu PDF.

## 1.8 dan sebelumnya
- Kartu Production Order A4 (JPG/PDF), folder produk dengan seret-lepas, kamera laptop & HP, kompres foto otomatis 200 KB.
