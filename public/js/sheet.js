// Kartu Production Order A4: tampilan, unduh JPG/PDF (satu atau banyak), cetak, riwayat.
import { $, esc, api, on, toast, dialog, findOrder, canCreate, fmtDateLong, fmtDateTime, STATUS_LABEL, loadScript, auditDetailHTML } from "./core.js";

const PRINT_RATIO = 3.2; // ~300 dpi untuk A4 selebar 794 px
const A4 = { w: 2480, h: 3508 };
let current = null;

const loadImage = (src) => new Promise((resolve, reject) => {
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = () => reject(new Error("Foto gagal dimuat"));
  im.src = src;
});

// Foto digambar ke <canvas> dengan perhitungan proporsi sendiri (html2canvas tidak mendukung object-fit).
async function drawFit(box) {
  const w = box.clientWidth, h = box.clientHeight;
  if (!w || !h) return;
  const im = await loadImage(box.dataset.src);
  const c = document.createElement("canvas");
  c.width = Math.round(w * PRINT_RATIO);
  c.height = Math.round(h * PRINT_RATIO);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const iw = im.naturalWidth, ih = im.naturalHeight;
  if (box.dataset.fit === "cover") {
    const s = Math.max(c.width / iw, c.height / ih);
    const sw = c.width / s, sh = c.height / s;
    ctx.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  } else {
    const pad = 10 * PRINT_RATIO;
    const s = Math.min((c.width - pad * 2) / iw, (c.height - pad * 2) / ih);
    ctx.drawImage(im, (c.width - iw * s) / 2, (c.height - ih * s) / 2, iw * s, ih * s);
  }
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", box.dataset.alt || "Foto order");
  box.replaceChildren(c);
}

function sheetHTML(o) {
  const imgs = o.images || [];
  const master = imgs.find((i) => i.type === "master");
  const sketch = imgs.find((i) => i.type === "sketch");
  let details = imgs.filter((i) => i.type === "detail");
  const right = sketch || details[0];
  if (!sketch && details.length) details = details.slice(1);
  const fit = (x, alt, mode = "contain") => (x ? `<div class="sh-fit" data-src="${esc(x.url)}" data-fit="${mode}" data-alt="${esc(alt)}"></div>` : "");
  const p = o.production || {};
  const notes = String(o.notes || "").trim();
  const prodRows = [
    ["Jenis pekerjaan", p.job_type || "-"],
    ["Extra 1", p.extra_1 || "-"],
    ["Extra 2", p.extra_2 || "-"],
    ["Fitting", p.needs_fitting ? (p.fitting_date ? fmtDateLong(p.fitting_date) : "Ya") : "Tidak"],
    ["Follow up", p.followup_date ? fmtDateLong(p.followup_date) : "-"]
  ];
  return `
    <div class="sh-head">
      <div class="sh-logo"><img class="sh-logo-img" src="/img/logo-laxmi-gold.webp" alt="Laxmi Tailors"></div>
      <div class="sh-title"><b>Production Order</b>${o.order_no ? `<span>No. ${esc(o.order_no)}</span>` : ""}</div>
      <div class="sh-date"><span>Tanggal Kirim</span><b>${esc(fmtDateLong(o.delivery_date))}</b></div>
    </div>
    ${p.urgent ? `<div class="sh-urgent"><b>URGENT</b>${p.urgent_reason ? ` · ${esc(p.urgent_reason)}` : ""}</div>` : ""}
    <div class="sh-main">
      <div class="sh-img">${fit(master, "Gambar master") || '<p class="sh-empty">Gambar master tidak ada</p>'}</div>
      <div class="sh-img sketch">${fit(right, "Sketsa") || '<p class="sh-empty">Belum ada sketsa atau foto detail</p>'}</div>
    </div>
    ${details.length ? `<p class="sh-label">Foto detail &amp; pola penjahit</p><div class="sh-thumbs">${details.slice(0, 10).map((d) => `<div class="sh-thumb">${fit(d, "Foto detail", "cover")}</div>`).join("")}</div>` : ""}
    <div class="sh-tables">
      <table class="sh-table"><tbody>
        <tr><th scope="row">Nama Pelanggan</th><td>${esc(o.customer_name)}</td></tr>
        <tr><th scope="row">Nama Pemakai</th><td><b>${esc(String(o.wearer_name || "").toUpperCase())}</b></td></tr>
        <tr><th scope="row">Jenis Pakaian</th><td>${esc(o.garment_type)}</td></tr>
        <tr><th scope="row">Ukuran</th><td>${esc(o.size)} (${esc(o.quantity)} pcs)</td></tr>
      </tbody></table>
      <table class="sh-table"><tbody>${prodRows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table>
    </div>
    <div class="sh-notes"><span class="sh-notes-label">Catatan</span><div class="sh-notes-text">${notes ? esc(notes) : "-"}</div></div>
    <div class="sh-foot"><span>Dibuat ${esc(fmtDateTime(o.created_at))}${o.created_by_name ? ` oleh ${esc(o.created_by_name)}` : ""}</span><span>${esc(STATUS_LABEL[o.status] || "")}</span></div>
    ${o.status === "cancelled" ? '<div class="sh-stamp">DIBATALKAN</div>' : ""}`;
}

// Catatan & alasan urgent SELALU tampil utuh: ruang foto mengecil dulu, lalu huruf mengecil, lalu catatan
// dibagi dua kolom. Jika tetap tidak muat (sangat jarang), kartu diberi tanda jelas "catatan terpotong".
const overflowing = (el) => el.scrollHeight > el.clientHeight + 1;
function fitText(el) {
  const notes = el.querySelector(".sh-notes");
  const urgent = el.querySelector(".sh-urgent");
  const steps = [
    [13, 14, false], [12, 13, false], [11, 12, false], [10, 11, false], [10.5, 11, true], [9.5, 10, true], [9, 9.5, true], [8.5, 9, true]
  ];
  for (const [noteSize, urgentSize, twoCols] of steps) {
    notes.style.fontSize = noteSize + "px";
    notes.classList.toggle("cols", twoCols);
    if (urgent) urgent.style.fontSize = urgentSize + "px";
    if (!overflowing(el)) return false;
  }
  // Tetap tidak muat: kotak catatan dipendekkan pas sampai batas halaman, lalu tanda TERPOTONG ditaruh di dasar
  // kotak (di dalam area yang terlihat), sehingga ikut tampil di layar, PDF, dan cetak.
  notes.classList.add("truncated");
  const over = el.scrollHeight - el.clientHeight;
  notes.style.maxHeight = Math.max(60, notes.offsetHeight - over - 2) + "px";
  notes.insertAdjacentHTML("beforeend", '<span class="sh-notes-cut">CATATAN TERPOTONG. Lihat catatan lengkap di aplikasi.</span>');
  // Isi catatan mengalir berurutan: kolom 1 penuh dulu, lalu kolom 2. Sisanya (yang tidak muat) di akhir catatan,
  // bukan baris di tengah yang hilang.
  const text = notes.querySelector(".sh-notes-text");
  const cutH = notes.querySelector(".sh-notes-cut").offsetHeight;
  text.style.height = Math.max(20, notes.clientHeight - text.offsetTop - cutH - 4) + "px";
  text.style.columnFill = "auto";
  text.style.overflow = "hidden";
  return true;
}

// Render ke elemen, gambar semua foto. Hasil: jumlah foto gagal & apakah catatan terpotong.
async function renderInto(el, o) {
  el.innerHTML = sheetHTML(o);
  await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const truncated = fitText(el); // sebelum foto digambar, karena ukuran foto mengikuti sisa ruang
  const results = await Promise.allSettled([...el.querySelectorAll(".sh-fit")].map((b) => drawFit(b).catch((e) => {
    b.innerHTML = '<p class="sh-empty">Foto gagal dimuat</p>';
    throw e;
  })));
  return { failed: results.filter((r) => r.status === "rejected").length, truncated };
}

// Skala tampilan di layar kecil (kartu tetap A4 asli untuk unduhan).
function fitToScreen() {
  const stage = $("#sheetStage"), scaleBox = $("#sheetScale");
  const s = Math.min(1, (stage.clientWidth - 2) / 796);
  scaleBox.style.transform = s < 1 ? `scale(${s})` : "";
  stage.style.height = s < 1 ? `${Math.ceil(1125 * s)}px` : "";
}
window.addEventListener("resize", () => { if (!$("#page-sheet").hidden) fitToScreen(); });

let renderToken = 0;
let failedPhotos = 0;
let notesCut = false;
let rendering = null; // promise render kartu yang sedang berjalan (unduh menunggu ini selesai)
export function showSheet(id) {
  rendering = doShowSheet(id);
  return rendering;
}
async function doShowSheet(id) {
  const token = ++renderToken;
  $("#sheetMsg").textContent = "Memuat kartu...";
  let o = findOrder(id);
  if (!o) {
    try { o = await api(`/api/orders/${id}`); } catch (e) { $("#sheet").innerHTML = `<p class="sh-empty">${esc(e.message)}</p>`; return; }
  }
  current = o;
  $("#sheetEdit").hidden = !canCreate() || o.status === "cancelled";
  $("#sheetEdit").href = `#/edit/${o.id}`;
  fitToScreen();
  const r = await renderInto($("#sheet"), o);
  if (token !== renderToken) return;
  failedPhotos = r.failed;
  notesCut = r.truncated;
  $("#sheetMsg").textContent = [
    r.failed ? `${r.failed} foto gagal dimuat. Muat ulang halaman sebelum mengunduh.` : "",
    r.truncated ? "Catatan terlalu panjang untuk satu halaman A4 dan ditandai TERPOTONG di kartu. Ringkas catatannya." : ""
  ].filter(Boolean).join(" ");
  loadHistory(o.id);
}
on("orders-changed", ({ id } = {}) => { if (!$("#page-sheet").hidden && current && id === current.id) { const o = findOrder(id); if (o) showSheet(id); } });

async function loadHistory(id) {
  const list = $("#historyList");
  list.innerHTML = '<li class="muted">Memuat...</li>';
  try {
    const rows = await api(`/api/audit?entity=order&id=${id}`);
    list.innerHTML = rows.map((r) => `<li><span class="h-time">${esc(fmtDateTime(r.created_at))}</span><b>${esc(r.who || "Sistem")}</b> ${esc(r.summary)}${auditDetailHTML(r.details)}</li>`).join("") || '<li class="muted">Belum ada riwayat.</li>';
  } catch (e) {
    list.innerHTML = `<li class="muted">${esc(e.message)}</li>`;
  }
}

async function ensureLibs() {
  await loadScript("/vendor/html2canvas.min.js");
  await loadScript("/vendor/jspdf.umd.min.js");
}

async function capture(el) {
  await document.fonts.ready;
  const canvas = await window.html2canvas(el, { scale: A4.w / el.offsetWidth, backgroundColor: "#ffffff", useCORS: true, logging: false });
  const c = document.createElement("canvas");
  c.width = A4.w; c.height = A4.h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}
const fileName = (o, ext) => `Production-Order-${String(o.order_no || `${o.wearer_name}-${o.delivery_date}`).replace(/[^a-z0-9-_]+/gi, "_")}.${ext}`;
function saveBlob(dataUrl, name) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadCurrent(kind) {
  if (!current) return;
  const msg = $("#sheetMsg");
  const btns = [$("#dlJpg"), $("#dlPdf")];
  if (rendering) {
    // Tunggu semua foto selesai digambar dulu, supaya tidak ada foto kosong di file.
    btns.forEach((b) => (b.disabled = true));
    msg.textContent = "Menunggu foto selesai dimuat...";
    await rendering.catch(() => {});
    btns.forEach((b) => (b.disabled = false));
  }
  if (notesCut && !(await dialog({ title: "Catatan terpotong", text: "Catatan order ini terlalu panjang untuk satu halaman A4, sebagian tidak ikut di file. Tetap unduh?", ok: "Tetap unduh" }))) return;
  if (failedPhotos) {
    const ok = await dialog({ title: "Ada foto yang gagal dimuat", text: `${failedPhotos} foto tidak tampil di kartu. Tetap unduh tanpa foto tersebut?`, ok: "Tetap unduh" });
    if (!ok) return;
  }
  btns.forEach((b) => (b.disabled = true));
  msg.textContent = "Menyiapkan file...";
  const scaleBox = $("#sheetScale");
  const prev = scaleBox.style.transform;
  try {
    await ensureLibs();
    scaleBox.style.transform = ""; // tangkap kartu dalam ukuran asli
    const canvas = await capture($("#sheet"));
    if (kind === "jpg") saveBlob(canvas.toDataURL("image/jpeg", 0.92), fileName(current, "jpg"));
    else {
      const pdf = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, 210, 297);
      pdf.save(fileName(current, "pdf"));
    }
    msg.textContent = failedPhotos ? `File diunduh, tetapi ${failedPhotos} foto tidak ikut.` : "File berhasil diunduh.";
  } catch (e) {
    console.error(e);
    msg.textContent = e.message || "Gagal membuat file.";
  } finally {
    scaleBox.style.transform = prev;
    btns.forEach((b) => (b.disabled = false));
  }
}
$("#dlJpg").addEventListener("click", () => downloadCurrent("jpg"));
$("#dlPdf").addEventListener("click", () => downloadCurrent("pdf"));
$("#sheetPrint").addEventListener("click", async () => {
  if (rendering) await rendering.catch(() => {});
  if (notesCut && !(await dialog({ title: "Catatan terpotong", text: "Catatan order ini terlalu panjang untuk satu halaman A4, sebagian tidak ikut tercetak. Tetap cetak?", ok: "Tetap cetak" }))) return;
  window.print();
});
$("#sheetBack").addEventListener("click", () => { if (history.length > 1) history.back(); else location.hash = "#/orders"; });

// Unduh banyak kartu sekaligus menjadi satu PDF (satu halaman A4 per order).
let bulkBusy = false;
export const bulkBusyNow = () => bulkBusy;
export async function bulkDownload(orders) {
  if (!orders.length || bulkBusy) return; // dikunci selama proses, klik dua kali tidak membuat dua PDF
  bulkBusy = true;
  const bulkBtn = $("#bulkPdfBtn");
  if (bulkBtn) { bulkBtn.disabled = true; bulkBtn.dataset.label = bulkBtn.textContent; bulkBtn.textContent = "Menyiapkan PDF..."; }
  const stage = $("#bulkStage");
  const el = document.createElement("div");
  el.className = "sheet";
  stage.replaceChildren(el);
  let failed = 0;
  const cut = [];
  try {
    toast(`Menyiapkan ${orders.length} kartu...`, false, 60000);
    await ensureLibs();
    const pdf = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    for (let i = 0; i < orders.length; i++) {
      toast(`Menyiapkan kartu ${i + 1} dari ${orders.length}...`, false, 60000);
      const r = await renderInto(el, orders[i]);
      failed += r.failed;
      if (r.truncated) cut.push(orders[i].order_no || orders[i].wearer_name);
      const canvas = await capture(el);
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.85), "JPEG", 0, 0, 210, 297);
    }
    pdf.save(`Production-Order-${orders.length}-kartu-${new Date().toISOString().slice(0, 10)}.pdf`);
    const warn = [failed ? `${failed} foto gagal dimuat` : "", cut.length ? `catatan terpotong pada: ${cut.join(", ")}` : ""].filter(Boolean).join("; ");
    toast(warn ? `PDF diunduh, tetapi ${warn}.` : `${orders.length} kartu berhasil diunduh.`, Boolean(warn), warn ? 9000 : 4000);
  } catch (e) {
    toast(e.message || "Gagal membuat PDF.", true);
  } finally {
    stage.replaceChildren();
    bulkBusy = false;
    if (bulkBtn) { bulkBtn.disabled = false; bulkBtn.textContent = bulkBtn.dataset.label || "Unduh PDF"; }
  }
}

