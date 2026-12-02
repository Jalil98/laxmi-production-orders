require("dotenv").config();
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const helmet = require("helmet");
const compression = require("compression");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { pool, state, migrate, dbErrorMessage, isTrue } = require("./lib/db");
const mail = require("./lib/mail");
const V = require("./lib/validate");

// ============================================================
// Konfigurasi
// ============================================================
const IS_PROD = process.env.NODE_ENV === "production";
const COOKIE_SECURE = isTrue(process.env.COOKIE_SECURE);
const TRUST_PROXY = isTrue(process.env.TRUST_PROXY);
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const MAX_IMAGE_BYTES = 200 * 1024; // foto dikompres di browser menjadi WebP maks. 200 KB
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000; // sesi habis setelah 8 jam TIDAK dipakai

if (!process.env.DATABASE_URL) {
  console.error("[CONFIG] DATABASE_URL belum diisi di file .env");
  process.exit(1);
}
// Tolak secret pendek, teks contoh/placeholder, dan secret yang variasi karakternya sedikit.
const PLACEHOLDER_SECRET = /replace-with|ganti-dengan|isi-teks|teks-acak|random-secret|changeme|laxmi20\d\d/i;
const weakSecret = SESSION_SECRET.length < 32 || PLACEHOLDER_SECRET.test(SESSION_SECRET) || new Set(SESSION_SECRET).size < 16;
if (weakSecret && IS_PROD) {
  console.error("[CONFIG] SESSION_SECRET wajib diisi minimal 32 karakter acak (bukan teks contoh) saat NODE_ENV=production.");
  process.exit(1);
}
if (weakSecret) console.warn("[CONFIG] SESSION_SECRET masih lemah/default. Isi minimal 32 karakter acak sebelum online.");
if (IS_PROD && !COOKIE_SECURE) console.warn("[CONFIG] NODE_ENV=production tetapi COOKIE_SECURE=false. Aktifkan https lalu set COOKIE_SECURE=true.");
// Di production, login wajib memakai OTP lewat email. Server menolak menyala jika email belum diatur,
// supaya OTP tidak pernah mati diam-diam.
const otpProblem = mail.configProblem();
if (otpProblem) {
  console.error(`[CONFIG] ${otpProblem}`);
  process.exit(1);
}
const HMAC_KEY = SESSION_SECRET || crypto.randomBytes(32).toString("hex");

// Error tak terduga dicatat, tidak mematikan server.
process.on("unhandledRejection", (e) => console.error("[FATAL-ASYNC]", e));

const app = express();
const uploadDir = path.join(__dirname, "uploads"); // foto lama sebelum versi 1.4

// TRUST_PROXY=true HANYA jika aplikasi di belakang proxy (cPanel/Passenger, Railway, tunnel).
// Jika diakses langsung di jaringan kantor, biarkan false agar IP tidak bisa dipalsukan.
if (TRUST_PROXY) app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "font-src": ["'self'"],
      "img-src": ["'self'", "data:", "blob:"],
      "media-src": ["'self'", "blob:"],
      "connect-src": ["'self'"],
      "object-src": ["'none'"],
      "frame-ancestors": ["'none'"],
      "form-action": ["'self'"],
      "base-uri": ["'self'"],
      "upgrade-insecure-requests": COOKIE_SECURE ? [] : null
    }
  },
  strictTransportSecurity: COOKIE_SECURE ? { maxAge: 15552000 } : false,
  referrerPolicy: { policy: "same-origin" }
}));
app.use((req, res, next) => {
  res.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  next();
});
// Gzip untuk data & halaman (foto tidak, karena sudah terkompres).
app.use(compression({ filter: (req, res) => !req.path.startsWith("/api/images") && compression.filter(req, res) }));

app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

// ============================================================
// File statis
// ============================================================
const staticOpts = (maxAge) => ({ maxAge, setHeaders: (res, p) => { if (/\.(html)$/.test(p)) res.set("Cache-Control", "no-cache"); } });
app.use("/fonts", express.static(path.join(__dirname, "public", "fonts"), staticOpts("30d")));
app.use("/img", express.static(path.join(__dirname, "public", "img"), staticOpts("7d")));
app.use("/vendor", express.static(path.join(__dirname, "node_modules", "html2canvas", "dist"), staticOpts("7d")));
app.use("/vendor", express.static(path.join(__dirname, "node_modules", "jspdf", "dist"), staticOpts("7d")));
app.use(express.static(path.join(__dirname, "public"), { setHeaders: (res) => res.set("Cache-Control", "no-cache") }));

// ============================================================
// Sesi (bergulir: habis setelah 8 jam tidak dipakai, bukan 8 jam sejak login)
// ============================================================
app.use("/api", session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: true, errorLog: (e) => console.error("[SESSION]", e.message) }),
  name: "laxmi.sid",
  secret: HMAC_KEY,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  proxy: TRUST_PROXY,
  cookie: { httpOnly: true, sameSite: "lax", secure: COOKIE_SECURE, maxAge: SESSION_IDLE_MS }
}));

// ============================================================
// Database belum siap -> balas 503 dengan pesan jelas (bukan error acak)
// ============================================================
app.get("/api/health", async (_, res) => {
  if (!state.ready) return res.status(503).json({ ok: false, error: state.error ? "Database bermasalah" : "Sedang menyiapkan" });
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (e) {
    res.status(503).json({ ok: false, error: "Database tidak terjangkau" });
  }
});
app.use("/api", (req, res, next) => {
  if (state.ready) return next();
  res.status(503).json({ error: state.error ? "Database sedang bermasalah. Hubungi admin." : "Server sedang menyiapkan database. Coba lagi beberapa detik lagi." });
});

// ============================================================
// Rate limiting
// ============================================================
const rl = (opts, text) => rateLimit({ standardHeaders: "draft-8", legacyHeaders: false, message: { error: text }, ...opts });
// Foto punya jatah sendiri yang besar, supaya melihat Order List tidak menghabiskan jatah simpan.
const imageLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 6000 }, "Terlalu banyak permintaan foto. Coba lagi sebentar.");
const readLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 1500, skip: (req) => req.method !== "GET" || req.path.startsWith("/images/") }, "Terlalu banyak permintaan. Coba lagi beberapa menit lagi.");
const writeLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 400, skip: (req) => ["GET", "HEAD", "OPTIONS"].includes(req.method) }, "Terlalu banyak perubahan dalam waktu singkat. Coba lagi beberapa menit lagi.");
const loginLimiter = rl({
  windowMs: 15 * 60 * 1000, limit: 8, skipSuccessfulRequests: true,
  // Dihitung per AKUN (nama pengguna dan email akun yang sama berbagi jatah), bukan per teks yang diketik.
  keyGenerator: async (req) => `${ipKeyGenerator(req.ip)}|${await accountKey(req)}`
}, "Terlalu banyak percobaan masuk yang gagal. Tunggu 15 menit lalu coba lagi.");
async function accountKey(req) {
  if (req.path === "/password" && req.session?.user) return `u${req.session.user.id}`;
  const t = String(req.body?.username || "").trim().toLowerCase().slice(0, 160);
  if (!t) return "-";
  try {
    const q = await pool.query("SELECT id FROM users WHERE deleted_at IS NULL AND (LOWER(username)=$1 OR LOWER(email)=$1) LIMIT 1", [t]);
    return q.rowCount ? `u${q.rows[0].id}` : `t:${t}`;
  } catch (e) { return `t:${t}`; }
}
const loginIpLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true }, "Terlalu banyak percobaan masuk dari jaringan ini. Tunggu 15 menit.");
const otpLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 15, skipSuccessfulRequests: true }, "Terlalu banyak percobaan kode. Tunggu 15 menit.");
const otpSendLimiter = rl({ windowMs: 15 * 60 * 1000, limit: 6 }, "Terlalu sering meminta kode. Tunggu beberapa menit.");
const uploadLimiter = rl({ windowMs: 60 * 60 * 1000, limit: 200 }, "Terlalu banyak upload dalam satu jam. Coba lagi nanti.");
app.use("/api", readLimiter, writeLimiter);

// ============================================================
// Anti CSRF: permintaan yang mengubah data harus berasal dari situs ini
// ============================================================
app.use("/api", (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.get("host")) return next();
  } catch (e) { /* origin tidak valid */ }
  res.status(403).json({ error: "Permintaan ditolak (asal tidak dikenal)." });
});

// ============================================================
// Helper umum
// ============================================================
// Semua handler async dibungkus: error database apa pun dibalas 500, server tidak ikut mati.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, msg, code = 400, extra = {}) => res.status(code).json({ error: msg, ...extra });

// Status akun dicek ulang tiap permintaan (cache 20 detik) agar akun yang dinonaktifkan langsung keluar.
const userCache = new Map();
async function freshUser(id) {
  const c = userCache.get(id);
  if (c && Date.now() - c.at < 20000) return c.user;
  const q = await pool.query("SELECT id, name, username, role, email, active AND deleted_at IS NULL AS active, must_change_password FROM users WHERE id=$1", [id]);
  const user = q.rows[0] || null;
  userCache.set(id, { user, at: Date.now() });
  return user;
}
const forgetUser = (id) => userCache.delete(id);

const auth = wrap(async (req, res, next) => {
  const su = req.session?.user;
  if (!su) return bad(res, "Sesi habis. Silakan masuk lagi.", 401, { code: "SESSION" });
  const u = await freshUser(su.id);
  if (!u || !u.active) {
    req.session.destroy(() => {});
    return bad(res, "Akun Anda tidak aktif. Hubungi admin.", 401, { code: "INACTIVE" });
  }
  req.user = { id: u.id, name: u.name, username: u.username, role: u.role, email: u.email, mustChange: u.must_change_password };
  req.session.user = { id: u.id, name: u.name, username: u.username, role: u.role };
  // Password sementara wajib diganti dulu sebelum bisa memakai fitur lain.
  const allowed = ["/api/me", "/api/password", "/api/logout"];
  if (u.must_change_password && !allowed.includes(req.originalUrl.split("?")[0])) return bad(res, "Ganti password sementara Anda terlebih dahulu.", 403, { code: "MUST_CHANGE" });
  next();
});
const allow = (...roles) => (req, res, next) => (req.user && roles.includes(req.user.role) ? next() : bad(res, "Akses tidak diizinkan untuk akun ini.", 403));
const ADMIN = ["halimah", "superadmin"];
const PRODUCTION = ["production", "superadmin"];

async function audit(req, action, entity, entityId, summary, details) {
  try {
    await pool.query("INSERT INTO audit_log(user_id, username, action, entity, entity_id, summary, details) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [req.user?.id || null, req.user?.username || null, action, entity, entityId || null, String(summary || "").slice(0, 300), details ? JSON.stringify(details) : null]);
  } catch (e) {
    console.error("[AUDIT]", e.message);
  }
}

// Setelah foto dihapus, VACUUM membuat ruangnya bisa dipakai ulang (ukuran file database tidak turun;
// untuk benar-benar mengecilkan, superadmin memakai tombol "Padatkan database").
let vacuumTimer = null;
function vacuumSoon() {
  clearTimeout(vacuumTimer);
  vacuumTimer = setTimeout(() => pool.query("VACUUM order_images").catch((e) => console.warn("[DB] VACUUM:", e.message)), 5000);
}

// ============================================================
// Data order (satu query untuk daftar maupun satu order)
// ============================================================
const ORDER_SELECT = `
  SELECT o.id, o.order_no, o.customer_name, o.customer_phone, o.wearer_name, o.garment_type,
    to_char(o.delivery_date,'YYYY-MM-DD') AS delivery_date, o.size, o.quantity, o.notes, o.status,
    o.folder_id, o.version, o.cancel_reason, o.created_at, o.updated_at, o.completed_at, o.cancelled_at, o.archived_at,
    cu.name AS created_by_name, uu.name AS updated_by_name,
    (SELECT COALESCE(json_agg(json_build_object('id',i.id,'type',i.image_type,'url','/api/images/'||i.id) ORDER BY
        CASE i.image_type WHEN 'master' THEN 0 WHEN 'sketch' THEN 1 ELSE 2 END, i.id), '[]')
      FROM order_images i WHERE i.order_id=o.id AND i.image_type <> 'thumb') AS images,
    (SELECT '/api/images/'||i.id FROM order_images i WHERE i.order_id=o.id
      ORDER BY CASE i.image_type WHEN 'thumb' THEN 0 WHEN 'master' THEN 1 ELSE 2 END, i.id LIMIT 1) AS thumb_url,
    CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object(
      'extra_1', p.extra_1, 'extra_2', p.extra_2, 'job_type', p.job_type, 'needs_fitting', p.needs_fitting,
      'fitting_date', to_char(p.fitting_date,'YYYY-MM-DD'), 'followup_date', to_char(p.followup_date,'YYYY-MM-DD'),
      'urgent', p.urgent, 'urgent_reason', p.urgent_reason, 'updated_at', p.updated_at) END AS production
  FROM orders o
  LEFT JOIN production_entries p ON p.order_id = o.id
  LEFT JOIN users cu ON cu.id = o.created_by
  LEFT JOIN users uu ON uu.id = o.updated_by`;

async function loadOrders(where = "TRUE", params = [], db = pool) {
  const q = await db.query(`${ORDER_SELECT} WHERE ${where} ORDER BY o.created_at DESC`, params);
  return q.rows;
}
const loadOrder = async (id, db = pool) => (await loadOrders("o.id = $1", [id], db))[0] || null;

// Pesan bentrok versi: data sudah diubah orang lain sejak halaman dibuka.
async function conflict(res, id) {
  const cur = await loadOrder(id);
  if (!cur) return bad(res, "Order tidak ditemukan.", 404);
  const who = cur.updated_by_name ? ` oleh ${cur.updated_by_name}` : "";
  return bad(res, `Order ini baru saja diubah${who}. Data terbaru sudah dimuat, silakan cek lalu simpan lagi.`, 409, { code: "CONFLICT", order: cur });
}

// ============================================================
// Auth: password lalu kode OTP email
// ============================================================
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 12);
const otpHash = (userId, code) => crypto.createHmac("sha256", HMAC_KEY).update(`${userId}:${code}`).digest("hex");
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;

function publicUser(u) {
  return { id: u.id, name: u.name, username: u.username, role: u.role, email: u.email || null };
}

function finishLogin(req, res, u) {
  req.session.regenerate(async (err) => {
    if (err) return bad(res, "Gagal membuat sesi masuk.", 500);
    req.session.user = { id: u.id, name: u.name, username: u.username, role: u.role };
    req.user = publicUser(u);
    req.session.save(async (err2) => {
      if (err2) return bad(res, "Gagal menyimpan sesi masuk.", 500);
      await pool.query("UPDATE users SET last_login_at=NOW() WHERE id=$1", [u.id]).catch(() => {});
      await audit(req, "login", "user", u.id, `${u.username} masuk`);
      res.json({ user: publicUser(u), mustChangePassword: u.must_change_password });
    });
  });
}

async function issueOtp(u) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  await pool.query("UPDATE login_otps SET consumed_at=NOW() WHERE user_id=$1 AND consumed_at IS NULL", [u.id]);
  await pool.query("INSERT INTO login_otps(user_id, code_hash, expires_at) VALUES($1,$2,NOW() + ($3 || ' minutes')::interval)",
    [u.id, otpHash(u.id, code), String(OTP_TTL_MIN)]);
  await pool.query("DELETE FROM login_otps WHERE created_at < NOW() - INTERVAL '1 day'");
  await mail.sendOtp(u, code);
}

app.get("/api/me", wrap(async (req, res) => {
  if (!req.session.user) return res.json({ user: null, pendingOtp: Boolean(req.session.pendingOtp) });
  const u = await freshUser(req.session.user.id);
  if (!u || !u.active) {
    req.session.destroy(() => {});
    return res.json({ user: null });
  }
  res.json({ user: publicUser(u), mustChangePassword: u.must_change_password, otpMode: mail.otpMode() });
}));

app.post("/api/login", loginIpLimiter, loginLimiter, wrap(async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase().slice(0, 160);
  const password = String(req.body.password || "").slice(0, 200);
  if (!username || !password) return bad(res, "Isi nama pengguna/email dan password.");
  // Bisa masuk dengan nama pengguna atau email.
  const q = await pool.query("SELECT * FROM users WHERE deleted_at IS NULL AND (LOWER(username)=$1 OR LOWER(email)=$1) LIMIT 1", [username]);
  const u = q.rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) {
    console.warn(`[LOGIN] Gagal: akun="${username.replace(/[^\w.@+-]/g, "?")}" ip=${req.ip}`);
    return bad(res, "Nama pengguna/email atau password salah.", 401);
  }
  if (!u.active) return bad(res, "Akun Anda tidak aktif. Hubungi admin.", 403);

  const mode = mail.otpMode();
  if (mode === "off") return finishLogin(req, res, u);
  if (!u.email) {
    // Semua akun, termasuk superadmin, wajib punya email untuk kode masuk.
    const hint = u.role === "superadmin" ? " Isi lewat server: npm run set-email -- <username> <email>" : " Hubungi admin.";
    return bad(res, `Akun ini belum punya email untuk kode masuk.${hint}`, 403);
  }
  req.session.regenerate(async (err) => {
    if (err) return bad(res, "Gagal membuat sesi masuk.", 500);
    req.session.pendingOtp = { userId: u.id, at: Date.now(), lastSent: Date.now() };
    try {
      await issueOtp(u);
    } catch (e) {
      console.error("[OTP] Gagal mengirim email:", e.message);
      return bad(res, "Gagal mengirim email kode masuk. Coba lagi atau hubungi admin.", 502);
    }
    req.session.save(() => res.json({ otp: true, email: mail.maskEmail(u.email), mode }));
  });
}));

app.post("/api/login/otp", otpLimiter, wrap(async (req, res) => {
  const p = req.session.pendingOtp;
  if (!p || Date.now() - p.at > 20 * 60 * 1000) return bad(res, "Sesi kode sudah habis. Silakan masuk ulang.", 401, { code: "OTP_RESTART" });
  const code = String(req.body.code || "").replace(/\D/g, "");
  if (code.length !== 6) return bad(res, "Kode harus 6 angka.");
  const q = await pool.query("SELECT * FROM login_otps WHERE user_id=$1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1", [p.userId]);
  const otp = q.rows[0];
  if (!otp || new Date(otp.expires_at) < new Date()) return bad(res, "Kode sudah kedaluwarsa. Klik Kirim ulang kode.", 400, { code: "OTP_EXPIRED" });
  if (otp.attempts >= OTP_MAX_ATTEMPTS) return bad(res, "Terlalu banyak salah. Klik Kirim ulang kode.", 429, { code: "OTP_LOCKED" });
  const a = Buffer.from(otpHash(p.userId, code)), b = Buffer.from(otp.code_hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await pool.query("UPDATE login_otps SET attempts=attempts+1 WHERE id=$1", [otp.id]);
    const left = OTP_MAX_ATTEMPTS - otp.attempts - 1;
    return bad(res, left > 0 ? `Kode salah. Sisa ${left} percobaan.` : "Kode salah. Klik Kirim ulang kode.", 401);
  }
  await pool.query("UPDATE login_otps SET consumed_at=NOW() WHERE id=$1", [otp.id]);
  const u = (await pool.query("SELECT * FROM users WHERE id=$1 AND deleted_at IS NULL", [p.userId])).rows[0];
  if (!u || !u.active) return bad(res, "Akun Anda tidak aktif. Hubungi admin.", 403);
  finishLogin(req, res, u);
}));

app.post("/api/login/otp/resend", otpSendLimiter, wrap(async (req, res) => {
  const p = req.session.pendingOtp;
  if (!p) return bad(res, "Sesi kode sudah habis. Silakan masuk ulang.", 401, { code: "OTP_RESTART" });
  const wait = 60 - Math.floor((Date.now() - (p.lastSent || 0)) / 1000);
  if (wait > 0) return bad(res, `Tunggu ${wait} detik sebelum meminta kode baru.`, 429, { wait });
  const u = (await pool.query("SELECT * FROM users WHERE id=$1 AND active AND deleted_at IS NULL", [p.userId])).rows[0];
  if (!u) return bad(res, "Akun tidak ditemukan.", 401, { code: "OTP_RESTART" });
  try {
    await issueOtp(u);
  } catch (e) {
    console.error("[OTP] Gagal mengirim email:", e.message);
    return bad(res, "Gagal mengirim email kode masuk.", 502);
  }
  p.lastSent = Date.now();
  req.session.save(() => res.json({ ok: true }));
}));

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("laxmi.sid");
    res.json({ ok: true });
  });
});

app.post("/api/password", auth, loginLimiter, wrap(async (req, res) => {
  const current = String(req.body.current || "");
  const next = String(req.body.next || "");
  const problem = req.user.role === "superadmin" ? V.adminPasswordProblem(next, req.user.username) : V.passwordProblem(next);
  if (problem) return bad(res, problem);
  if (next === current) return bad(res, "Password baru harus berbeda dari password lama.");
  const q = await pool.query("SELECT password_hash FROM users WHERE id=$1", [req.user.id]);
  if (!q.rows[0] || !(await bcrypt.compare(current, q.rows[0].password_hash))) return bad(res, "Password lama salah.", 401);
  await pool.query("UPDATE users SET password_hash=$1, must_change_password=FALSE, updated_at=NOW() WHERE id=$2", [await bcrypt.hash(next, 12), req.user.id]);
  await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id' = $1 AND sid <> $2", [String(req.user.id), req.sessionID]);
  forgetUser(req.user.id);
  await audit(req, "password_change", "user", req.user.id, "Mengganti password sendiri");
  res.json({ ok: true });
}));

// ============================================================
// Kelola akun staf (superadmin)
// ============================================================
const tempPassword = () => {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += chars[crypto.randomInt(chars.length)];
  return "Lx" + s + String(crypto.randomInt(10, 99)); // selalu ada huruf dan angka
};
const USER_FIELDS = "id, name, username, email, role, active, must_change_password, last_login_at, created_at";
const emailRequired = () => mail.otpMode() !== "off";

app.get("/api/users", auth, allow("superadmin"), wrap(async (req, res) => {
  res.json((await pool.query(`SELECT ${USER_FIELDS} FROM users WHERE deleted_at IS NULL ORDER BY active DESC, LOWER(name)`)).rows);
}));

app.post("/api/users", auth, allow("superadmin"), wrap(async (req, res) => {
  const name = V.text(req.body.name, V.LIMITS.user_name, { required: true });
  const username = String(req.body.username || "").trim().toLowerCase();
  const email = V.email(req.body.email);
  const role = req.body.role;
  if (name.error) return bad(res, "Nama wajib diisi (maks. 120 karakter).");
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return bad(res, "Nama pengguna 3-40 karakter: huruf kecil, angka, titik, strip, atau garis bawah.");
  if (email.error) return bad(res, "Format email tidak valid.");
  if (emailRequired() && !email.value) return bad(res, "Email wajib diisi karena login memakai kode OTP.");
  if (!V.ROLES.includes(role)) return bad(res, "Peran tidak valid.");
  let pw = String(req.body.password || "");
  let generated = false;
  if (!pw) { pw = tempPassword(); generated = true; }
  const problem = role === "superadmin" && !generated ? V.adminPasswordProblem(pw, username) : V.passwordProblem(pw);
  if (problem) return bad(res, problem);
  try {
    const q = await pool.query(`INSERT INTO users(name, username, email, role, password_hash, must_change_password)
      VALUES($1,$2,$3,$4,$5,TRUE) RETURNING ${USER_FIELDS}`, [name.value, username, email.value, role, await bcrypt.hash(pw, 12)]);
    await audit(req, "user_create", "user", q.rows[0].id, `Membuat akun ${username} (${role})`);
    res.status(201).json({ user: q.rows[0], tempPassword: generated ? pw : null });
  } catch (e) {
    if (e.code === "23505") return bad(res, "Nama pengguna atau email sudah dipakai akun lain.", 409);
    throw e;
  }
}));

app.post("/api/users/:id/update", auth, allow("superadmin"), wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID akun tidak valid.");
  const name = V.text(req.body.name, V.LIMITS.user_name, { required: true });
  const email = V.email(req.body.email);
  const role = req.body.role;
  const active = req.body.active !== false;
  if (name.error) return bad(res, "Nama wajib diisi.");
  if (email.error) return bad(res, "Format email tidak valid.");
  if (emailRequired() && !email.value) return bad(res, "Email tidak boleh dikosongkan: tanpa email, akun ini tidak bisa masuk (kode OTP dikirim ke email).");
  if (!V.ROLES.includes(role)) return bad(res, "Peran tidak valid.");
  if (id === req.user.id && (!active || role !== "superadmin")) return bad(res, "Anda tidak bisa menonaktifkan atau menurunkan peran akun sendiri.");
  if (!active || role !== "superadmin") {
    const others = await pool.query("SELECT COUNT(*)::int n FROM users WHERE role='superadmin' AND active AND deleted_at IS NULL AND id<>$1", [id]);
    const me = await pool.query("SELECT role FROM users WHERE id=$1", [id]);
    if (me.rows[0]?.role === "superadmin" && others.rows[0].n === 0) return bad(res, "Harus ada minimal satu superadmin aktif.");
  }
  const prev = (await pool.query("SELECT name, email, role, active FROM users WHERE id=$1 AND deleted_at IS NULL", [id])).rows[0];
  if (!prev) return bad(res, "Akun tidak ditemukan.", 404);
  // Naik jadi superadmin: password lama belum tentu memenuhi aturan superadmin, jadi wajib diganti saat masuk berikutnya.
  const promoted = role === "superadmin" && prev.role !== "superadmin";
  try {
    const q = await pool.query(`UPDATE users SET name=$1, email=$2, role=$3, active=$4, must_change_password = must_change_password OR $6, updated_at=NOW()
      WHERE id=$5 AND deleted_at IS NULL RETURNING ${USER_FIELDS}`, [name.value, email.value, role, active, id, promoted]);
    if (!q.rowCount) return bad(res, "Akun tidak ditemukan.", 404);
    if (!active) await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id' = $1", [String(id)]);
    forgetUser(id);
    const after = { name: name.value, email: email.value, role, active };
    const changed = Object.keys(after).filter((k) => String(prev[k] ?? "") !== String(after[k] ?? ""));
    await audit(req, "user_update", "user", id, `Mengubah akun ${q.rows[0].username}${active ? "" : " (dinonaktifkan)"}${promoted ? " menjadi superadmin (wajib ganti password)" : ""}`,
      { before: Object.fromEntries(changed.map((k) => [k, prev[k]])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) });
    res.json(q.rows[0]);
  } catch (e) {
    if (e.code === "23505") return bad(res, "Email sudah dipakai akun lain.", 409);
    throw e;
  }
}));

app.post("/api/users/:id/reset-password", auth, allow("superadmin"), wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID akun tidak valid.");
  if (id === req.user.id) return bad(res, "Untuk akun sendiri, gunakan menu Ganti Password.");
  const pw = tempPassword();
  const q = await pool.query("UPDATE users SET password_hash=$1, must_change_password=TRUE, updated_at=NOW() WHERE id=$2 AND deleted_at IS NULL RETURNING username",
    [await bcrypt.hash(pw, 12), id]);
  if (!q.rowCount) return bad(res, "Akun tidak ditemukan.", 404);
  await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id' = $1", [String(id)]);
  forgetUser(id);
  await audit(req, "user_reset_password", "user", id, `Reset password ${q.rows[0].username}`);
  res.json({ tempPassword: pw });
}));

// Hapus akun. Data akun tidak dibuang dari database: nama tetap tercatat di order & riwayat,
// tetapi akun hilang dari daftar, tidak bisa masuk, dan nama pengguna/email-nya bisa dipakai akun baru.
app.post("/api/users/:id/delete", auth, allow("superadmin"), wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID akun tidak valid.");
  if (id === req.user.id) return bad(res, "Anda tidak bisa menghapus akun sendiri.");
  const cur = (await pool.query("SELECT id, username, role, active FROM users WHERE id=$1 AND deleted_at IS NULL", [id])).rows[0];
  if (!cur) return bad(res, "Akun tidak ditemukan.", 404);
  if (cur.role === "superadmin") {
    const others = await pool.query("SELECT COUNT(*)::int n FROM users WHERE role='superadmin' AND active AND deleted_at IS NULL AND id<>$1", [id]);
    if (others.rows[0].n === 0) return bad(res, "Superadmin terakhir tidak bisa dihapus.");
  }
  await pool.query(`UPDATE users SET deleted_at=NOW(), active=FALSE, email=NULL, deleted_username=LOWER(username),
      username = LEFT('~hapus' || id || '~' || username, 80),
      password_hash=$2, updated_at=NOW() WHERE id=$1`,
    [id, await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10)]);
  await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id' = $1", [String(id)]);
  await pool.query("DELETE FROM login_otps WHERE user_id=$1", [id]);
  forgetUser(id);
  await audit(req, "user_delete", "user", id, `Menghapus akun ${cur.username} (${cur.role})`);
  res.json({ ok: true });
}));

// ============================================================
// Upload foto
// ============================================================
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 13, fields: 30, fieldSize: 4000, parts: 50 },
  fileFilter: (_, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype))
});
const orderUpload = (req, res, next) =>
  upload.fields([{ name: "master", maxCount: 1 }, { name: "sketch", maxCount: 1 }, { name: "details", maxCount: 10 }, { name: "thumb", maxCount: 1 }])(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === "LIMIT_FILE_SIZE" ? "Ukuran foto melebihi 200 KB. Muat ulang halaman (Ctrl+F5) agar kompres otomatis aktif, lalu coba lagi."
      : err.code === "LIMIT_UNEXPECTED_FILE" || err.code === "LIMIT_FILE_COUNT" ? "Foto detail maksimal 10 file."
      : "Gagal mengunggah gambar.";
    bad(res, msg);
  });

function collectFiles(req) {
  const f = req.files || {};
  const list = [
    ...(f.master || []).map((x) => ({ x, type: "master" })),
    ...(f.sketch || []).map((x) => ({ x, type: "sketch" })),
    ...(f.details || []).map((x) => ({ x, type: "detail" })),
    ...(f.thumb || []).map((x) => ({ x, type: "thumb" }))
  ];
  for (const it of list) {
    it.mime = V.sniffImage(it.x.buffer);
    if (!it.mime) return { error: `File "${String(it.x.originalname).slice(0, 60)}" bukan gambar yang valid.` };
  }
  return { list };
}
async function insertImages(db, orderId, list) {
  for (const it of list) {
    const ext = it.mime.split("/")[1].replace("jpeg", "jpg");
    await db.query("INSERT INTO order_images(order_id,image_type,file_name,original_name,data,mime_type) VALUES($1,$2,$3,$4,$5,$6)",
      [orderId, it.type, `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`, String(it.x.originalname || "").slice(0, 200), it.x.buffer, it.mime]);
  }
}

// Validasi isian order (dipakai saat buat & ubah).
function parseOrder(b, { existing } = {}) {
  const f = {
    order_no: V.text(b.order_no, V.LIMITS.order_no),
    customer_name: V.text(b.customer_name, V.LIMITS.customer_name, { required: true }),
    customer_phone: V.phone(b.customer_phone),
    wearer_name: V.text(b.wearer_name, V.LIMITS.wearer_name, { required: true }),
    size: V.text(b.size, V.LIMITS.size, { required: true }),
    notes: V.text(b.notes, V.LIMITS.notes),
    // Tanggal kirim tidak boleh lampau, kecuali saat mengubah order dan tanggalnya tidak diganti.
    delivery_date: V.isoDate(b.delivery_date, { required: true, notBeforeToday: !(existing && existing.delivery_date === b.delivery_date) })
  };
  const labels = { order_no: "Nomor bon", customer_name: "Nama customer", customer_phone: "Nomor HP", wearer_name: "Nama pemakai", size: "Ukuran", notes: "Catatan", delivery_date: "Tanggal kirim" };
  for (const [k, v] of Object.entries(f)) {
    if (!v.error) continue;
    if (v.past) return { error: "Tanggal kirim tidak boleh tanggal yang sudah lewat." };
    if (k === "customer_phone") return { error: "Nomor HP tidak valid (hanya angka, spasi, +, -)." };
    return { error: v.tooLong ? `${labels[k]} terlalu panjang (maks. ${V.LIMITS[k]} karakter).` : `${labels[k]} wajib diisi dengan benar.` };
  }
  if (!V.GARMENTS.includes(b.garment_type)) return { error: "Jenis pakaian tidak valid." };
  const quantity = Number(b.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { error: "Jumlah harus 1 sampai 999." };
  return {
    value: {
      order_no: f.order_no.value || null, customer_name: f.customer_name.value, customer_phone: f.customer_phone.value,
      wearer_name: f.wearer_name.value, garment_type: b.garment_type, delivery_date: f.delivery_date.value,
      size: f.size.value, quantity, notes: f.notes.value
    }
  };
}
const dupBon = (res) => bad(res, "Nomor bon sudah dipakai order lain yang masih aktif (huruf besar/kecil dianggap sama).", 409);

// ============================================================
// Orders
// ============================================================
app.get("/api/orders", auth, wrap(async (req, res) => {
  const archived = req.query.archived === "1";
  res.json(await loadOrders(archived ? "o.archived_at IS NOT NULL" : "o.archived_at IS NULL"));
}));

// Cek nomor bon sebelum foto dikompres & diunggah (supaya staf tidak menunggu lalu ditolak).
app.get("/api/orders/check-bon", auth, allow(...ADMIN), wrap(async (req, res) => {
  // Jika order dengan token ini sudah tersimpan (koneksi putus saat menyimpan), beri tahu browser.
  const tok = String(req.query.token || "");
  if (/^[A-Za-z0-9-]{16,64}$/.test(tok)) {
    const prev = await pool.query("SELECT id, order_no, customer_name, wearer_name, to_char(delivery_date, 'YYYY-MM-DD') AS delivery_date FROM orders WHERE client_token=$1", [tok]);
    if (prev.rowCount) return res.json({ taken: false, savedId: prev.rows[0].id, saved: prev.rows[0] });
  }
  const no = V.text(req.query.no, V.LIMITS.order_no);
  if (no.error || !no.value) return res.json({ taken: false });
  const exclude = V.idParam(req.query.exclude) || 0;
  const q = await pool.query(`SELECT id, wearer_name FROM orders WHERE order_no IS NOT NULL AND status <> 'cancelled'
    AND LOWER(TRIM(order_no)) = LOWER($1) AND id <> $2 LIMIT 1`, [no.value, exclude]);
  res.json({ taken: q.rowCount > 0, order: q.rows[0] || null });
}));

app.get("/api/orders/:id", auth, wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const o = await loadOrder(id);
  if (!o) return bad(res, "Order tidak ditemukan.", 404);
  res.json(o);
}));

app.post("/api/orders", auth, allow(...ADMIN), uploadLimiter, orderUpload, wrap(async (req, res) => {
  const p = parseOrder(req.body);
  if (p.error) return bad(res, p.error);
  if (!req.files?.master?.[0]) return bad(res, "Gambar master wajib diunggah.");
  let folderId = null;
  if (req.body.folder_id) {
    folderId = V.idParam(req.body.folder_id);
    if (!folderId) return bad(res, "Folder tidak valid.");
  }
  const files = collectFiles(req);
  if (files.error) return bad(res, files.error);
  // Token dari browser: jika order ini ternyata sudah tersimpan (koneksi putus saat menunggu jawaban),
  // simpan ulang mengembalikan order yang sama, bukan ditolak sebagai nomor bon dobel.
  let token = /^[A-Za-z0-9-]{16,64}$/.test(String(req.body.client_token || "")) ? req.body.client_token : null;
  if (token) {
    const prev = await pool.query("SELECT id FROM orders WHERE client_token=$1", [token]);
    if (prev.rowCount) {
      const o = await loadOrder(prev.rows[0].id);
      // Hanya dianggap "sudah tersimpan" jika isinya memang order yang sama. Jika beda, ini order lain: simpan biasa.
      if (sameOrder(o, p.value)) return res.status(200).json({ ...o, alreadySaved: true });
      token = null;
    }
  }

  let client;
  try {
    client = await pool.connect(); // di dalam try: jika database gangguan, server tidak ikut mati
    await client.query("BEGIN");
    if (folderId && !(await client.query("SELECT 1 FROM folders WHERE id=$1", [folderId])).rowCount) {
      await client.query("ROLLBACK");
      return bad(res, "Folder tidak ditemukan.");
    }
    const v = p.value;
    const r = await client.query(`INSERT INTO orders(order_no,customer_name,customer_phone,wearer_name,garment_type,delivery_date,size,quantity,notes,created_by,updated_by,folder_id,client_token)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12) RETURNING id`,
      [v.order_no, v.customer_name, v.customer_phone, v.wearer_name, v.garment_type, v.delivery_date, v.size, v.quantity, v.notes, req.user.id, folderId, token]);
    await insertImages(client, r.rows[0].id, files.list);
    await client.query("COMMIT");
    await audit(req, "order_create", "order", r.rows[0].id, `Membuat order ${v.order_no || v.wearer_name}`);
    res.status(201).json(await loadOrder(r.rows[0].id));
  } catch (e) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (e.code === "23505" && e.constraint === "orders_client_token_idx") {
      const prev = await pool.query("SELECT id FROM orders WHERE client_token=$1", [token]);
      if (prev.rowCount) return res.status(200).json({ ...(await loadOrder(prev.rows[0].id)), alreadySaved: true });
    }
    if (e.code === "23505") return dupBon(res);
    throw e;
  } finally {
    if (client) client.release();
  }
}));

function sameOrder(o, v) {
  const norm = (x) => String(x ?? "").trim().toLowerCase();
  return ["order_no", "customer_name", "wearer_name", "garment_type", "delivery_date", "size"].every((k) => norm(o[k]) === norm(v[k]))
    && Number(o.quantity) === Number(v.quantity);
}

// Ubah order: isian, ganti master/sketsa, tambah atau hapus foto detail.
const updateOrder = wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const version = Number(req.body.version);
  const existing = await loadOrder(id);
  if (!existing) return bad(res, "Order tidak ditemukan.", 404);
  if (existing.status === "cancelled") return bad(res, "Order yang dibatalkan tidak bisa diubah. Pulihkan dulu.");
  const p = parseOrder(req.body, { existing });
  if (p.error) return bad(res, p.error);
  const files = collectFiles(req);
  if (files.error) return bad(res, files.error);
  const removeIds = String(req.body.remove_images || "").split(",").map(V.idParam).filter(Boolean).slice(0, 20);
  const own = new Map(existing.images.map((i) => [i.id, i.type]));
  if (removeIds.some((x) => !own.has(x) || own.get(x) === "master")) return bad(res, "Foto yang dihapus tidak valid (gambar master hanya bisa diganti).");
  const detailCount = existing.images.filter((i) => i.type === "detail" && !removeIds.includes(i.id)).length + files.list.filter((x) => x.type === "detail").length;
  if (detailCount > 10) return bad(res, "Foto detail maksimal 10.");

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const v = p.value;
    const r = await client.query(`UPDATE orders SET order_no=$1, customer_name=$2, customer_phone=$3, wearer_name=$4, garment_type=$5,
        delivery_date=$6, size=$7, quantity=$8, notes=$9, updated_by=$10, updated_at=NOW(), version=version+1
      WHERE id=$11 AND version=$12`,
      [v.order_no, v.customer_name, v.customer_phone, v.wearer_name, v.garment_type, v.delivery_date, v.size, v.quantity, v.notes, req.user.id, id, version]);
    if (!r.rowCount) { await client.query("ROLLBACK"); return conflict(res, id); }
    const replaces = new Set(files.list.filter((x) => ["master", "sketch", "thumb"].includes(x.type)).map((x) => x.type));
    if (replaces.has("master")) replaces.add("thumb");
    if (replaces.size) await client.query("DELETE FROM order_images WHERE order_id=$1 AND image_type = ANY($2)", [id, [...replaces]]);
    if (removeIds.length) await client.query("DELETE FROM order_images WHERE order_id=$1 AND id = ANY($2::int[]) AND image_type <> 'master'", [id, removeIds]);
    await insertImages(client, id, files.list);
    await client.query("COMMIT");
    const changed = Object.keys(v).filter((k) => String(v[k] ?? "") !== String(existing[k] ?? ""));
    const photoNote = files.list.length || removeIds.length ? `, foto: +${files.list.filter((x) => x.type !== "thumb").length}/-${removeIds.length}` : "";
    const FIELD_ID = { order_no: "nomor bon", customer_name: "nama customer", customer_phone: "nomor HP", wearer_name: "nama pemakai",
      garment_type: "jenis pakaian", delivery_date: "tanggal kirim", size: "ukuran", quantity: "jumlah", notes: "catatan" };
    await audit(req, "order_update", "order", id, `Mengubah ${changed.map((k) => FIELD_ID[k] || k).join(", ") || "foto"}${photoNote}`,
      { before: Object.fromEntries(changed.map((k) => [k, existing[k]])), after: Object.fromEntries(changed.map((k) => [k, v[k]])) });
    res.json(await loadOrder(id));
  } catch (e) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (e.code === "23505") return dupBon(res);
    throw e;
  } finally {
    if (client) client.release();
  }
});
app.post("/api/orders/:id/update", auth, allow(...ADMIN), uploadLimiter, orderUpload, updateOrder);

// Status: selesai, buka lagi, batal, pulihkan.
app.post("/api/orders/:id/status", auth, wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const to = req.body.status;
  const version = Number(req.body.version);
  const role = req.user.role;
  const cur = await loadOrder(id);
  if (!cur) return bad(res, "Order tidak ditemukan.", 404);
  const isAdmin = ADMIN.includes(role);
  const canProduce = PRODUCTION.includes(role) || isAdmin;
  let sql, params, summary;
  if (to === "completed" && canProduce && ["incoming", "in_production"].includes(cur.status)) {
    sql = "status='completed', completed_at=NOW()"; summary = "Menandai selesai";
  } else if (to === "in_production" && canProduce && cur.status === "completed") {
    sql = "status='in_production', completed_at=NULL"; summary = "Membuka lagi (belum selesai)";
  } else if (to === "cancelled" && isAdmin && cur.status !== "cancelled") {
    const reason = V.text(req.body.reason, V.LIMITS.cancel_reason);
    if (reason.error) return bad(res, "Alasan batal terlalu panjang.");
    sql = "status='cancelled', cancelled_at=NOW(), cancel_reason=$4"; params = [reason.value]; summary = `Membatalkan order${reason.value ? ": " + reason.value : ""}`;
  } else if (to === "restore" && isAdmin && cur.status === "cancelled") {
    sql = `status = CASE WHEN EXISTS (SELECT 1 FROM production_entries pe WHERE pe.order_id=orders.id) THEN 'in_production' ELSE 'incoming' END, cancelled_at=NULL, cancel_reason=''`;
    summary = "Memulihkan order yang dibatalkan";
  } else {
    return bad(res, "Perubahan status ini tidak diizinkan.", 403);
  }
  try {
    const r = await pool.query(`UPDATE orders SET ${sql}, updated_by=$1, updated_at=NOW(), version=version+1 WHERE id=$2 AND version=$3`,
      [req.user.id, id, version, ...(params || [])]);
    if (!r.rowCount) return conflict(res, id);
  } catch (e) {
    if (e.code === "23505") return bad(res, "Tidak bisa dipulihkan: nomor bon ini sudah dipakai order aktif lain. Ubah dulu nomor bonnya.", 409);
    throw e;
  }
  await audit(req, "order_status", "order", id, summary);
  res.json(await loadOrder(id));
}));

app.post("/api/orders/:id/archive", auth, allow(...ADMIN), wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const archive = req.body.archived !== false;
  const cur = await loadOrder(id);
  if (!cur) return bad(res, "Order tidak ditemukan.", 404);
  if (archive && !["completed", "cancelled"].includes(cur.status)) return bad(res, "Hanya order yang sudah selesai atau dibatalkan yang bisa diarsipkan.");
  await pool.query(`UPDATE orders SET archived_at=${archive ? "NOW()" : "NULL"}, updated_by=$1, updated_at=NOW(), version=version+1 WHERE id=$2`, [req.user.id, id]);
  await audit(req, archive ? "order_archive" : "order_unarchive", "order", id, archive ? "Mengarsipkan order" : "Mengeluarkan dari arsip");
  res.json(await loadOrder(id));
}));

app.post("/api/orders/:id/delete", auth, allow(...ADMIN), wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const cur = await loadOrder(id);
  if (!cur) return bad(res, "Order tidak ditemukan.", 404);
  await pool.query("DELETE FROM orders WHERE id=$1", [id]);
  await audit(req, "order_delete", "order", id, `Menghapus permanen order ${cur.order_no || ""} ${cur.wearer_name}`.trim(),
    { order_no: cur.order_no, customer: cur.customer_name, wearer: cur.wearer_name, delivery_date: cur.delivery_date });
  vacuumSoon(); // ruang foto yang dihapus bisa dipakai ulang untuk data baru
  res.json({ ok: true });
}));

// Data produksi, dengan cek versi supaya Reza & Ikim tidak saling timpa.
const saveProduction = wrap(async (req, res) => {
  const b = req.body;
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const version = Number(b.version);
  const extra1 = V.text(b.extra_1, V.LIMITS.extra), extra2 = V.text(b.extra_2, V.LIMITS.extra), reason = V.text(b.urgent_reason, V.LIMITS.urgent_reason);
  const fit = V.isoDate(b.fitting_date), follow = V.isoDate(b.followup_date);
  if ([extra1, extra2, reason].some((v) => v.error)) return bad(res, "Isian terlalu panjang.");
  if (fit.error || follow.error) return bad(res, "Format tanggal tidak valid.");
  const jobType = V.JOB_TYPES.includes(b.job_type) ? b.job_type : "BARU";
  const cur = await loadOrder(id);
  if (!cur) return bad(res, "Order tidak ditemukan.", 404);
  if (cur.status === "cancelled") return bad(res, "Order ini sudah dibatalkan.");
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const r = await client.query(`UPDATE orders SET status = CASE WHEN status='incoming' THEN 'in_production' ELSE status END,
      updated_by=$1, updated_at=NOW(), version=version+1 WHERE id=$2 AND version=$3`, [req.user.id, id, version]);
    if (!r.rowCount) { await client.query("ROLLBACK"); return conflict(res, id); }
    await client.query(`INSERT INTO production_entries(order_id,extra_1,extra_2,job_type,needs_fitting,fitting_date,followup_date,urgent,urgent_reason,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT(order_id) DO UPDATE SET extra_1=EXCLUDED.extra_1,extra_2=EXCLUDED.extra_2,job_type=EXCLUDED.job_type,needs_fitting=EXCLUDED.needs_fitting,
        fitting_date=EXCLUDED.fitting_date,followup_date=EXCLUDED.followup_date,urgent=EXCLUDED.urgent,urgent_reason=EXCLUDED.urgent_reason,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
      [id, extra1.value, extra2.value, jobType, b.needs_fitting === true, fit.value, follow.value, b.urgent === true, reason.value, req.user.id]);
    await client.query("COMMIT");
  } catch (e) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    if (client) client.release();
  }
  const before = cur.production || {};
  const PROD_ID = { extra_1: "extra 1", extra_2: "extra 2", job_type: "jenis pekerjaan", needs_fitting: "fitting", fitting_date: "tanggal fitting",
    followup_date: "follow up", urgent: "urgent", urgent_reason: "alasan urgent" };
  const after = { extra_1: extra1.value, extra_2: extra2.value, job_type: jobType, needs_fitting: b.needs_fitting === true, fitting_date: fit.value, followup_date: follow.value, urgent: b.urgent === true, urgent_reason: reason.value };
  const changed = Object.keys(after).filter((k) => String(after[k] ?? "") !== String(before[k] ?? ""));
  await audit(req, "production_save", "order", id, `Data produksi: ${changed.map((k) => PROD_ID[k] || k).join(", ") || "tanpa perubahan"}`,
    { before: Object.fromEntries(changed.map((k) => [k, before[k] ?? null])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) });
  res.json(await loadOrder(id));
});
app.post("/api/orders/:id/production", auth, allow(...PRODUCTION), saveProduction);
app.put("/api/orders/:id/production", auth, allow(...PRODUCTION), saveProduction);

// Pindahkan satu atau beberapa order ke folder (folder_id null = keluarkan dari folder).
app.post("/api/orders/move", auth, allow(...ADMIN), wrap(async (req, res) => {
  const ids = Array.isArray(req.body.order_ids) ? req.body.order_ids.map(V.idParam) : [];
  if (!ids.length || ids.length > 200 || ids.some((x) => !x)) return bad(res, "Pilih 1 sampai 200 order yang valid.");
  const folderId = req.body.folder_id === null ? null : V.idParam(req.body.folder_id);
  if (req.body.folder_id !== null && !folderId) return bad(res, "Folder tujuan tidak valid.");
  let folderName = "Belum dikelompokkan";
  if (folderId) {
    const f = await pool.query("SELECT name FROM folders WHERE id=$1", [folderId]);
    if (!f.rowCount) return bad(res, "Folder tujuan tidak ditemukan.", 404);
    folderName = f.rows[0].name;
  }
  const prevQ = await pool.query("SELECT o.id, COALESCE(f.name, 'Belum dikelompokkan') AS folder FROM orders o LEFT JOIN folders f ON f.id=o.folder_id WHERE o.id = ANY($1::int[])", [ids]);
  const prevFolder = new Map(prevQ.rows.map((r) => [r.id, r.folder]));
  await pool.query("UPDATE orders SET folder_id=$1, updated_by=$2, updated_at=NOW(), version=version+1 WHERE id = ANY($3::int[])", [folderId, req.user.id, ids]);
  for (const id of ids) await audit(req, "order_move", "order", id, `Dipindahkan ke folder "${folderName}"`, { before: { folder: prevFolder.get(id) ?? null }, after: { folder: folderName } });
  res.json({ ok: true, orders: await loadOrders("o.id = ANY($1::int[])", [ids]) });
}));

// ============================================================
// Folder
// ============================================================
function folderFields(body) {
  const name = V.text(body.name, V.LIMITS.folder_name, { required: true });
  const description = V.text(body.description, V.LIMITS.folder_desc);
  if (name.error) return { error: name.tooLong ? "Nama folder maksimal 60 karakter." : "Nama folder wajib diisi." };
  if (description.error) return { error: "Detail folder maksimal 200 karakter." };
  return { name: name.value, description: description.value };
}

app.get("/api/folders", auth, wrap(async (req, res) => {
  const q = await pool.query(`
    SELECT f.id, f.name, f.description, f.created_at,
      (SELECT COUNT(*)::int FROM orders o WHERE o.folder_id = f.id AND o.archived_at IS NULL) AS order_count,
      COALESCE((SELECT json_agg(t.url) FROM (
        SELECT (SELECT '/api/images/'||i.id FROM order_images i WHERE i.order_id=o2.id
                ORDER BY CASE i.image_type WHEN 'thumb' THEN 0 WHEN 'master' THEN 1 ELSE 2 END, i.id LIMIT 1) AS url
        FROM orders o2 WHERE o2.folder_id = f.id AND o2.archived_at IS NULL ORDER BY o2.created_at DESC LIMIT 3) t
        WHERE t.url IS NOT NULL), '[]') AS covers
    FROM folders f ORDER BY LOWER(f.name)`);
  res.json(q.rows);
}));

app.post("/api/folders", auth, allow(...ADMIN), wrap(async (req, res) => {
  const f = folderFields(req.body);
  if (f.error) return bad(res, f.error);
  try {
    const q = await pool.query("INSERT INTO folders(name, description, created_by) VALUES($1,$2,$3) RETURNING id, name, description", [f.name, f.description, req.user.id]);
    await audit(req, "folder_create", "folder", q.rows[0].id, `Membuat folder "${f.name}"`);
    res.status(201).json(q.rows[0]);
  } catch (e) {
    if (e.code === "23505") return bad(res, "Folder dengan nama ini sudah ada.", 409);
    throw e;
  }
}));

const updateFolder = wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID folder tidak valid.");
  const f = folderFields(req.body);
  if (f.error) return bad(res, f.error);
  try {
    const prevF = (await pool.query("SELECT name, description FROM folders WHERE id=$1", [id])).rows[0];
    const q = await pool.query("UPDATE folders SET name=$1, description=$2, updated_at=NOW() WHERE id=$3 RETURNING id, name, description", [f.name, f.description, id]);
    if (!q.rowCount) return bad(res, "Folder tidak ditemukan.", 404);
    await audit(req, "folder_update", "folder", id, `Mengubah folder menjadi "${f.name}"`,
      { before: { name: prevF?.name ?? null, description: prevF?.description ?? null }, after: { name: f.name, description: f.description } });
    res.json(q.rows[0]);
  } catch (e) {
    if (e.code === "23505") return bad(res, "Folder dengan nama ini sudah ada.", 409);
    throw e;
  }
});
const deleteFolder = wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID folder tidak valid.");
  const q = await pool.query("DELETE FROM folders WHERE id=$1 RETURNING name", [id]);
  if (!q.rowCount) return bad(res, "Folder tidak ditemukan.", 404);
  await audit(req, "folder_delete", "folder", id, `Menghapus folder "${q.rows[0].name}"`);
  res.json({ ok: true });
});
// Versi POST dipakai aplikasi (sebagian firewall hosting memblokir PATCH/DELETE); PATCH/DELETE tetap tersedia.
app.post("/api/folders/:id/update", auth, allow(...ADMIN), updateFolder);
app.patch("/api/folders/:id", auth, allow(...ADMIN), updateFolder);
app.post("/api/folders/:id/delete", auth, allow(...ADMIN), deleteFolder);
app.delete("/api/folders/:id", auth, allow(...ADMIN), deleteFolder);

// ============================================================
// Riwayat perubahan
// ============================================================
app.get("/api/audit", auth, wrap(async (req, res) => {
  const entity = ["order", "folder", "user"].includes(req.query.entity) ? req.query.entity : null;
  const id = V.idParam(req.query.id);
  if (entity && id) {
    if (entity === "user" && req.user.role !== "superadmin") return bad(res, "Akses tidak diizinkan.", 403);
    const q = await pool.query(`SELECT a.id, a.action, a.summary, a.details, a.created_at, COALESCE(u.name, a.username) AS who
      FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity=$1 AND a.entity_id=$2 ORDER BY a.id DESC LIMIT 500`, [entity, id]);
    return res.json(q.rows);
  }
  if (req.user.role !== "superadmin") return bad(res, "Akses tidak diizinkan.", 403);
  // Per halaman 100; "before" = id terakhir yang sudah tampil, untuk memuat halaman berikutnya.
  const before = V.idParam(req.query.before);
  const q = await pool.query(`SELECT a.id, a.action, a.entity, a.entity_id, a.summary, a.details, a.created_at, COALESCE(u.name, a.username) AS who
    FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ${before ? "WHERE a.id < $1" : ""} ORDER BY a.id DESC LIMIT 101`, before ? [before] : []);
  res.json({ items: q.rows.slice(0, 100), more: q.rows.length > 100 });
}));

// ============================================================
// Penyimpanan, ekspor, pembersihan foto (superadmin)
// ============================================================
app.get("/api/admin/stats", auth, allow("superadmin"), wrap(async (req, res) => {
  const q = await pool.query(`SELECT pg_database_size(current_database())::bigint AS db_bytes,
    (SELECT COALESCE(SUM(length(data)),0)::bigint FROM order_images) AS image_bytes,
    (SELECT COUNT(*)::int FROM orders) AS orders,
    (SELECT COUNT(*)::int FROM orders WHERE archived_at IS NOT NULL) AS archived,
    (SELECT COUNT(*)::int FROM order_images) AS images,
    (SELECT COALESCE(SUM(length(i.data)),0)::bigint FROM order_images i JOIN orders o ON o.id=i.order_id
       WHERE o.archived_at IS NOT NULL AND i.image_type IN ('detail','sketch')) AS archived_detail_bytes`);
  res.json({ ...q.rows[0], otpMode: mail.otpMode(), smtp: mail.smtpConfigured });
}));

const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula berbahaya saat dibuka di Excel
  return `"${s.replace(/"/g, '""')}"`;
};
// Nomor HP & nomor bon berupa angka (0812..., +62..., 000123): diawali spasi tak terlihat supaya Excel
// tidak mengubahnya jadi angka (nol di depan hilang) atau formula. Isinya hanya angka, jadi aman.
const csvKeepText = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /^\+?[0-9][0-9 ()\-.]*$/.test(s) ? `"\u00A0${s}"` : csvCell(s);
};
app.get("/api/export/orders.csv", auth, allow(...ADMIN), wrap(async (req, res) => {
  const rows = await loadOrders("TRUE");
  const folders = new Map((await pool.query("SELECT id, name FROM folders")).rows.map((f) => [f.id, f.name]));
  const head = ["ID", "No Bon", "Customer", "No HP", "Pemakai", "Jenis Pakaian", "Ukuran", "Jumlah", "Tanggal Kirim", "Status", "Folder",
    "Jenis Pekerjaan", "Extra 1", "Extra 2", "Perlu Fitting", "Tanggal Fitting", "Tanggal Follow Up", "Urgent", "Alasan Urgent",
    "Catatan", "Dibuat", "Dibuat Oleh", "Selesai", "Dibatalkan", "Alasan Batal", "Diarsipkan"];
  const status = { incoming: "Menunggu input produksi", in_production: "Dalam produksi", completed: "Selesai", cancelled: "Dibatalkan" };
  const keep = (v) => ({ __keep: v });
  const lines = rows.map((o) => {
    const p = o.production || {};
    return [o.id, keep(o.order_no), o.customer_name, keep(o.customer_phone), o.wearer_name, o.garment_type, o.size, o.quantity, o.delivery_date,
      status[o.status] || o.status, folders.get(o.folder_id) || "", p.job_type || "", p.extra_1 || "", p.extra_2 || "",
      p.needs_fitting ? "Ya" : "Tidak", p.fitting_date || "", p.followup_date || "", p.urgent ? "Ya" : "Tidak", p.urgent_reason || "",
      o.notes, o.created_at && new Date(o.created_at).toISOString(), o.created_by_name, o.completed_at && new Date(o.completed_at).toISOString(),
      o.cancelled_at && new Date(o.cancelled_at).toISOString(), o.cancel_reason, o.archived_at && new Date(o.archived_at).toISOString()
    ].map((x) => (x && x.__keep !== undefined ? csvKeepText(x.__keep) : csvCell(x))).join(",");
  });
  await audit(req, "export_csv", "order", null, `Ekspor ${rows.length} order ke CSV`);
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="laxmi-orders-${V.todayJakarta()}.csv"`);
  res.send("﻿" + [head.map(csvCell).join(","), ...lines].join("\r\n"));
}));

// Hapus foto detail & sketsa dari order arsip yang lebih lama dari N hari (gambar master & thumbnail tetap).
app.post("/api/admin/purge-photos", auth, allow("superadmin"), wrap(async (req, res) => {
  const days = Number(req.body.days);
  if (!Number.isInteger(days) || days < 30 || days > 3650) return bad(res, "Isi jumlah hari antara 30 dan 3650.");
  const q = await pool.query(`DELETE FROM order_images i USING orders o
    WHERE i.order_id=o.id AND o.archived_at IS NOT NULL AND o.archived_at < NOW() - ($1 || ' days')::interval
      AND i.image_type IN ('detail','sketch') RETURNING length(i.data) AS bytes`, [String(days)]);
  const freed = q.rows.reduce((s, r) => s + Number(r.bytes || 0), 0);
  await audit(req, "purge_photos", "order", null, `Menghapus ${q.rowCount} foto detail dari arsip > ${days} hari (${Math.round(freed / 1024)} KB)`);
  vacuumSoon();
  res.json({ deleted: q.rowCount, freedBytes: freed });
}));

// Memadatkan tabel foto agar ukuran database benar-benar turun (VACUUM FULL).
// Selama proses (biasanya beberapa detik) foto tidak bisa dibuka, jadi tombolnya hanya untuk superadmin.
let compacting = false;
app.post("/api/admin/compact", auth, allow("superadmin"), wrap(async (req, res) => {
  if (compacting) return bad(res, "Pemadatan sedang berjalan.", 409);
  compacting = true;
  try {
    const before = Number((await pool.query("SELECT pg_database_size(current_database()) AS b")).rows[0].b);
    // VACUUM FULL mengunci tabel foto. lock_timeout: jika ada yang sedang menyimpan, batalkan saja daripada
    // membuat semua staf ikut mengantre di belakangnya.
    const c = await pool.connect();
    try {
      await c.query("SET lock_timeout = '3s'");
      await c.query("VACUUM (FULL, ANALYZE) order_images");
    } catch (e) {
      if (e.code === "55P03") return bad(res, "Database sedang dipakai staf lain. Coba lagi nanti (sebaiknya di luar jam kerja).", 409);
      throw e;
    } finally {
      await c.query("RESET lock_timeout").catch(() => {});
      c.release();
    }
    const after = Number((await pool.query("SELECT pg_database_size(current_database()) AS b")).rows[0].b);
    await audit(req, "db_compact", "order", null, `Memadatkan database: ${Math.round(before / 1048576)} MB menjadi ${Math.round(after / 1048576)} MB`);
    res.json({ before, after });
  } finally {
    compacting = false;
  }
}));

// Thumbnail lama (v1.8) dari PNG transparan bisa berlatar hitam. Browser superadmin memeriksa gambar master
// order-order ini, lalu mengunggah thumbnail baru berlatar putih jika memang transparan.
app.get("/api/admin/thumb-candidates", auth, allow("superadmin"), wrap(async (req, res) => {
  const q = await pool.query(`SELECT o.id AS order_id, m.id AS master_id FROM orders o
    JOIN order_images m ON m.order_id=o.id AND m.image_type='master'
    WHERE o.thumb_checked_at IS NULL AND m.data IS NOT NULL
      AND (substring(m.data from 1 for 4) = '\\x89504e47'::bytea OR substring(m.data from 9 for 4) = 'WEBP'::bytea)
    ORDER BY o.id`);
  res.json(q.rows);
}));
// Tandai order yang gambarnya sudah diperiksa (tidak transparan), supaya tidak diproses lagi.
app.post("/api/admin/thumb-checked", auth, allow("superadmin"), wrap(async (req, res) => {
  const ids = Array.isArray(req.body.order_ids) ? req.body.order_ids.map(V.idParam).filter(Boolean).slice(0, 2000) : [];
  if (ids.length) await pool.query("UPDATE orders SET thumb_checked_at=NOW() WHERE id = ANY($1::int[])", [ids]);
  res.json({ ok: true });
}));
app.post("/api/orders/:id/thumb", auth, allow("superadmin"), orderUpload, wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return bad(res, "ID order tidak valid.");
  const files = collectFiles(req);
  if (files.error) return bad(res, files.error);
  const t = files.list.find((x) => x.type === "thumb");
  if (!t || files.list.length !== 1) return bad(res, "Kirim satu thumbnail saja.");
  if (!(await pool.query("SELECT 1 FROM orders WHERE id=$1", [id])).rowCount) return bad(res, "Order tidak ditemukan.", 404);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM order_images WHERE order_id=$1 AND image_type='thumb'", [id]);
    await insertImages(client, id, [t]);
    await client.query("UPDATE orders SET thumb_checked_at=NOW() WHERE id=$1", [id]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  res.json({ ok: true });
}));

// ============================================================
// Gambar order (wajib login, jatah rate limit tersendiri)
// ============================================================
app.get("/api/images/:id", imageLimiter, auth, wrap(async (req, res) => {
  const id = V.idParam(req.params.id);
  if (!id) return res.status(400).end();
  const q = await pool.query("SELECT data, file_name FROM order_images WHERE id=$1", [id]);
  const img = q.rows[0];
  if (!img) return res.status(404).end();
  res.set("Cache-Control", "private, max-age=604800, immutable");
  res.set("X-Content-Type-Options", "nosniff");
  if (img.data) return res.type(V.sniffImage(img.data) || "application/octet-stream").send(img.data);
  const file = path.join(uploadDir, path.basename(img.file_name));
  if (file.startsWith(uploadDir + path.sep) && fs.existsSync(file)) return res.sendFile(file);
  res.status(404).end();
}));

// ============================================================
// Fallback & penangan error terakhir
// ============================================================
app.use("/api", (_, res) => bad(res, "Endpoint tidak ditemukan.", 404));
app.get("*", (req, res) => {
  // Aplikasi memakai routing #hash, jadi hanya "/" yang perlu halaman utama.
  // Alamat lain (misalnya /.env atau /server.js) dibalas 404, bukan halaman aplikasi.
  if (req.path !== "/" && req.path !== "/index.html") return res.status(404).type("text").send("Tidak ditemukan.");
  res.set("Cache-Control", "no-cache");
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
app.use((err, req, res, _next) => {
  if (err.type === "entity.too.large") return bad(res, "Data terlalu besar.", 413);
  if (err.type === "entity.parse.failed") return bad(res, "Format data tidak valid.");
  console.error("[ERROR]", req.method, req.path, err);
  const msg = dbErrorMessage(err);
  if (res.headersSent) return;
  bad(res, msg ? "Database sedang bermasalah. Coba lagi sebentar." : "Terjadi kesalahan server. Coba lagi.", msg ? 503 : 500);
});

// ============================================================
// Akun awal (dari .env) - hanya dibuat jika belum ada
// ============================================================
async function bootstrapAccounts() {
  const list = [
    ["SUPERADMIN", "Admin", process.env.SUPERADMIN_USERNAME || "admin", "superadmin"],
    ["HALIMAH", "Halimah", "halimah", "halimah"],
    ["REZA", "Reza", "reza", "production"],
    ["IKIM", "Ikim", "ikim", "production"]
  ];
  for (const [key, defName, rawUsername, role] of list) {
    const pw = process.env[`${key}_PASSWORD`];
    if (!pw) continue;
    const username = rawUsername.trim().toLowerCase();
    // Akun yang sudah ada tidak disentuh, dan password-nya tidak di-hash ulang (server cepat siap).
    // Akun yang pernah dihapus superadmin juga dilewati, supaya tidak "hidup lagi" dari .env saat restart.
    const exists = await pool.query("SELECT deleted_at FROM users WHERE LOWER(username)=$1 OR deleted_username=$1 LIMIT 1", [username]);
    if (exists.rowCount) {
      if (exists.rows[0].deleted_at) console.log(`[AKUN] ${username} sudah dihapus superadmin, tidak dibuat ulang dari .env. Hapus ${key}_PASSWORD dari .env.`);
      continue;
    }
    const em = V.email(process.env[`${key}_EMAIL`]);
    if (em.error || (mail.otpMode() !== "off" && !em.value)) {
      console.warn(`[AKUN] ${key}_EMAIL kosong/tidak valid. Akun ${username} tidak dibuat (login memakai kode OTP lewat email).`);
      continue;
    }
    const problem = role === "superadmin" ? V.adminPasswordProblem(pw, username) : V.passwordProblem(pw);
    if (problem) {
      console.warn(`[AKUN] ${key}_PASSWORD terlalu lemah, akun ${username} tidak dibuat: ${problem}`);
      continue;
    }
    const name = process.env[`${key}_NAME`] || defName;
    // Password dari .env hanya sementara: wajib diganti saat pertama masuk.
    const r = await pool.query(`INSERT INTO users(name, username, password_hash, role, email, must_change_password) VALUES($1,$2,$3,$4,$5,TRUE)
      ON CONFLICT DO NOTHING`, [name, username, await bcrypt.hash(pw, 12), role, em.value]);
    if (r.rowCount) console.log(`[DB] Akun ${username} (${role}) dibuat dari .env. Password wajib diganti saat pertama masuk.`);
  }
  const u = await pool.query("SELECT username, role, email FROM users WHERE active AND deleted_at IS NULL");
  console.log(`[DB] ${u.rows.length} akun aktif.`);
  if (!u.rows.some((x) => x.role === "superadmin")) console.warn("[AKUN] Belum ada superadmin. Isi SUPERADMIN_PASSWORD & SUPERADMIN_EMAIL di .env, atau jalankan: npm run create-admin");
  for (const row of u.rows) {
    if (mail.otpMode() !== "off" && !row.email) console.warn(`[AKUN] "${row.username}" belum punya email, jadi belum bisa masuk. ${row.role === "superadmin" ? "Jalankan: npm run set-email -- " + row.username + " <email>" : "Isi lewat menu Kelola Akun."}`);
  }
}

// Cek password demo dijalankan SETELAH server siap (bcrypt lambat, tidak boleh menahan halaman login).
async function warnDemoPasswords() {
  const demo = { order: "Order-demo-123", produksi1: "Produksi1-demo-123", produksi2: "Produksi2-demo-123", admin: "Admin-demo-12345", halimah: "halimah123", reza: "reza123", ikim: "ikim123" };
  const q = await pool.query("SELECT username, password_hash FROM users WHERE active AND deleted_at IS NULL AND LOWER(username) = ANY($1)", [Object.keys(demo)]);
  for (const row of q.rows) {
    if (await bcrypt.compare(demo[row.username.toLowerCase()], row.password_hash)) console.warn(`[KEAMANAN] Akun "${row.username}" masih memakai password demo. Ganti segera.`);
  }
}

// ============================================================
// Start: server langsung menerima koneksi, database disiapkan di belakang.
// ============================================================
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`LAXMI Production berjalan di http://localhost:${port}`));
(async function prepare(attempt = 1) {
  try {
    await migrate();
    await bootstrapAccounts();
    state.ready = true;
    state.error = null;
    warnDemoPasswords().catch(() => {});
    console.log(`[DB] Siap. Mode OTP: ${mail.otpMode()}${mail.otpMode() === "log" ? " (kode ditulis di log, hanya untuk uji coba)" : ""}`);
    if (mail.otpMode() === "email") mail.verifySmtp().then((ok) => ok && console.log("[EMAIL] SMTP terhubung."));
  } catch (e) {
    state.error = e;
    const why = dbErrorMessage(e) || e.message;
    console.error(`[DB] Gagal menyiapkan database${e.migration ? ` (migrasi ${e.migration})` : ""}: ${why}`);
    // Coba lagi otomatis (misalnya database baru saja menyala). /api/health tetap 503 selama gagal.
    const wait = Math.min(60, attempt * 5);
    console.error(`[DB] Mencoba lagi dalam ${wait} detik...`);
    setTimeout(() => prepare(attempt + 1), wait * 1000);
  }
})();
