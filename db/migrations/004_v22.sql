-- Versi 2.2

-- 1) Akun yang dihapus: simpan nama pengguna aslinya, supaya akun bawaan dari .env tidak dibuat ulang saat server restart.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_username VARCHAR(80);
UPDATE users SET deleted_username = LOWER(regexp_replace(username, '^~hapus[0-9]+~', ''))
  WHERE deleted_at IS NOT NULL AND deleted_username IS NULL;
CREATE INDEX IF NOT EXISTS users_deleted_username_idx ON users (deleted_username) WHERE deleted_username IS NOT NULL;

-- 2) Nomor bon "-DUP<id>" dari migrasi 003 versi lama bisa lebih dari 40 karakter (batas form). Pendekkan.
UPDATE orders
  SET order_no = LEFT(regexp_replace(order_no, '-DUP[0-9]+$', ''), 40 - LENGTH('-DUP' || id)) || '-DUP' || id
  WHERE order_no ~ '-DUP[0-9]+$' AND LENGTH(order_no) > 40;

-- 3) Gambar kecil yang sudah diperiksa tidak diproses ulang.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS thumb_checked_at TIMESTAMPTZ;
