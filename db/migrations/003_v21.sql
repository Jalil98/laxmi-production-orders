-- Versi 2.1

-- 1) Nomor bon: rapikan spasi, lalu bereskan nomor kembar dari data lama sebelum index unik dibuat.
--    Order paling lama tetap memakai nomornya; order lain dengan nomor yang sama (beda huruf besar/kecil
--    atau beda spasi) diberi akhiran "-DUP<id>" dan dicatat di riwayat perubahan, supaya bisa dicek manual.
DROP INDEX IF EXISTS orders_order_no_active_idx;
UPDATE orders SET order_no = NULLIF(TRIM(order_no), '') WHERE order_no IS NOT NULL AND (order_no <> TRIM(order_no) OR TRIM(order_no) = '');

WITH ranked AS (
  SELECT id, order_no,
    ROW_NUMBER() OVER (PARTITION BY LOWER(TRIM(order_no)) ORDER BY created_at, id) AS rn
  FROM orders
  WHERE order_no IS NOT NULL AND status <> 'cancelled'
), renamed AS (
  UPDATE orders o
  SET order_no = LEFT(r.order_no, 40 - LENGTH('-DUP' || o.id)) || '-DUP' || o.id
  FROM ranked r
  WHERE o.id = r.id AND r.rn > 1
  RETURNING o.id, r.order_no AS old_no, o.order_no AS new_no
)
INSERT INTO audit_log(user_id, username, action, entity, entity_id, summary, details)
SELECT NULL, 'sistem', 'order_update', 'order', id,
  'Nomor bon kembar dari data lama diubah: ' || old_no || ' menjadi ' || new_no || '. Mohon cek dan perbaiki.',
  json_build_object('before', json_build_object('order_no', old_no), 'after', json_build_object('order_no', new_no))::jsonb
FROM renamed;

CREATE UNIQUE INDEX IF NOT EXISTS orders_order_no_uniq_idx ON orders (LOWER(TRIM(order_no)))
  WHERE order_no IS NOT NULL AND status <> 'cancelled';

-- 2) Hapus akun: akun dihapus secara "lunak" supaya order & riwayat tetap mencatat namanya.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 3) Anti simpan ganda: token dari browser, supaya order yang sudah tersimpan tidak dibuat dua kali
--    jika koneksi putus tepat setelah disimpan lalu staf menekan Simpan lagi.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_token VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS orders_client_token_idx ON orders (client_token) WHERE client_token IS NOT NULL;

-- 4) Pencarian riwayat lebih cepat untuk halaman berikutnya.
CREATE INDEX IF NOT EXISTS audit_id_desc_idx ON audit_log (id DESC);
