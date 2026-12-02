// npm run setup : membuat/memperbarui tabel database. TIDAK membuat akun demo.
require("dotenv").config();
const { pool, migrate, dbErrorMessage } = require("../lib/db");
(async () => {
  const n = await migrate();
  console.log(n ? `Selesai: ${n} migrasi diterapkan.` : "Database sudah versi terbaru.");
  await pool.end();
})().catch(async (e) => {
  console.error("Gagal:", dbErrorMessage(e) || e.message, e.migration ? `(file ${e.migration})` : "");
  await pool.end().catch(() => {});
  process.exit(1);
});
