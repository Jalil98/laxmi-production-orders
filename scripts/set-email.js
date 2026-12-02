// npm run set-email -- <username> <email>
// Mengisi/mengganti email satu akun dari server (misalnya superadmin yang belum punya email,
// sehingga belum bisa menerima kode masuk). Untuk staf, cukup lewat menu Kelola Akun.
require("dotenv").config();
const { pool, migrate, dbErrorMessage } = require("../lib/db");
const [username, email] = process.argv.slice(2);
(async () => {
  if (!username || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    throw new Error("Pakai: npm run set-email -- <username> <email>");
  }
  await migrate({ log: () => {} });
  const r = await pool.query("UPDATE users SET email=$1, updated_at=NOW() WHERE LOWER(username)=$2 AND deleted_at IS NULL RETURNING username",
    [email.trim().toLowerCase(), username.trim().toLowerCase()]);
  if (!r.rowCount) throw new Error(`Akun "${username}" tidak ditemukan.`);
  console.log(`Email akun "${r.rows[0].username}" sekarang: ${email.trim().toLowerCase()}`);
  await pool.end();
})().catch(async (e) => {
  console.error("Gagal:", e.code === "23505" ? "Email ini sudah dipakai akun lain." : dbErrorMessage(e) || e.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
