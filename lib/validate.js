// Validasi input. Batas panjang di sini sama dengan atribut maxlength di form.
const LIMITS = {
  order_no: 40, customer_name: 120, wearer_name: 120, customer_phone: 30, size: 30, notes: 1000,
  extra: 200, urgent_reason: 500, cancel_reason: 300, folder_name: 60, folder_desc: 200,
  user_name: 120, username: 40, email: 160
};
const GARMENTS = ["Kemeja", "Jas", "Celana", "Jaket", "Vest", "Tuxedo"];
const JOB_TYPES = ["BARU", "REPAIR", "ALTERATION", "REMAKE"];
const ROLES = ["halimah", "production", "superadmin"];

function text(v, max, { required = false } = {}) {
  const s = String(v ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (required && !s) return { error: true };
  if (s.length > max) return { error: true, tooLong: true };
  return { value: s };
}

// Tanggal hari ini menurut zona waktu Jakarta (YYYY-MM-DD).
function todayJakarta() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function isoDate(v, { required = false, notBeforeToday = false } = {}) {
  if (!v) return required ? { error: true } : { value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: true };
  const d = new Date(v + "T00:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return { error: true };
  if (d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) return { error: true };
  if (notBeforeToday && v < todayJakarta()) return { error: true, past: true };
  return { value: v };
}

function phone(v) {
  const s = String(v ?? "").trim();
  if (!s) return { value: "" };
  if (s.length > LIMITS.customer_phone || !/^[+0-9][0-9 ()\-.]{5,}$/.test(s)) return { error: true };
  return { value: s };
}

function email(v, { required = false } = {}) {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return required ? { error: true } : { value: null };
  if (s.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return { error: true };
  return { value: s };
}

const idParam = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : null;
};

// Cek isi file sungguhan (magic bytes), bukan hanya label yang dikirim browser.
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

function passwordProblem(pw) {
  if (pw.length < 8 || pw.length > 200) return "Password minimal 8 karakter.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Password harus berisi huruf dan angka.";
  return null;
}

// Password superadmin (termasuk dari .env) lebih ketat: minimal 10 karakter, huruf besar, huruf kecil, angka.
function adminPasswordProblem(pw, username = "") {
  if (pw.length < 10 || pw.length > 200) return "Password superadmin minimal 10 karakter.";
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) return "Password superadmin harus berisi huruf besar, huruf kecil, dan angka.";
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return "Password tidak boleh memuat nama pengguna.";
  if (/^(password|admin|laxmi|qwerty|12345)/i.test(pw)) return "Password terlalu mudah ditebak.";
  return null;
}

module.exports = { LIMITS, GARMENTS, JOB_TYPES, ROLES, text, isoDate, phone, email, idParam, sniffImage, passwordProblem, adminPasswordProblem, todayJakarta };
