// Halaman Daftar Order: folder, filter, urutan, pilih banyak, seret ke folder.
import { $, $$, esc, state, api, on, toast, dialog, canCreate, folderById, fmtDate, dueBadge, daysLeft, STATUS_LABEL, reduceMotion, openMenu, debounce, postJSON, loadFolders } from "./core.js";
import { openMoveModal, moveOrders, openFolderModal, orderMenuItems } from "./actions.js";
import { bulkDownload } from "./sheet.js";

const PAGE_SIZE = 60;
let viewMode = "grid";
try { viewMode = localStorage.getItem("laxmi.viewMode") || "grid"; } catch (e) {}
let currentFolder = null;
let limit = PAGE_SIZE;
const selected = new Set();
let visibleIds = [];
const finePointer = window.matchMedia("(pointer: fine)").matches;

export function resetOrdersView() {
  currentFolder = null;
  selected.clear();
  limit = PAGE_SIZE;
  $("#search").value = "";
  $("#statusFilter").value = "";
  $("#dueFilter").value = "";
  $("#sortBy").value = "created";
}

export async function showOrders({ folder = null } = {}) {
  if (folder !== currentFolder) { currentFolder = folder; selected.clear(); limit = PAGE_SIZE; }
  if ($("#statusFilter").value === "archived" && !state.archived) await loadArchived();
  render();
}

async function loadArchived() {
  try {
    state.archived = await api("/api/orders?archived=1");
  } catch (e) { toast(e.message, true); state.archived = []; }
}

function setViewMode(mode) {
  viewMode = mode;
  try { localStorage.setItem("laxmi.viewMode", mode); } catch (e) {}
  $$("[data-viewmode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.viewmode === mode)));
  $("#orderList").className = "orderlist view-" + mode;
}

// Gambar folder: panel belakang, kertas berisi foto order, panel depan.
function folderArt(f) {
  const covers = (f.covers || []).slice(0, 3);
  const papers = [0, 1, 2].map((i) => covers[i]
    ? `<span class="f-paper p${i}"><img src="${esc(covers[i])}" alt="" loading="lazy"></span>`
    : `<span class="f-paper p${i} empty"></span>`).join("");
  return `<span class="f-art" aria-hidden="true"><span class="f-back"></span>${papers}<span class="f-front"><span class="f-count">${f.order_count}</span></span></span>`;
}

function renderFolders(show) {
  $("#folderSection").hidden = !show;
  if (!show) return;
  const admin = canCreate();
  const cards = state.folders.map((f, i) => `
    <div class="fcard" data-folder="${f.id}" style="--i:${i}">
      <a class="fcard-open" href="#/orders/folder/${f.id}" aria-label="Buka folder ${esc(f.name)}, ${f.order_count} order">
        ${folderArt(f)}
        <span class="fcard-name">${esc(f.name)}</span>
        <span class="fcard-desc">${f.description ? esc(f.description) : `${f.order_count} order`}</span>
      </a>
    </div>`).join("");
  const add = admin ? `<div class="fcard fcard-new" style="--i:${state.folders.length}"><button type="button" class="fcard-open" id="newFolderBtn"><span class="f-plus" aria-hidden="true">+</span><span class="fcard-name">Folder baru</span><span class="fcard-desc">Kelompokkan order per produk</span></button></div>` : "";
  $("#folderGrid").innerHTML = cards + add || '<p class="muted">Belum ada folder.</p>';
  $("#folderEmptyHint").hidden = state.folders.length > 0 || !admin;
}

function renderBreadcrumb(crossMode) {
  const f = currentFolder ? folderById(currentFolder) : null;
  const bar = $("#folderBar");
  if (crossMode) { bar.innerHTML = '<span class="crumb-current">Hasil filter di semua folder</span><button type="button" class="btn link" id="clearFilters">Hapus filter</button>'; return; }
  if (!f) { bar.innerHTML = '<span class="crumb-current">Semua folder</span>'; return; }
  bar.innerHTML = `
    <a class="crumb-link" href="#/orders" data-drop-root="1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Semua folder</a>
    <span class="crumb-sep" aria-hidden="true">/</span>
    <span class="crumb-current">${esc(f.name)}</span>
    ${f.description ? `<span class="crumb-desc">${esc(f.description)}</span>` : ""}
    ${canCreate() ? `<span class="crumb-actions"><button type="button" class="btn ghost sm" id="renameFolderBtn">Ubah</button><button type="button" class="btn ghost sm danger" id="deleteFolderBtn">Hapus folder</button></span>` : ""}`;
}

function orderCard(o, i, showFolder) {
  const admin = canCreate();
  const p = o.production || {};
  const photo = o.thumb_url ? `<img src="${esc(o.thumb_url)}" alt="" loading="lazy" decoding="async">` : '<span class="ocard-nophoto">Tanpa foto</span>';
  const folder = showFolder && o.folder_id && folderById(o.folder_id)
    ? `<p class="ocard-folder"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z"/></svg>${esc(folderById(o.folder_id).name)}</p>` : "";
  const live = !["completed", "cancelled"].includes(o.status);
  const flags = [
    p.urgent && live ? '<span class="flag flag-urgent">URGENT</span>' : "",
    p.needs_fitting && live ? (p.fitting_date ? `<span class="flag">Fitting ${esc(fmtDate(p.fitting_date))}</span>` : '<span class="flag flag-warn">Perlu fitting, tanggal belum diisi</span>') : "",
    p.job_type && p.job_type !== "BARU" ? `<span class="flag">${esc(p.job_type)}</span>` : "",
    o.archived_at ? '<span class="flag">Arsip</span>' : ""
  ].join("");
  // Info produksi ringkas: extra & alasan urgent terlihat tanpa membuka kartu.
  const prodInfo = [
    p.extra_1 ? `<span><b>Extra 1:</b> ${esc(p.extra_1)}</span>` : "",
    p.extra_2 ? `<span><b>Extra 2:</b> ${esc(p.extra_2)}</span>` : "",
    p.urgent && live && p.urgent_reason ? `<span class="urgent-reason"><b>Urgent:</b> ${esc(p.urgent_reason)}</span>` : ""
  ].filter(Boolean).join("");
  const sel = selected.has(o.id);
  return `<article class="ocard st-${esc(o.status)}${sel ? " is-selected" : ""}" data-order="${o.id}" ${admin && !o.archived_at ? 'draggable="true"' : ""} style="--i:${i}">
    <div class="ocard-photo-wrap">
      <a class="ocard-photo" href="#/order/${o.id}" aria-label="Lihat kartu order ${esc(o.wearer_name)}">
        ${photo}
        <span class="tag st-${esc(o.status)}">${esc(STATUS_LABEL[o.status] || o.status)}</span>
        <span class="ocard-count">${o.images?.length || 0} foto</span>
      </a>
      <label class="ocard-check" title="Pilih order"><input type="checkbox" data-select="${o.id}" ${sel ? "checked" : ""}><span class="sr-only">Pilih order ${esc(o.wearer_name)}</span></label>
    </div>
    <div class="ocard-body">
      <h3>${esc(o.wearer_name)} <span class="tag st-${esc(o.status)} ocard-status">${esc(STATUS_LABEL[o.status] || o.status)}</span></h3>
      <p class="ocard-no">${o.order_no ? esc(o.order_no) : "Tanpa nomor bon"}</p>
      ${folder}
      <p class="ocard-cust">${esc(o.customer_name)}${o.customer_phone ? ` · <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a>` : ""}</p>
      <p class="ocard-meta">${esc(o.garment_type)} · Ukuran ${esc(o.size)} · ${esc(o.quantity)} pcs</p>
      <p class="ocard-date">Kirim ${esc(fmtDate(o.delivery_date))} ${dueBadge(o)}</p>
      ${flags ? `<p class="ocard-flags">${flags}</p>` : ""}
      ${prodInfo ? `<p class="ocard-prod">${prodInfo}</p>` : ""}
      <div class="ocard-actions">
        <a class="btn ghost sm ocard-btn" href="#/order/${o.id}">Lihat &amp; unduh</a>
        <button class="btn ghost sm ocard-more" type="button" data-more="${o.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Aksi lain untuk ${esc(o.wearer_name)}">⋯</button>
      </div>
    </div>
  </article>`;
}

function filterList() {
  const term = $("#search").value.trim().toLowerCase();
  const status = $("#statusFilter").value;
  const due = $("#dueFilter").value;
  const crossMode = Boolean(term || status || due);
  let list = status === "archived" ? (state.archived || []) : state.orders;
  if (!crossMode) list = list.filter((o) => (o.folder_id || null) === currentFolder && o.status !== "cancelled");
  else if (!status) list = list.filter((o) => o.status !== "cancelled");
  else if (status !== "archived") list = list.filter((o) => o.status === status);
  if (due) {
    list = list.filter((o) => {
      const open = !["completed", "cancelled"].includes(o.status);
      const n = daysLeft(o.delivery_date);
      if (due === "late") return open && n < 0;
      if (due === "soon") return open && n >= 0 && n <= 3;
      if (due === "urgent") return open && o.production?.urgent;
      if (due === "fitting") return open && o.production?.needs_fitting;
      return true;
    });
  }
  if (term) list = list.filter((o) => {
    const p = o.production || {};
    return [o.order_no, o.customer_name, o.customer_phone, o.wearer_name, o.garment_type, o.size, o.notes, p.extra_1, p.extra_2, p.urgent_reason, p.job_type]
      .join(" ").toLowerCase().includes(term);
  });
  const sort = $("#sortBy").value;
  const by = {
    created: (a, b) => new Date(b.created_at) - new Date(a.created_at),
    due_asc: (a, b) => a.delivery_date.localeCompare(b.delivery_date),
    due_desc: (a, b) => b.delivery_date.localeCompare(a.delivery_date),
    name: (a, b) => a.wearer_name.localeCompare(b.wearer_name, "id")
  }[sort];
  return { list: [...list].sort(by), crossMode };
}

export function render() {
  if ($("#page-orders").hidden) return;
  setViewMode(viewMode);
  if (currentFolder && !folderById(currentFolder)) currentFolder = null;
  const { list, crossMode } = filterList();
  renderBreadcrumb(crossMode);
  renderFolders(!crossMode && !currentFolder);
  const shown = list.slice(0, limit);
  visibleIds = shown.map((o) => o.id);
  // Order yang dipilih tapi tidak terlihat (tersaring) dilepas, agar tidak ikut terpindah diam-diam.
  for (const id of [...selected]) if (!visibleIds.includes(id)) selected.delete(id);
  const title = crossMode ? "Hasil" : currentFolder ? "Order di folder ini" : (state.folders.length ? "Belum dikelompokkan" : "Semua order");
  $("#orderHeading").textContent = `${title} (${list.length})`;
  const active = state.orders.filter((o) => o.status !== "cancelled").length;
  $("#listCount").textContent = `${active} order aktif · ${state.folders.length} folder`;
  $("#orderList").innerHTML = shown.map((o, i) => orderCard(o, i, crossMode)).join("") ||
    `<p class="muted empty-note">${crossMode ? "Tidak ada order yang cocok dengan filter." : currentFolder ? "Folder ini masih kosong. Pindahkan order ke sini lewat menu ⋯ atau seret kartunya." : "Semua order sudah masuk folder."}</p>`;
  $("#moreOrders").hidden = list.length <= limit;
  $("#moreOrders").textContent = `Tampilkan lebih banyak (${list.length - limit} lagi)`;
  renderSelectBar();
}

function renderSelectBar() {
  $("#selectBar").hidden = selected.size === 0;
  $("#selectCount").textContent = `${selected.size} dipilih`;
  $("#moveSelectedBtn").hidden = !canCreate() || $("#statusFilter").value === "archived";
}

// ---------- Event ----------
const rerender = debounce(() => { limit = PAGE_SIZE; render(); }, 160);
$("#search").addEventListener("input", rerender);
for (const id of ["statusFilter", "dueFilter", "sortBy"]) {
  $("#" + id).addEventListener("change", async () => {
    limit = PAGE_SIZE;
    if (id === "statusFilter" && $("#statusFilter").value === "archived" && !state.archived) await loadArchived();
    render();
  });
}
$$("[data-viewmode]").forEach((b) => b.addEventListener("click", () => setViewMode(b.dataset.viewmode)));
$("#moreOrders").addEventListener("click", () => { limit += PAGE_SIZE; render(); });
on("data", render);
on("orders-changed", render);

$("#page-orders").addEventListener("click", async (e) => {
  if (e.target.closest("#clearFilters")) { $("#search").value = ""; $("#statusFilter").value = ""; $("#dueFilter").value = ""; render(); return; }
  if (e.target.closest("#newFolderBtn")) return openFolderModal(null);
  if (e.target.closest("#renameFolderBtn")) return openFolderModal(folderById(currentFolder));
  if (e.target.closest("#deleteFolderBtn")) {
    const f = folderById(currentFolder);
    if (!f) return;
    const ok = await dialog({ title: `Hapus folder "${f.name}"?`, text: `${f.order_count} order di dalamnya TIDAK ikut terhapus, hanya kembali ke "Belum dikelompokkan".`, ok: "Hapus folder", danger: true });
    if (!ok) return;
    try {
      await postJSON(`/api/folders/${f.id}/delete`, {});
      state.orders.forEach((o) => { if (o.folder_id === f.id) o.folder_id = null; });
      await loadFolders();
      location.hash = "#/orders";
      toast(`Folder "${f.name}" dihapus.`);
    } catch (err) { toast(err.message, true); }
    return;
  }
  const more = e.target.closest("[data-more]");
  if (more) {
    const o = state.orders.find((x) => x.id === Number(more.dataset.more)) || state.archived?.find((x) => x.id === Number(more.dataset.more));
    if (o) openMenu(more, orderMenuItems(o, { onView: () => (location.hash = `#/order/${o.id}`), onEdit: () => (location.hash = `#/edit/${o.id}`) }));
    return;
  }
  if (e.target.closest("#moveSelectedBtn")) return openMoveModal([...selected].filter((id) => visibleIds.includes(id)));
  if (e.target.closest("#clearSelectBtn")) { selected.clear(); render(); return; }
  if (e.target.closest("#bulkPdfBtn")) {
    // Hanya order yang terpilih DAN terlihat (sama seperti Pindahkan).
    const list = [...selected].filter((id) => visibleIds.includes(id)).map((id) => state.orders.find((o) => o.id === id) || state.archived?.find((o) => o.id === id)).filter(Boolean);
    if (list.length > 30) { toast("Maksimal 30 kartu sekali unduh.", true); return; }
    await bulkDownload(list);
  }
});
$("#orderList").addEventListener("change", (e) => {
  const c = e.target.closest("[data-select]");
  if (!c) return;
  const id = Number(c.dataset.select);
  c.checked ? selected.add(id) : selected.delete(id);
  c.closest(".ocard").classList.toggle("is-selected", c.checked);
  renderSelectBar();
});
on("moved", (ids) => ids.forEach((id) => selected.delete(id)));

// ---------- Seret kartu ke folder (desktop) ----------
let dragIds = null;
$("#orderList").addEventListener("dragstart", (e) => {
  const card = e.target.closest(".ocard[draggable]");
  if (!card) return;
  const id = Number(card.dataset.order);
  dragIds = selected.has(id) ? [...selected] : [id];
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", dragIds.join(","));
  document.body.classList.add("is-dragging");
  card.classList.add("dragging");
  const ghost = $("#dragGhost");
  ghost.textContent = dragIds.length > 1 ? `${dragIds.length} order` : (state.orders.find((o) => o.id === id)?.wearer_name || "Order");
  e.dataTransfer.setDragImage(ghost, 20, 20);
});
$("#orderList").addEventListener("dragend", (e) => {
  document.body.classList.remove("is-dragging");
  e.target.closest(".ocard")?.classList.remove("dragging");
  $$(".drop-hover").forEach((x) => x.classList.remove("drop-hover"));
  dragIds = null;
});
const dropTarget = (el) => el.closest(".fcard[data-folder], [data-drop-root]");
$("#page-orders").addEventListener("dragover", (e) => {
  const t = dragIds && dropTarget(e.target);
  if (!t) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  t.classList.add("drop-hover");
});
$("#page-orders").addEventListener("dragleave", (e) => {
  const t = dropTarget(e.target);
  if (t && !t.contains(e.relatedTarget)) t.classList.remove("drop-hover");
});
$("#page-orders").addEventListener("drop", async (e) => {
  const t = dragIds && dropTarget(e.target);
  if (!t) return;
  e.preventDefault();
  t.classList.remove("drop-hover");
  const ids = dragIds;
  const folderId = t.dataset.folder ? Number(t.dataset.folder) : null;
  await moveOrders(ids, folderId, async () => {
    if (reduceMotion) return;
    ids.forEach((id) => document.querySelector(`.ocard[data-order="${id}"]`)?.classList.add("flying-out"));
    t.classList.remove("gulp"); void t.offsetWidth; t.classList.add("gulp");
    await new Promise((r) => setTimeout(r, 320));
  });
});

// ---------- Efek miring 3D mengikuti mouse ----------
if (finePointer && !reduceMotion) {
  $("#page-orders").addEventListener("pointermove", (e) => {
    const card = e.target.closest(".ocard, .fcard");
    if (!card || document.body.classList.contains("is-dragging")) return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    card.style.setProperty("--ry", `${(px - 0.5) * 8}deg`);
    card.style.setProperty("--rx", `${(0.5 - py) * 6}deg`);
    card.style.setProperty("--mx", `${px * 100}%`);
    card.style.setProperty("--my", `${py * 100}%`);
  });
  $("#page-orders").addEventListener("pointerout", (e) => {
    const card = e.target.closest(".ocard, .fcard");
    if (card && !card.contains(e.relatedTarget)) { card.style.removeProperty("--rx"); card.style.removeProperty("--ry"); }
  });
}
