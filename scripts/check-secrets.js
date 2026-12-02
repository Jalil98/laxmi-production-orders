#!/usr/bin/env node
// Pemeriksa sebelum commit/push: memastikan tidak ada file rahasia atau data pribadi yang ikut ke GitHub.
//
//   npm run check:secrets            -> periksa semua file yang dilacak git (atau semua file proyek jika belum ada git)
//   node scripts/check-secrets.js --staged   -> hanya file yang akan di-commit (dipakai hook pre-commit)
//
// Keluar dengan kode 1 jika menemukan masalah, sehingga commit/push dibatalkan.
// Tanpa dependensi tambahan.
"use strict";
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const staged = process.argv.includes("--staged");
const MAX_BYTES = 5 * 1024 * 1024;

// File yang TIDAK BOLEH ada di repositori, apa pun isinya.
const FORBIDDEN_FILES = [
  [/(^|\/)\.env$/, "file .env berisi password & kunci rahasia"],
  [/(^|\/)\.env\.(?!example$)[^/]+$/, "salinan .env (misalnya .env.backup-asli, .env.local)"],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, "kunci privat / sertifikat"],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/, "kunci SSH"],
  [/^(?!db\/migrations\/\d{3}_[\w-]+\.sql$).*\.(sql|dump|backup|bak|sqlite|db)$/i, "backup/dump database (bisa berisi data customer & staf). Hanya db/migrations/NNN_*.sql yang boleh"],
  [/\.(csv|xlsx|xls)$/i, "ekspor data (bisa berisi nama & nomor HP customer)"],
  [/(^|\/)uploads(\/|$)/, "folder uploads (foto order asli)"],
  [/(^|\/)backups?\//, "folder backup"],
  [/(^|\/)Production-Order-[^/]*\.(pdf|jpe?g|png)$/i, "kartu Production Order hasil unduhan (data customer asli)"],
  [/(^|\/)node_modules(\/|$)/, "node_modules (dipasang lewat npm install, bukan di-commit)"],
  [/(^|\/)\.npmrc$/, ".npmrc (bisa berisi token npm)"]
];

// Pola isi yang mencurigakan.
const CONTENT_RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "kunci privat"],
  [/\b(?:postgres(?:ql)?|mysql):\/\/[^:\s/"'`]+:(?!PASSWORD|password|ci-|\$\{|<)[^@\s"'`]{3,}@/i, "alamat database lengkap dengan password"],
  [/^\s*(SESSION_SECRET|SMTP_PASS|DATABASE_URL|[A-Z]+_PASSWORD)\s*=\s*(?!\s*$)(?!['"]?(PASSWORD_DB|postgresql:\/\/postgres:PASSWORD_DB|alamat-|<))\S{6,}/m, "nilai rahasia .env tertulis di file"],
  [/\bghp_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/, "token GitHub"],
  [/\bAKIA[0-9A-Z]{16}\b/, "kunci akses AWS"],
  [/\bsk_(live|test)_[A-Za-z0-9]{20,}\b/, "kunci API (Stripe/sejenis)"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "token Slack"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "kunci API Google"],
  [/\bk3366427\b|\biix\d{4}\.idcloudhost\.com\b/i, "nama akun / server hosting asli"]
];
// Data pribadi: nomor HP Indonesia dan email asli (selain contoh). Hanya diperiksa di file teks.
const PHONE = /(?<![\d-])(?:\+62|62|0)8[1-9][0-9][\s.-]?\d{3,4}[\s.-]?\d{3,5}(?![\d-])/g;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const EMAIL_OK_LOCAL = /^(noreply|no-reply|produksi)@/i; // alamat sistem/peran, bukan pribadi
const EMAIL_OK_DOMAINS = /^(example\.(com|org|net)|domain-anda\.com|domain\.com|noreply\.github\.com|users\.noreply\.github\.com)$/i;
const PHONE_OK = /0000/; // nomor contoh di dokumentasi memakai 0000
const TEXT_EXT = /\.(js|cjs|mjs|json|md|txt|html|css|sql|yml|yaml|env|example|bat|sh|ps1|svg)$|(^|\/)(\.gitignore|\.gitattributes|Procfile)$/i;
const SKIP_CONTENT = new Set(["package-lock.json", "scripts/check-secrets.js"]);

function gitFiles() {
  try {
    const cmd = staged ? "git diff --cached --name-only --diff-filter=ACMR" : "git ls-files";
    return execSync(cmd, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
  } catch (e) {
    return null; // belum ada git: periksa semua file proyek
  }
}
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === ".git" || name === "node_modules") continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(path.relative(ROOT, full).split(path.sep).join("/"));
  }
  return out;
}

const files = gitFiles() ?? walk(ROOT);
const problems = [];
const warnings = [];
for (const f of files) {
  for (const [re, why] of FORBIDDEN_FILES) if (re.test(f)) problems.push(`${f}: ${why}`);
  const full = path.join(ROOT, f);
  if (!fs.existsSync(full)) continue;
  const size = fs.statSync(full).size;
  if (size > MAX_BYTES) problems.push(`${f}: file terlalu besar (${(size / 1048576).toFixed(1)} MB). Foto/berkas besar jangan di-commit.`);
  if (!TEXT_EXT.test(f) || SKIP_CONTENT.has(f) || size > MAX_BYTES) continue;
  const text = fs.readFileSync(full, "utf8");
  for (const [re, why] of CONTENT_RULES) if (re.test(text) && !(f === ".env.example" && why.startsWith("nilai rahasia"))) problems.push(`${f}: ${why}`);
  if (f === ".env.example") {
    for (const line of text.split("\n")) {
      const m = line.match(/^\s*(SESSION_SECRET|SMTP_PASS|[A-Z]+_PASSWORD)\s*=\s*(\S+)/);
      if (m) problems.push(`.env.example: ${m[1]} harus dikosongkan (contoh tidak boleh berisi password asli)`);
    }
  }
  for (const m of text.matchAll(PHONE)) if (!PHONE_OK.test(m[0])) warnings.push(`${f}: kemungkinan nomor HP asli "${m[0]}"`);
  for (const m of text.matchAll(EMAIL)) {
    const dom = m[1].toLowerCase();
    if (EMAIL_OK_DOMAINS.test(dom) || EMAIL_OK_LOCAL.test(m[0]) || /\.(png|jpe?g|webp|svg|woff2?)$/i.test(m[0]) || /^@?fontsource/.test(dom) || dom.endsWith(".min.js")) continue;
    warnings.push(`${f}: alamat email "${m[0]}" (pastikan bukan email pribadi)`);
  }
}

const uniq = (a) => [...new Set(a)];
if (warnings.length) {
  console.warn("\nPERHATIAN (cek manual, tidak membatalkan):");
  uniq(warnings).forEach((w) => console.warn("  - " + w));
}
if (problems.length) {
  console.error("\nDIBATALKAN: ditemukan file/isi yang tidak boleh masuk GitHub:");
  uniq(problems).forEach((p) => console.error("  - " + p));
  console.error("\nHapus dari commit:  git rm --cached <file>   lalu pastikan polanya ada di .gitignore.");
  console.error("Jika sebuah password/kunci sempat ter-push, anggap sudah bocor: GANTI password/kunci tersebut.\n");
  process.exit(1);
}
console.log(`Pemeriksaan keamanan lolos (${files.length} file diperiksa${staged ? ", hanya yang akan di-commit" : ""}).`);
