// npm run seed:demo : akun demo HANYA untuk uji coba di laptop. Ditolak jika NODE_ENV=production.
require("dotenv").config();
const bcrypt = require("bcryptjs");
const { pool, migrate } = require("./lib/db");
(async () => {
  if (process.env.NODE_ENV === "production") throw new Error("Akun demo tidak boleh dibuat di server production.");
  await migrate();
  const users = [
    ["Admin (demo)", "admin", "Admin-demo-12345", "superadmin", "admin.demo@example.com"],
    ["Staf Order (demo)", "order", "Order-demo-123", "halimah", "order.demo@example.com"],
    ["Staf Produksi 1 (demo)", "produksi1", "Produksi1-demo-123", "production", "produksi1.demo@example.com"],
    ["Staf Produksi 2 (demo)", "produksi2", "Produksi2-demo-123", "production", "produksi2.demo@example.com"]
  ];
  for (const [name, username, password, role, email] of users) {
    const r = await pool.query("INSERT INTO users(name,username,password_hash,role,email) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [name, username, await bcrypt.hash(password, 12), role, email]);
    console.log(`- ${username}: ${r.rowCount ? `dibuat (password ${password})` : "sudah ada, tidak diubah"}`);
  }
  console.log("Akun demo siap. Kode OTP muncul di jendela server (OTP_MODE=log).");
  await pool.end();
})().catch(async (e) => {
  console.error("Gagal:", e.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
