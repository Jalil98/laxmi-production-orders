// npm run reset-password -- <username>
// Reset password SATU akun saja ke password sementara (wajib diganti saat login berikutnya).
// Untuk sehari-hari, pakai menu Kelola Akun di aplikasi (login sebagai superadmin).
require("dotenv").config();
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { pool, migrate, dbErrorMessage } = require("../lib/db");
const username = (process.argv[2] || "").toLowerCase();
(async () => {
  if (!username) throw new Error("Pakai: npm run reset-password -- <username>");
  await migrate({ log: () => {} }); // pastikan struktur database terbaru (kolom deleted_at, dll.)
  const pw = "Lx" + crypto.randomBytes(6).toString("base64url").replace(/[^A-Za-z0-9]/g, "x") + crypto.randomInt(10, 99);
  const r = await pool.query("UPDATE users SET password_hash=$1, must_change_password=TRUE, active=TRUE WHERE LOWER(username)=$2 AND deleted_at IS NULL RETURNING id",
    [await bcrypt.hash(pw, 12), username]);
  if (!r.rowCount) throw new Error(`Akun "${username}" tidak ditemukan.`);
  await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id' = $1", [String(r.rows[0].id)]).catch(() => {});
  console.log(`Password "${username}" direset.\nPassword sementara: ${pw}\nWajib diganti saat masuk berikutnya.`);
  await pool.end();
})().catch(async (e) => {
  console.error("Gagal:", dbErrorMessage(e) || e.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
