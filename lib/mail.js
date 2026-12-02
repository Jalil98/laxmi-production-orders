// Pengiriman email (kode OTP) lewat SMTP, misalnya akun email hosting noreply@domain-anda.com.
const nodemailer = require("nodemailer");
const { isTrue } = require("./db");

const SMTP_HOST = process.env.SMTP_HOST || "";
const configured = Boolean(SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

// OTP_MODE:
//   email = kirim kode lewat SMTP (wajib di production)
//   log   = kode ditulis di log server (hanya untuk uji coba di komputer sendiri)
//   off   = tanpa OTP (hanya untuk uji coba)
// Tanpa OTP_MODE: "email" jika SMTP diisi; jika tidak, "log" di komputer sendiri dan "email" di production
// (server production lalu menolak menyala sampai SMTP diisi, lihat configProblem()).
const IS_PROD = process.env.NODE_ENV === "production";
function otpMode() {
  const m = String(process.env.OTP_MODE || "").toLowerCase();
  if (["email", "log", "off"].includes(m)) return m;
  if (configured) return "email";
  return IS_PROD ? "email" : "log";
}

// Pengaturan yang tidak aman di production dihentikan sejak awal, bukan diam-diam dilonggarkan.
function configProblem() {
  const mode = otpMode();
  if (!IS_PROD) {
    if (mode === "email" && !configured) return "OTP_MODE=email tetapi SMTP_HOST, SMTP_USER, SMTP_PASS belum diisi. Isi SMTP, atau pakai OTP_MODE=log untuk uji coba.";
    return null;
  }
  if (mode !== "email") return `OTP_MODE=${mode} tidak boleh dipakai saat NODE_ENV=production. Isi SMTP_HOST, SMTP_USER, SMTP_PASS lalu set OTP_MODE=email.`;
  if (!configured) return "Login production wajib memakai kode OTP lewat email, tetapi SMTP_HOST, SMTP_USER, SMTP_PASS belum diisi. Server tidak dinyalakan.";
  return null;
}

const port = Number(process.env.SMTP_PORT) || 465;
const transporter = configured
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? isTrue(process.env.SMTP_SECURE) : port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000
    })
  : null;

const FROM = process.env.MAIL_FROM || (process.env.SMTP_USER ? `"LAXMI Production" <${process.env.SMTP_USER}>` : "");

function maskEmail(email) {
  const [u, d] = String(email || "").split("@");
  if (!d) return "";
  return `${u.slice(0, 2)}${"*".repeat(Math.max(1, u.length - 2))}@${d}`;
}

async function sendOtp(user, code) {
  const mode = otpMode();
  if (mode === "log") {
    console.warn(`[OTP] (mode uji) Kode untuk ${user.username}: ${code}`);
    return;
  }
  if (!transporter) throw new Error("SMTP belum diatur"); // jangan pernah diam-diam jatuh ke mode log
  await transporter.sendMail({
    from: FROM,
    to: user.email,
    subject: `Kode masuk LAXMI Production: ${code}`,
    text: `Halo ${user.name},\n\nKode masuk Anda: ${code}\nKode berlaku 10 menit. Jangan berikan kode ini kepada siapa pun.\n\nJika Anda tidak sedang masuk, abaikan email ini dan beri tahu admin.\n\nLAXMI Tailors`,
    html: `<div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;color:#142236">
      <h2 style="margin:0 0 12px;font-family:Georgia,serif">LAXMI Production</h2>
      <p>Halo ${escapeHtml(user.name)},</p>
      <p>Kode masuk Anda:</p>
      <p style="font-size:32px;letter-spacing:8px;font-weight:bold;background:#f5f2ec;padding:14px;text-align:center;border-radius:10px">${code}</p>
      <p>Kode berlaku <b>10 menit</b>. Jangan berikan kode ini kepada siapa pun.</p>
      <p style="color:#7c8490;font-size:13px">Jika Anda tidak sedang masuk, abaikan email ini dan beri tahu admin.</p></div>`
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function verifySmtp() {
  if (!transporter) return null;
  try {
    await transporter.verify();
    return true;
  } catch (e) {
    console.error("[EMAIL] Gagal terhubung ke SMTP:", e.message);
    return false;
  }
}

module.exports = { otpMode, configProblem, sendOtp, maskEmail, verifySmtp, smtpConfigured: configured };
