// Koneksi database dan migrasi bertahap.
// Migrasi hanya menjalankan file baru di db/migrations (dicatat di tabel schema_migrations),
// jadi server cepat menyala dan tidak menyusun ulang tabel setiap kali dibuka.
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const isTrue = (v) => ["1", "true", "yes", "on"].includes(String(v || "").toLowerCase());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isTrue(process.env.DATABASE_SSL) ? { rejectUnauthorized: false } : false,
  max: Number(process.env.DB_POOL_MAX) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
pool.on("error", (e) => console.error("[DB] Koneksi idle error:", e.message));

const state = { ready: false, error: null };

function dbErrorMessage(e) {
  if (!e) return null;
  if (e.code === "42P01") return "Tabel database belum dibuat. Jalankan: npm run setup";
  if (e.code === "28P01") return "Password database salah. Periksa DATABASE_URL di .env";
  if (e.code === "3D000") return "Database tidak ditemukan. Buat database sesuai DATABASE_URL.";
  if (e.code === "ECONNREFUSED" || e.code === "ENOTFOUND") return "PostgreSQL tidak berjalan atau alamat/port salah.";
  if (/SSL/i.test(e.message || "")) return "Pengaturan SSL database tidak cocok. Periksa DATABASE_SSL di .env";
  if (/timeout/i.test(e.message || "")) return "Database tidak merespons (timeout).";
  return null;
}

async function migrate({ log = console.log } = {}) {
  const dir = path.join(__dirname, "..", "db", "migrations");
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(727001)"); // cegah dua proses migrasi bersamaan
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const done = new Set((await client.query("SELECT version FROM schema_migrations")).rows.map((r) => r.version));
    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(dir, file), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [file]);
        await client.query("COMMIT");
        applied++;
        log(`[DB] Migrasi diterapkan: ${file}`);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        e.migration = file;
        throw e;
      }
    }
    return applied;
  } finally {
    await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
    client.release();
  }
}

module.exports = { pool, state, migrate, dbErrorMessage, isTrue };
