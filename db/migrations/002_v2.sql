-- Versi 2.0
-- Akun: email untuk OTP, status aktif, wajib ganti password, login terakhir.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email)) WHERE email IS NOT NULL;

-- Kode OTP login (disimpan dalam bentuk hash, berlaku 10 menit).
CREATE TABLE IF NOT EXISTS login_otps (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS login_otps_user_idx ON login_otps (user_id, created_at DESC);

-- Order: nomor HP, versi (anti saling timpa), selesai, batal, arsip, pengubah terakhir.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_by INTEGER REFERENCES users(id);
UPDATE orders SET status = 'incoming' WHERE status NOT IN ('incoming','in_production','completed','cancelled');
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('incoming','in_production','completed','cancelled'));

-- Nomor bon: tidak peka huruf besar/kecil, dan order yang dibatalkan melepas nomornya.
-- Index unik baru dibuat di migrasi 003, SETELAH nomor bon kembar dari data lama dirapikan.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_no_key;
DROP INDEX IF EXISTS orders_order_no_key;
UPDATE orders SET order_no = NULL WHERE order_no IS NOT NULL AND TRIM(order_no) = '';

-- Performa.
CREATE INDEX IF NOT EXISTS order_images_order_idx ON order_images (order_id, image_type);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, archived_at);
CREATE INDEX IF NOT EXISTS orders_delivery_idx ON orders (delivery_date);

-- Riwayat perubahan (siapa mengubah apa, kapan).
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username VARCHAR(80),
  action VARCHAR(40) NOT NULL,
  entity VARCHAR(20) NOT NULL,
  entity_id INTEGER,
  summary VARCHAR(300) NOT NULL DEFAULT '',
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_entity_idx ON audit_log (entity, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_log (created_at DESC);
