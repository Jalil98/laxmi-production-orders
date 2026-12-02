// npm run create-admin -- <username> <email> ["Nama Lengkap"]
// Membuat akun superadmin baru dengan password sementara (wajib diganti saat login pertama).
require("dotenv").config();
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { pool, migrate, dbErrorMessage } = require("../lib/db");
const [username, email, name] = process.argv.slice(2);
(async () => {
  if (!username || !/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error("Pakai: npm run create-admin -- <username> <email> \"Nama\"");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Email wajib diisi (kode masuk dikirim ke email). Pakai: npm run create-admin -- <username> <email> \"Nama\"");
  await migrate({ log: () => {} });
  const pw = "Lx" + crypto.randomBytes(6).toString("base64url").replace(/[^A-Za-z0-9]/g, "x") + crypto.randomInt(10, 99);
  const r = await pool.query(`INSERT INTO users(name, username, email, role, password_hash, must_change_password)
    VALUES($1,$2,$3,'superadmin',$4,TRUE) ON CONFLICT DO NOTHING RETURNING id`, [name || "Admin", username.toLowerCase(), email.toLowerCase(), await bcrypt.hash(pw, 12)]);
  if (!r.rowCount) throw new Error("Username atau email sudah dipakai.");
  console.log(`Superadmin "${username}" dibuat.\nPassword sementara: ${pw}\nWajib diganti saat login pertama.`);
  await pool.end();
})().catch(async (e) => {
  console.error("Gagal:", dbErrorMessage(e) || e.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
