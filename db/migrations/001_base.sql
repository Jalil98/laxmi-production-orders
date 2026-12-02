CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  username VARCHAR(80) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('halimah','production','superadmin')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  order_no VARCHAR(60) UNIQUE NOT NULL,
  customer_name VARCHAR(180) NOT NULL,
  wearer_name VARCHAR(180) NOT NULL,
  garment_type VARCHAR(80) NOT NULL,
  delivery_date DATE NOT NULL,
  size VARCHAR(40) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  notes TEXT,
  status VARCHAR(40) NOT NULL DEFAULT 'incoming',
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_images (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  image_type VARCHAR(20) NOT NULL CHECK (image_type IN ('master','detail')),
  file_name TEXT NOT NULL,
  original_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_entries (
  id SERIAL PRIMARY KEY,
  order_id INTEGER UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  extra_1 TEXT,
  extra_2 TEXT,
  job_type VARCHAR(40) DEFAULT 'BARU',
  needs_fitting BOOLEAN DEFAULT FALSE,
  fitting_date DATE,
  followup_date DATE,
  urgent BOOLEAN DEFAULT FALSE,
  urgent_reason TEXT,
  updated_by INTEGER REFERENCES users(id),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_delivery ON orders(delivery_date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

-- Versi 1.1: jenis gambar 'sketch' (flat drawing / sketsa teknis) untuk kartu Production Order.
-- Aman dijalankan berulang kali lewat: npm run setup
-- (Aturan jenis gambar final ada di bagian versi 1.6 di bawah.)

-- Versi 1.2: nomor bon opsional (boleh kosong). Nomor yang diisi tetap harus unik.
ALTER TABLE orders ALTER COLUMN order_no DROP NOT NULL;

-- Versi 1.4: foto disimpan di database agar aman di hosting (Railway/Render) tanpa disk permanen.
-- Baris lama tanpa kolom data tetap dibaca dari folder uploads/.
ALTER TABLE order_images ADD COLUMN IF NOT EXISTS data BYTEA;
ALTER TABLE order_images ADD COLUMN IF NOT EXISTS mime_type VARCHAR(60);

-- Versi 1.6: thumbnail kecil untuk tampilan Order List.
ALTER TABLE order_images DROP CONSTRAINT IF EXISTS order_images_image_type_check;
ALTER TABLE order_images ADD CONSTRAINT order_images_image_type_check CHECK (image_type IN ('master','sketch','detail','thumb'));

-- Versi 1.8: folder untuk mengelompokkan order.
CREATE TABLE IF NOT EXISTS folders (
  id SERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  description VARCHAR(200) NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS folders_name_lower_idx ON folders (LOWER(name));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS orders_folder_idx ON orders (folder_id);
