// Titik masuk aplikasi: login (password + OTP), navigasi, sesi.
import { $, $$, state, api, postJSON, on, toast, dialog, openModal, closeModal, loadAll, canCreate, canProduce, isSuper, ROLE_LABEL } from "./core.js";
import { showOrders, resetOrdersView } from "./orders.js";
import { showForm, formDirty, markFormClean } from "./form.js";
import { showSheet } from "./sheet.js";
import { renderProduction, productionDirty, discardProductionDrafts } from "./production.js";
import { showAdmin } from "./admin.js";
import "./camera.js";
import "./rabbit.js";

const PAGES = {
  orders: { el: "page-orders", title: "Daftar Order", nav: "orders" },
  new: { el: "page-form", title: "Order Baru", nav: "new", allow: () => canCreate() },
  edit: { el: "page-form", title: "Ubah Order", nav: "orders", allow: () => canCreate() },
  order: { el: "page-sheet", title: "Kartu Production Order", nav: "orders" },
  production: { el: "page-production", title: "Input Produksi", nav: "production", allow: () => canProduce() },
  admin: { el: "page-admin", title: "Kelola Akun", nav: "admin", allow: () => isSuper() }
};

// ============ Login ============
function showLogin(message = "") {
  $("#shell").hidden = true;
  $("#loginScreen").hidden = false;
  $("#loginForm").hidden = false;
  $("#otpForm").hidden = true;
  $("#loginMsg").textContent = message;
  $("#loginMsg").classList.toggle("error", false);
  $("#username").focus();
}
function loginMsg(text, isError = true) {
  $("#loginMsg").textContent = text;
  $("#loginMsg").classList.toggle("error", isError);
}
let resendTimer;
function showOtp(email, mode) {
  clearTimeout(bootTimer);
  $("#loginForm").hidden = true;
  $("#otpForm").hidden = false;
  $("#otpInfo").textContent = mode === "log"
    ? "Mode uji coba: kode tidak dikirim email, tetapi ditulis di jendela/log server."
    : `Kode 6 angka sudah dikirim ke ${email}. Cek juga folder Spam. Kode berlaku 10 menit.`;
  $("#otpCode").value = "";
  $("#otpCode").focus();
  loginMsg("", false);
  startResendCountdown(60);
}
function startResendCountdown(sec) {
  const b = $("#otpResend");
  clearInterval(resendTimer);
  let left = sec;
  const tick = () => {
    b.disabled = left > 0;
    b.textContent = left > 0 ? `Kirim ulang kode (${left})` : "Kirim ulang kode";
    if (left-- <= 0) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearTimeout(bootTimer); // pengguna sudah mencoba masuk: hentikan coba-lagi otomatis
  const username = $("#username").value.trim().toLowerCase();
  const password = $("#password").value;
  if (!username || !password) return loginMsg("Isi nama pengguna/email dan password.");
  const btn = $("#loginBtn");
  btn.disabled = true;
  btn.textContent = "Memproses...";
  loginMsg("", false);
  try {
    const d = await postJSON("/api/login", { username, password });
    $("#password").value = "";
    if (d.otp) showOtp(d.email, d.mode);
    else await enterApp(d.user, d.mustChangePassword);
  } catch (err) {
    loginMsg(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Masuk";
  }
});
$("#otpCode").addEventListener("input", () => {
  $("#otpCode").value = $("#otpCode").value.replace(/\D/g, "").slice(0, 6);
  if ($("#otpCode").value.length === 6) $("#otpForm").requestSubmit();
});
$("#otpForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("#otpCode").value;
  if (code.length !== 6) return loginMsg("Masukkan 6 angka kode.");
  const btn = $("#otpBtn");
  btn.disabled = true;
  try {
    const d = await postJSON("/api/login/otp", { code });
    clearInterval(resendTimer);
    await enterApp(d.user, d.mustChangePassword);
  } catch (err) {
    if (err.code === "OTP_RESTART") showLogin(err.message);
    else { loginMsg(err.message); $("#otpCode").select(); }
  } finally {
    btn.disabled = false;
  }
});
$("#otpResend").addEventListener("click", async () => {
  try {
    await postJSON("/api/login/otp/resend", {});
    loginMsg("Kode baru sudah dikirim.", false);
    startResendCountdown(60);
  } catch (err) {
    if (err.code === "OTP_RESTART") return showLogin(err.message);
    loginMsg(err.message);
    if (err.data?.wait) startResendCountdown(err.data.wait);
  }
});
$("#otpBack").addEventListener("click", async () => {
  await postJSON("/api/logout", {}).catch(() => {});
  clearInterval(resendTimer);
  showLogin("");
});

// ============ Masuk aplikasi ============
async function enterApp(user, mustChange) {
  // Halaman terakhir hanya dipulihkan untuk orang yang sama. Pengguna lain di perangkat ini mulai dari Daftar Order.
  let resume = null;
  try { resume = JSON.parse(sessionStorage.getItem("laxmi.resume") || "null"); } catch (e) { /* abaikan */ }
  sessionStorage.removeItem("laxmi.resume");
  const lastUser = sessionStorage.getItem("laxmi.lastUser");
  if (lastUser && lastUser !== user.username) {
    sessionStorage.removeItem("laxmi.lastFolder");
    resetOrdersView();
    history.replaceState(null, "", "#/orders");
  } else if (resume?.user === user.username && resume.hash) {
    history.replaceState(null, "", resume.hash);
  }
  sessionStorage.setItem("laxmi.lastUser", user.username);
  lastHash = location.hash;
  state.user = user;
  $("#loginScreen").hidden = true;
  $("#shell").hidden = false;
  $("#userName").textContent = user.name;
  $("#userAvatar").textContent = (user.name || "?").trim().charAt(0).toUpperCase();
  $("#userRole").textContent = `${user.name} · ${ROLE_LABEL[user.role] || user.role}`;
  // Tampilkan menu sesuai peran.
  $$("[data-role]").forEach((el) => {
    const r = el.dataset.role;
    el.hidden = (r === "admin" && !canCreate()) || (r === "produce" && !canProduce()) || (r === "super" && !isSuper());
  });
  if (mustChange) { openPasswordModal(true); return; }
  try {
    await loadAll();
  } catch (e) {
    toast(e.message, true);
  }
  route();
}

// ============ Navigasi (tombol Back browser berfungsi) ============
let lastHash = location.hash;
let ignoreNext = false;
// Pindah halaman di dalam aplikasi hanya diperingatkan untuk form order. Isian Input Produksi berupa draf yang
// tetap tersimpan saat pindah halaman (jumlahnya tampil di menu), jadi tidak perlu dialog dan tidak ada yang dibuang.
// Saat reload/tutup tab/keluar, keduanya diperingatkan karena draf hilang.
const formIsDirty = () => formDirty && !$("#page-form").hidden;
const anyDirty = () => formIsDirty() || productionDirty();
function discardAll() {
  markFormClean();
  discardProductionDrafts();
}

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const name = parts[0] || "orders";
  if (name === "orders") return { page: "orders", folder: parts[1] === "folder" ? Number(parts[2]) || null : null };
  if (name === "order" || name === "edit") return { page: name, id: Number(parts[1]) || null };
  return { page: PAGES[name] ? name : "orders" };
}

export function route() {
  if (!state.user) return;
  const r = parseHash();
  let def = PAGES[r.page];
  if (def.allow && !def.allow()) { location.replace("#/orders"); return; }
  for (const p of new Set(Object.values(PAGES).map((x) => x.el))) $("#" + p).hidden = p !== def.el;
  $("#pageTitle").textContent = def.title;
  document.title = `${def.title} · LAXMI Tailors`;
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === def.nav));
  $$("[data-nav]").forEach((a) => (a.dataset.nav === def.nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (r.page === "orders") showOrders({ folder: r.folder });
  else if (r.page === "new") showForm({ folder: sessionStorage.getItem("laxmi.lastFolder") || null });
  else if (r.page === "edit") showForm({ id: r.id });
  else if (r.page === "order") showSheet(r.id);
  else if (r.page === "production") renderProduction();
  else if (r.page === "admin") showAdmin();
  if (r.page === "orders") sessionStorage.setItem("laxmi.lastFolder", r.folder || "");
  $("#content").focus({ preventScroll: true });
  window.scrollTo(0, 0);
  lastHash = location.hash;
}

window.addEventListener("hashchange", async () => {
  if (ignoreNext) { ignoreNext = false; return; }
  if (formIsDirty()) {
    const target = location.hash;
    ignoreNext = true;
    history.replaceState(null, "", lastHash || "#/orders"); // kembali dulu ke halaman yang sedang diisi
    ignoreNext = false;
    const ok = await dialog({ title: "Tinggalkan halaman?", text: "Isian order belum disimpan. Jika pindah halaman, isian tersebut hilang.", ok: "Tinggalkan & buang isian", danger: true });
    if (!ok) return;
    markFormClean(); // hanya isian form order ini yang dibuang; draf Input Produksi tetap ada
    location.hash = target;
    return;
  }
  route();
});
// Peringatan saat reload/tutup tab ketika isian belum disimpan.
window.addEventListener("beforeunload", (e) => {
  if (anyDirty()) { e.preventDefault(); e.returnValue = ""; }
});

// ============ Menu akun ============
const userBtn = $("#userBtn"), userMenu = $("#userMenu");
userBtn.addEventListener("click", () => {
  const open = userMenu.hidden;
  userMenu.hidden = !open;
  userBtn.setAttribute("aria-expanded", String(open));
  if (open) userMenu.querySelector("button")?.focus();
});
document.addEventListener("click", (e) => { if (!e.target.closest(".user-menu")) { userMenu.hidden = true; userBtn.setAttribute("aria-expanded", "false"); } });
userMenu.addEventListener("keydown", (e) => { if (e.key === "Escape") { userMenu.hidden = true; userBtn.focus(); } });

$("#logoutBtn").addEventListener("click", logout);
async function logout() {
  const pd = productionDirty();
  const what = [formIsDirty() ? "isian order" : "", pd ? `isian Input Produksi (${pd} order)` : ""].filter(Boolean).join(" dan ");
  if (anyDirty() && !(await dialog({ title: "Keluar?", text: `Ada ${what} yang belum disimpan dan akan hilang.`, ok: "Keluar", danger: true }))) return;
  discardAll(); // supaya browser tidak menampilkan peringatan kedua saat halaman dimuat ulang
  await postJSON("/api/logout", {}).catch(() => {});
  // Muat ulang halaman agar semua tampilan (folder, pencarian, filter) kembali bersih untuk pengguna berikutnya.
  sessionStorage.clear();
  sessionStorage.setItem("laxmi.flash", "Anda sudah keluar.");
  location.replace("/");
}

// ============ Ganti password ============
function openPasswordModal(forced = false) {
  $("#pwForm").reset();
  $("#pwMsg").textContent = "";
  $("#pwNote").hidden = !forced;
  $("#pwLogout").hidden = !forced;
  // Aturan password mengikuti peran (sama dengan pengecekan di server).
  const admin = state.user?.role === "superadmin";
  $("#pwRule").textContent = admin ? "(superadmin: min. 10 karakter, huruf besar, huruf kecil, dan angka; tidak memuat nama pengguna)" : "(min. 8 karakter, huruf dan angka)";
  $("#pwNext").minLength = admin ? 10 : 8;
  openModal($("#pwModal"), { locked: forced });
}
$("#pwBtn").addEventListener("click", () => { userMenu.hidden = true; openPasswordModal(false); });
$("#pwLogout").addEventListener("click", logout);
$("#pwForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("#pwMsg");
  const next = $("#pwNext").value;
  if (next !== $("#pwNext2").value) { msg.textContent = "Ulangi password baru belum sama."; return; }
  $("#pwSave").disabled = true;
  try {
    await postJSON("/api/password", { current: $("#pwCurrent").value, next });
    const forced = $("#pwModal").dataset.locked === "1";
    closeModal($("#pwModal"), "saved");
    toast("Password berhasil diganti. Perangkat lain yang memakai akun ini sudah dikeluarkan.", false, 5000);
    if (forced) { await loadAll().catch((err) => toast(err.message, true)); route(); }
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    $("#pwSave").disabled = false;
  }
});

// ============ Sesi habis / wajib ganti password ============
on("session-expired", (message) => {
  if (!state.user) return;
  // Setelah masuk lagi, orang yang sama kembali ke halaman ini. Orang lain mulai dari Daftar Order.
  sessionStorage.setItem("laxmi.resume", JSON.stringify({ user: state.user.username, hash: location.hash }));
  discardAll();
  state.user = null;
  sessionStorage.setItem("laxmi.flash", message || "Sesi habis. Silakan masuk lagi.");
  location.replace("/");
});
on("must-change", () => { if (!$("#pwModal").hidden) return; openPasswordModal(true); });

// Data diperbarui saat kembali ke tab setelah lebih dari 1 menit (tanpa mengganggu isian).
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !state.user || Date.now() - state.loadedAt < 60000) return;
  if (anyDirty()) return;
  loadAll().catch(() => {});
});

// ============ Mulai ============
let bootTimer = null;
const loginStarted = () => !$("#otpForm").hidden || $("#loginBtn")?.disabled || Boolean(state.user);
(async function boot(attempt = 0) {
  bootTimer = null;
  if (attempt && loginStarted()) return; // pengguna sudah lanjut masuk/memasukkan kode: jangan ganggu
  const flash = sessionStorage.getItem("laxmi.flash");
  if (!attempt) sessionStorage.removeItem("laxmi.flash");
  try {
    const d = await api("/api/me", { quiet401: true });
    if (d.user) return enterApp(d.user, d.mustChangePassword);
    if (attempt && loginStarted()) return;
    showLogin(attempt ? "Server sudah siap. Silakan masuk." : flash || "");
  } catch (e) {
    // Server baru menyala / database belum siap: coba lagi otomatis, tidak perlu refresh manual.
    const wait = Math.min(15, 3 + attempt * 2);
    const why = e.status === 503 ? e.message : "Server belum bisa dihubungi.";
    if (attempt && loginStarted()) return;
    showLogin(`${why} Mencoba lagi otomatis dalam ${wait} detik...`);
    bootTimer = setTimeout(() => boot(attempt + 1), wait * 1000);
  }
})();
export { resetOrdersView };
