// Fungsi bersama untuk semua halaman.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const STATUS_LABEL = { incoming: "Menunggu input produksi", in_production: "Dalam produksi", completed: "Selesai", cancelled: "Dibatalkan" };
export const ROLE_LABEL = { halimah: "Admin order", production: "Produksi", superadmin: "Superadmin" };
export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Status aplikasi ----------
export const state = {
  user: null,
  orders: [],
  archived: null, // dimuat saat filter Arsip dipilih
  folders: [],
  loadedAt: 0
};
export const canCreate = (u = state.user) => ["halimah", "superadmin"].includes(u?.role);
export const canProduce = (u = state.user) => ["production", "superadmin"].includes(u?.role); // isi data produksi
export const canFinish = (u = state.user) => ["production", "superadmin", "halimah"].includes(u?.role); // tandai selesai
export const isSuper = (u = state.user) => u?.role === "superadmin";

// ---------- Event sederhana antar modul ----------
const bus = new EventTarget();
export const on = (name, fn) => bus.addEventListener(name, (e) => fn(e.detail));
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

// ---------- API ----------
export async function api(url, options = {}) {
  const { quiet401, ...opts } = options;
  let r;
  try {
    r = await fetch(url, { credentials: "same-origin", ...opts });
  } catch (e) {
    const err = new Error("Tidak bisa terhubung ke server. Periksa koneksi internet lalu coba lagi.");
    err.status = 0;
    throw err;
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(d.error || `Terjadi kesalahan (kode ${r.status}).`);
    err.status = r.status;
    err.code = d.code;
    err.data = d;
    if (r.status === 401 && ["SESSION", "INACTIVE"].includes(d.code) && !quiet401) emit("session-expired", err.message);
    if (r.status === 403 && d.code === "MUST_CHANGE") emit("must-change");
    throw err;
  }
  return d;
}
export const postJSON = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

// Ganti satu order di data lokal tanpa memuat ulang semuanya.
export function patchOrder(o) {
  if (!o) return;
  for (const key of ["orders", "archived"]) {
    const arr = state[key];
    if (!arr) continue;
    const i = arr.findIndex((x) => x.id === o.id);
    const belongs = key === "archived" ? Boolean(o.archived_at) : !o.archived_at;
    if (i >= 0 && belongs) arr[i] = o;
    else if (i >= 0) arr.splice(i, 1);
    else if (belongs) arr.unshift(o);
  }
  emit("orders-changed", { id: o.id });
}
export function removeOrder(id) {
  state.orders = state.orders.filter((o) => o.id !== id);
  if (state.archived) state.archived = state.archived.filter((o) => o.id !== id);
  emit("orders-changed", { id });
}
export const findOrder = (id) => state.orders.find((o) => o.id === id) || state.archived?.find((o) => o.id === id) || null;
export const folderById = (id) => state.folders.find((f) => f.id === id);

export async function loadAll() {
  const [orders, folders] = await Promise.all([api("/api/orders"), api("/api/folders")]);
  state.orders = orders;
  state.folders = folders;
  if (state.archived) state.archived = await api("/api/orders?archived=1");
  state.loadedAt = Date.now();
  emit("data");
}
export async function loadFolders() {
  state.folders = await api("/api/folders");
  emit("data");
}

// ---------- Tanggal ----------
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const toDate = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const fmtDate = (iso) => (iso ? toDate(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-");
export const fmtDateLong = (iso) => (iso ? toDate(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "-");
export const fmtDateTime = (ts) => (ts ? new Date(ts).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
export function daysLeft(iso) {
  if (!iso) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((toDate(iso) - t) / 86400000);
}
export function dueBadge(o) {
  if (["completed", "cancelled"].includes(o.status)) return "";
  const n = daysLeft(o.delivery_date);
  if (n === null) return "";
  if (n < 0) return `<span class="due due-late">Lewat ${-n} hari</span>`;
  if (n === 0) return '<span class="due due-soon">Hari ini</span>';
  if (n <= 3) return `<span class="due due-soon">H-${n}</span>`;
  return `<span class="due">H-${n}</span>`;
}
export const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

// ---------- Notifikasi ----------
let toastTimer;
export function toast(message, isError = false, ms = 3600) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.toggle("error", !!isError);
  t.hidden = false;
  t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove("show"); setTimeout(() => (t.hidden = true), 250); }, ms);
}

// ---------- Modal dengan focus trap ----------
const modalStack = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
export function openModal(el, { locked = false, onClose } = {}) {
  if (modalStack.some((m) => m.el === el)) return;
  modalStack.push({ el, locked, onClose, opener: document.activeElement });
  el.hidden = false;
  el.dataset.locked = locked ? "1" : "";
  $$("[data-close]", el).forEach((b) => (b.hidden = locked));
  for (const id of ["shell", "loginScreen"]) $("#" + id).inert = true;
  modalStack.slice(0, -1).forEach((m) => (m.el.inert = true));
  requestAnimationFrame(() => {
    const first = $("[autofocus]", el) || $$(FOCUSABLE, el).find((x) => x.offsetParent !== null && !x.closest("[data-close]"));
    (first || el).focus?.();
  });
}
export function closeModal(el, reason) {
  const i = modalStack.findIndex((m) => m.el === el);
  if (i < 0) return;
  const [m] = modalStack.splice(i, 1);
  el.hidden = true;
  if (modalStack.length) modalStack[modalStack.length - 1].el.inert = false;
  else for (const id of ["shell", "loginScreen"]) $("#" + id).inert = false;
  m.onClose?.(reason);
  m.opener?.focus?.();
}
export const topModal = () => modalStack[modalStack.length - 1];
document.addEventListener("keydown", (e) => {
  const m = topModal();
  if (!m) return;
  if (e.key === "Escape" && !m.locked) { e.preventDefault(); closeModal(m.el, "escape"); }
  if (e.key === "Tab") {
    const items = $$(FOCUSABLE, m.el).filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!m.el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  }
});
document.addEventListener("click", (e) => {
  const m = topModal();
  if (!m) return;
  if (e.target === m.el && !m.locked) closeModal(m.el, "backdrop");
  if (e.target.closest("[data-close]") && m.el.contains(e.target)) closeModal(m.el, "close");
});

// Dialog konfirmasi / input / tampilkan rahasia (pengganti confirm & prompt bawaan browser).
export function dialog({ title, text = "", ok = "OK", cancel = "Batal", danger = false, input = null, secret = null }) {
  return new Promise((resolve) => {
    const el = $("#dialogModal");
    $("#dialogTitle").textContent = title;
    $("#dialogText").textContent = text;
    const okBtn = $("#dialogOk");
    okBtn.textContent = ok;
    okBtn.classList.toggle("danger-solid", danger);
    $("#dialogCancel").hidden = cancel === null;
    $("#dialogCancel").textContent = cancel || "";
    const wrap = $("#dialogInputWrap"), inp = $("#dialogInput");
    wrap.hidden = !input;
    if (input) {
      $("#dialogInputLabel").textContent = input.label;
      inp.type = input.type || "text";
      inp.value = input.value ?? "";
      inp.maxLength = input.maxLength || 300;
      inp.placeholder = input.placeholder || "";
    }
    $("#dialogSecret").hidden = !secret;
    if (secret) $("#dialogSecretText").textContent = secret;
    let result = null;
    const form = $("#dialogForm");
    const submit = (e) => { e.preventDefault(); result = input ? inp.value : true; closeModal(el, "ok"); };
    const cancelFn = () => closeModal(el, "cancel");
    form.addEventListener("submit", submit, { once: true });
    $("#dialogCancel").addEventListener("click", cancelFn, { once: true });
    openModal(el, {
      onClose: () => {
        form.removeEventListener("submit", submit);
        $("#dialogCancel").removeEventListener("click", cancelFn);
        resolve(result === null ? (input ? null : false) : result);
      }
    });
    if (input) requestAnimationFrame(() => inp.focus());
  });
}
$("#dialogCopy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("#dialogSecretText").textContent);
    $("#dialogCopy").textContent = "Tersalin";
    setTimeout(() => ($("#dialogCopy").textContent = "Salin"), 1500);
  } catch (e) { /* clipboard tidak tersedia */ }
});

// ---------- Menu aksi (popover) ----------
let menuOpener = null;
let menuOpenedAt = 0;
export function openMenu(anchor, items) {
  const menu = $("#actionMenu");
  menu.innerHTML = items.filter(Boolean).map((it, i) => it === "-" ? '<hr>' :
    `<button type="button" role="menuitem" data-mi="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  const list = items.filter(Boolean);
  menu.onclick = (e) => {
    const b = e.target.closest("[data-mi]");
    if (!b) return;
    closeMenu();
    list[Number(b.dataset.mi)].run();
  };
  menu.style.left = "0px"; menu.style.top = "0px";
  menu.hidden = false;
  menuOpenedAt = performance.now();
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
  menuOpener = anchor;
  anchor.setAttribute("aria-expanded", "true");
  menu.querySelector("button")?.focus({ preventScroll: true });
}
export function closeMenu() {
  const menu = $("#actionMenu");
  if (menu.hidden) return;
  menu.hidden = true;
  menuOpener?.setAttribute("aria-expanded", "false");
}
document.addEventListener("click", (e) => {
  if (!$("#actionMenu").hidden && !e.target.closest("#actionMenu") && e.target !== menuOpener && !menuOpener?.contains(e.target)) closeMenu();
});
document.addEventListener("keydown", (e) => {
  const menu = $("#actionMenu");
  if (menu.hidden) return;
  if (e.key === "Escape") { closeMenu(); menuOpener?.focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const items = $$("button", menu);
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }
});
window.addEventListener("resize", closeMenu);
window.addEventListener("scroll", (e) => {
  // Abaikan scroll yang terjadi sesaat setelah menu dibuka (scroll susulan dari klik/tap) dan scroll di dalam menu.
  if (performance.now() - menuOpenedAt < 350 || e.target?.closest?.("#actionMenu")) return;
  closeMenu();
}, true);

// ---------- Muat skrip pihak ketiga hanya saat dibutuhkan ----------
const scripts = new Map();
export function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { scripts.delete(src); reject(new Error("Gagal memuat library. Periksa koneksi.")); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(src);
}

export function debounce(fn, ms = 160) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---------- Riwayat: detail "dari ... menjadi ..." ----------
const AUDIT_FIELD = {
  order_no: "Nomor bon", customer_name: "Nama customer", customer_phone: "Nomor HP", wearer_name: "Nama pemakai",
  garment_type: "Jenis pakaian", delivery_date: "Tanggal kirim", size: "Ukuran", quantity: "Jumlah", notes: "Catatan",
  extra_1: "Extra 1", extra_2: "Extra 2", job_type: "Jenis pekerjaan", needs_fitting: "Perlu fitting", fitting_date: "Tanggal fitting",
  followup_date: "Tanggal follow up", urgent: "Urgent", urgent_reason: "Alasan urgent"
};
function auditValue(v) {
  if (v === null || v === undefined || v === "") return "(kosong)";
  if (v === true) return "Ya";
  if (v === false) return "Tidak";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtDate(s);
  return s.length > 160 ? s.slice(0, 160) + "…" : s;
}
export function auditDetailHTML(details) {
  const b = details?.before, a = details?.after;
  if (!b || !a) return "";
  const keys = Object.keys(a).filter((k) => k in AUDIT_FIELD || k in b);
  if (!keys.length) return "";
  return `<ul class="h-diff">${keys.map((k) => `<li><span>${esc(AUDIT_FIELD[k] || k)}:</span> <s>${esc(auditValue(b[k]))}</s> → <b>${esc(auditValue(a[k]))}</b></li>`).join("")}</ul>`;
}
