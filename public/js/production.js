// Halaman Input Produksi: daftar ringkas berfoto, cari, urut tenggat, form dibuka per order.
//
// Isian yang belum disimpan disimpan sebagai DRAF per order (bukan hanya di layar), jadi tidak hilang
// saat baris tertutup pencarian, ganti tab, atau daftar diperbarui. Order yang punya draf selalu
// ditampilkan paling atas.
//
// Jika dua orang (misalnya Reza & Ikim) mengisi order yang sama, penyimpanan kedua ditolak server (versi beda).
// Isian lalu DIGABUNG per kolom: kolom yang hanya diubah orang lain ikut diperbarui, kolom yang hanya Anda ubah
// tetap milik Anda, dan kolom yang diubah keduanya wajib dipilih dulu sebelum bisa disimpan.
import { $, $$, esc, state, on, fmtDate, dueBadge, daysLeft, STATUS_LABEL, postJSON, patchOrder, debounce, canFinish, dialog, toast } from "./core.js";
import { handleError, setStatus } from "./actions.js";

const PAGE_SIZE = 40;
let tab = "active";
let limit = PAGE_SIZE;
const open = new Set();      // order yang form-nya sedang dibuka
const drafts = new Map();    // id -> isian yang belum disimpan
const bases = new Map();     // id -> { values, version }: data saat mulai mengisi (untuk menggabung)
const notes = new Map();     // id -> { text, conflicts: { field: nilaiOrangLain }, who }
export const productionDirty = () => drafts.size; // jumlah order yang punya draf
export function discardProductionDrafts() {
  drafts.clear(); bases.clear(); notes.clear();
  updateBadge();
}
function dropDraft(id) {
  drafts.delete(id); bases.delete(id); notes.delete(id);
  updateBadge();
}
// Jumlah draf tampil di menu, supaya draf tidak terlupa saat pindah halaman.
function updateBadge() {
  $$("[data-draft-badge]").forEach((b) => {
    b.hidden = drafts.size === 0;
    b.textContent = String(drafts.size);
    b.title = `${drafts.size} isian produksi belum disimpan`;
  });
}
const editable = (o) => o && ["incoming", "in_production"].includes(o.status);
// Draf untuk order yang sudah dihapus, dibatalkan, atau ditandai selesai tidak bisa disimpan lagi: dibuang, dengan pemberitahuan.
function pruneDrafts() {
  const gone = [];
  for (const id of [...drafts.keys()]) {
    const o = state.orders.find((x) => x.id === id);
    if (!editable(o)) {
      gone.push(o ? `${o.wearer_name} (${STATUS_LABEL[o.status] || o.status})` : `order #${id} (sudah dihapus)`);
      dropDraft(id);
    }
  }
  if (gone.length) toast(`Isian produksi yang belum disimpan dibuang karena ordernya tidak aktif lagi: ${gone.join(", ")}.`, true, 9000);
}

const JOBS = ["BARU", "REPAIR", "ALTERATION", "REMAKE"];
const FIELDS = ["job_type", "extra_1", "extra_2", "needs_fitting", "fitting_date", "followup_date", "urgent", "urgent_reason"];
const FIELD_LABEL = { job_type: "Jenis pekerjaan", extra_1: "Extra 1", extra_2: "Extra 2", needs_fitting: "Perlu fitting", fitting_date: "Tanggal fitting", followup_date: "Tanggal follow up", urgent: "Urgent", urgent_reason: "Alasan urgent" };

// Nilai form dari data order (semua dalam bentuk teks, sama seperti isi form).
function fromOrder(o) {
  const p = o.production || {};
  return {
    job_type: p.job_type || "BARU", extra_1: p.extra_1 || "", extra_2: p.extra_2 || "",
    needs_fitting: p.needs_fitting ? "true" : "false", fitting_date: p.fitting_date || "", followup_date: p.followup_date || "",
    urgent: p.urgent ? "true" : "false", urgent_reason: p.urgent_reason || ""
  };
}
const readForm = (f) => Object.fromEntries(FIELDS.map((k) => [k, String(f.elements[k]?.value ?? "")]));
const showValue = (k, v) => (["needs_fitting", "urgent"].includes(k) ? (v === "true" ? "Ya" : "Tidak") : k.endsWith("_date") ? (v ? fmtDate(v) : "(kosong)") : v || "(kosong)");

function listFor() {
  const term = $("#prodSearch").value.trim().toLowerCase();
  let list = state.orders.filter((o) => o.status !== "cancelled");
  if (tab === "active") list = list.filter((o) => ["incoming", "in_production"].includes(o.status));
  if (tab === "completed") list = list.filter((o) => o.status === "completed");
  if (term) {
    list = list.filter((o) => {
      const p = o.production || {};
      return [o.order_no, o.customer_name, o.customer_phone, o.wearer_name, o.garment_type, o.size, o.notes, p.extra_1, p.extra_2, p.urgent_reason]
        .join(" ").toLowerCase().includes(term);
    });
  }
  const sort = $("#prodSort").value;
  const urgent = (o) => (o.production?.urgent ? 0 : 1);
  list.sort((a, b) => {
    if (sort === "urgent" && urgent(a) !== urgent(b)) return urgent(a) - urgent(b);
    if (sort === "created") return new Date(b.created_at) - new Date(a.created_at);
    return a.delivery_date.localeCompare(b.delivery_date);
  });
  return list;
}

function fieldHTML(id, k, v, conflict) {
  const opt = (vals, sel) => vals.map((x) => `<option value="${esc(x[0])}"${x[0] === sel ? " selected" : ""}>${esc(x[1])}</option>`).join("");
  const yn = [["false", "Tidak"], ["true", "Ya"]];
  let input;
  if (k === "job_type") input = `<select name="job_type">${opt(JOBS.map((j) => [j, j]), v)}</select>`;
  else if (k === "needs_fitting" || k === "urgent") input = `<select name="${k}">${opt(yn, v)}</select>`;
  else if (k.endsWith("_date")) input = `<input type="date" name="${k}" value="${esc(v)}">`;
  else input = `<input name="${k}" maxlength="${k === "urgent_reason" ? 500 : 200}" value="${esc(v)}">`;
  const hint = conflict !== undefined
    ? `<span class="conflict-hint">Isian ${esc(notes.get(id)?.who || "orang lain")}: <b>${esc(showValue(k, conflict))}</b>
        <span class="conflict-actions"><button type="button" class="btn sm" data-keep-mine="${k}">Pakai isian saya</button>
        <button type="button" class="btn sm" data-take-theirs="${k}">Pakai isian ${esc(notes.get(id)?.who || "dia")}</button></span></span>`
    : "";
  return `<label class="${k === "urgent_reason" ? "span-2 " : ""}${conflict !== undefined ? "conflict" : ""}">${FIELD_LABEL[k]}${input}${hint}</label>`;
}

function rowHTML(o) {
  const p = o.production || {};
  const isOpen = open.has(o.id);
  const draft = drafts.get(o.id);
  const vals = draft || fromOrder(o);
  const base = bases.get(o.id);
  const note = notes.get(o.id);
  const conflicts = note?.conflicts || {};
  const hasConflicts = Object.keys(conflicts).length > 0;
  const done = o.status === "completed";
  const msg = note?.text || (draft ? "Ada isian yang belum disimpan." : "");
  return `<article class="prow st-${esc(o.status)}${isOpen ? " open" : ""}${draft ? " dirty" : ""}" data-prow="${o.id}">
    <button type="button" class="prow-head" data-toggle="${o.id}" aria-expanded="${isOpen}" aria-controls="pform-${o.id}">
      <span class="prow-thumb">${o.thumb_url ? `<img src="${esc(o.thumb_url)}" alt="" loading="lazy">` : ""}</span>
      <span class="prow-main">
        <span class="prow-title">${esc(o.wearer_name)} ${p.urgent && !done ? '<span class="flag flag-urgent">URGENT</span>' : ""} ${draft ? '<span class="flag flag-draft">Belum disimpan</span>' : ""}</span>
        <span class="prow-sub">${o.order_no ? esc(o.order_no) + " · " : ""}${esc(o.customer_name)} · ${esc(o.garment_type)} · ${esc(o.size)} · ${o.quantity} pcs</span>
        <span class="prow-sub">Kirim ${esc(fmtDate(o.delivery_date))} ${dueBadge(o)} ${p.needs_fitting ? `<span class="flag">${p.fitting_date ? "Fitting " + esc(fmtDate(p.fitting_date)) : "Perlu fitting, tanggal belum diisi"}</span>` : ""}</span>
      </span>
      <span class="tag st-${esc(o.status)}">${esc(STATUS_LABEL[o.status])}</span>
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    ${isOpen ? `<form class="pform" id="pform-${o.id}" data-id="${o.id}" data-version="${base ? base.version : o.version}" novalidate>
      ${done ? '<p class="muted">Order sudah selesai. Data produksi hanya bisa dilihat; klik <b>Buka lagi</b> untuk mengubahnya.</p>' : ""}
      <fieldset class="pform-grid"${done ? " disabled" : ""}>${FIELDS.map((k) => fieldHTML(o.id, k, vals[k], conflicts[k])).join("")}</fieldset>
      ${o.notes ? `<p class="pnotes"><b>Catatan:</b> ${esc(o.notes)}</p>` : ""}
      ${o.customer_phone ? `<p class="pnotes"><b>HP customer:</b> <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a></p>` : ""}
      <div class="pform-actions">
        ${done ? "" : `<button class="btn primary" type="submit"${hasConflicts ? " disabled" : ""}>Simpan data produksi</button>`}
        ${draft ? '<button class="btn ghost" type="button" data-discard="1">Batalkan isian</button>' : ""}
        ${canFinish() && !done ? `<button class="btn gold" type="button" data-finish="${o.id}">Tandai selesai</button>` : ""}
        ${canFinish() && done ? `<button class="btn ghost" type="button" data-reopen="${o.id}">Buka lagi</button>` : ""}
        <a class="btn ghost" href="#/order/${o.id}">Lihat kartu</a>
        <span class="pform-msg${hasConflicts ? " warn-text" : ""}" role="status" aria-live="polite">${esc(msg)}</span>
      </div>
    </form>` : ""}
  </article>`;
}

// Fokus & posisi kursor dikembalikan setelah render ulang (supaya tidak mengganggu yang sedang mengetik).
function keepFocus(fn) {
  const a = document.activeElement;
  const f = a?.closest?.(".pform");
  const info = f && a.name ? { id: f.dataset.id, name: a.name, s: a.selectionStart, e: a.selectionEnd } : null;
  fn();
  if (!info) return;
  const el = $(`#pform-${info.id} [name="${info.name}"]`);
  if (!el) return;
  el.focus({ preventScroll: true });
  try { if (info.s !== null && info.s !== undefined) el.setSelectionRange(info.s, info.e); } catch (e) { /* input date */ }
}

export function renderProduction() {
  if ($("#page-production").hidden) return;
  const list = listFor();
  const shown = list.slice(0, limit);
  // Order yang punya isian belum disimpan selalu tampil di atas, walaupun tidak cocok dengan pencarian/tab.
  const pinned = [...drafts.keys()].filter((id) => !shown.some((o) => o.id === id))
    .map((id) => state.orders.find((o) => o.id === id)).filter(Boolean);
  const box = $("#prodList");
  keepFocus(() => {
    box.innerHTML = (pinned.length ? `<p class="muted pinned-note">Isian belum disimpan (tetap ditampilkan):</p>${pinned.map(rowHTML).join("")}<hr class="pinned-sep">` : "") +
      (shown.map(rowHTML).join("") ||
      `<p class="muted empty-note">${$("#prodSearch").value.trim() ? "Tidak ada order yang cocok dengan pencarian." : tab === "completed" ? "Belum ada order selesai." : "Tidak ada order yang perlu dikerjakan."}</p>`);
  });
  const active = state.orders.filter((o) => ["incoming", "in_production"].includes(o.status)).length;
  const late = state.orders.filter((o) => ["incoming", "in_production"].includes(o.status) && daysLeft(o.delivery_date) < 0).length;
  $("#prodCount").textContent = `${active} order aktif${late ? ` · ${late} telat kirim` : ""} · ditampilkan ${shown.length} dari ${list.length}${drafts.size ? ` · ${drafts.size} belum disimpan` : ""}`;
  $("#moreProd").hidden = list.length <= limit;
}

function replaceRow(o) {
  const els = $$(`[data-prow="${o.id}"]`);
  if (!els.length) return;
  keepFocus(() => {
    for (const el of els) {
      const tmp = document.createElement("div");
      tmp.innerHTML = rowHTML(o);
      el.replaceWith(tmp.firstElementChild);
    }
  });
}
const orderById = (id) => state.orders.find((x) => x.id === id);

// ---------- Event ----------
$("#prodSearch").addEventListener("input", debounce(() => { limit = PAGE_SIZE; renderProduction(); }));
$("#prodSort").addEventListener("change", () => renderProduction());
$$("[data-ptab]").forEach((b) => b.addEventListener("click", () => {
  tab = b.dataset.ptab;
  $$("[data-ptab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  limit = PAGE_SIZE;
  renderProduction();
}));
$("#moreProd").addEventListener("click", () => { limit += PAGE_SIZE; renderProduction(); });
on("data", () => { pruneDrafts(); renderProduction(); });
on("orders-changed", ({ id } = {}) => {
  if (drafts.has(id)) pruneDrafts();
  if ($("#page-production").hidden) return;
  const o = orderById(id);
  if (o && $(`[data-prow="${id}"]`)) replaceRow(o); // draf tetap dipakai, data lain (tanggal kirim, catatan) ikut terbaru
  else renderProduction();
});

$("#prodList").addEventListener("click", async (e) => {
  const t = e.target.closest("[data-toggle]");
  if (t) {
    const id = Number(t.dataset.toggle);
    if (open.has(id) && drafts.has(id)) {
      // Menutup baris tidak membuang isian; draf tetap tersimpan sampai disimpan atau dibatalkan.
      open.delete(id);
    } else {
      open.has(id) ? open.delete(id) : open.add(id);
    }
    const o = orderById(id);
    if (o) replaceRow(o);
    if (open.has(id)) $(`#pform-${id} select`)?.focus();
    return;
  }
  const form = e.target.closest(".pform");
  const id = form ? Number(form.dataset.id) : null;
  if (e.target.closest("[data-discard]")) {
    if (!(await dialog({ title: "Batalkan isian?", text: "Isian order ini yang belum disimpan akan dibuang.", ok: "Buang isian", danger: true }))) return;
    dropDraft(id);
    replaceRow(orderById(id));
    renderProduction();
    return;
  }
  const keep = e.target.closest("[data-keep-mine]");
  const take = e.target.closest("[data-take-theirs]");
  if (keep || take) {
    const k = (keep || take).dataset.keepMine || (keep || take).dataset.takeTheirs;
    const n = notes.get(id);
    if (!n) return;
    const d = drafts.get(id) || readForm(form);
    if (take) d[k] = n.conflicts[k];
    delete n.conflicts[k];
    drafts.set(id, d);
    if (!Object.keys(n.conflicts).length) n.text = "Semua bentrok sudah dipilih. Cek sekali lagi, lalu klik Simpan.";
    replaceRow(orderById(id));
    return;
  }
  const fin = e.target.closest("[data-finish]");
  const reo = e.target.closest("[data-reopen]");
  if (fin || reo) {
    const oid = Number((fin || reo).dataset.finish || (fin || reo).dataset.reopen);
    const o = orderById(oid);
    if (!o) return;
    if (fin && drafts.has(oid)) { $(`[data-prow="${oid}"] .pform-msg`).textContent = "Simpan isian dulu sebelum menandai selesai."; return; }
    (fin || reo).disabled = true;
    const res = await setStatus(o, fin ? "completed" : "in_production");
    if (res) { open.delete(oid); renderProduction(); }
    else (fin || reo).disabled = false;
  }
});

function markDirty(e) {
  const f = e.target.closest(".pform");
  if (!f || !e.target.name) return;
  const id = Number(f.dataset.id);
  if (!editable(orderById(id))) return; // order selesai/batal tidak bisa diisi
  if (!bases.has(id)) {
    const o = orderById(id);
    bases.set(id, { values: o ? fromOrder(o) : readForm(f), version: Number(f.dataset.version) });
  }
  drafts.set(id, readForm(f));
  updateBadge();
  const row = f.closest(".prow");
  if (!row.classList.contains("dirty")) {
    row.classList.add("dirty");
    row.querySelector(".prow-title")?.insertAdjacentHTML("beforeend", ' <span class="flag flag-draft">Belum disimpan</span>');
    const actions = f.querySelector(".pform-actions");
    if (!actions.querySelector("[data-discard]")) actions.querySelector('[type="submit"]')?.insertAdjacentHTML("afterend", ' <button class="btn ghost" type="button" data-discard="1">Batalkan isian</button>');
  }
  const n = notes.get(id);
  if (!n || !Object.keys(n.conflicts).length) f.querySelector(".pform-msg").textContent = "Ada isian yang belum disimpan.";
}
$("#prodList").addEventListener("input", markDirty);
$("#prodList").addEventListener("change", markDirty);

$("#prodList").addEventListener("submit", async (e) => {
  const f = e.target.closest(".pform");
  if (!f) return;
  e.preventDefault();
  const id = Number(f.dataset.id);
  const btn = f.querySelector('[type="submit"]');
  if (!btn || !editable(orderById(id))) return; // order sudah selesai/batal: tidak ada yang disimpan
  if (Object.keys(notes.get(id)?.conflicts || {}).length) return;
  const mine = readForm(f);
  const data = { ...mine, needs_fitting: mine.needs_fitting === "true", urgent: mine.urgent === "true", version: Number(f.dataset.version) };
  btn.disabled = true;
  f.querySelector(".pform-msg").textContent = "Menyimpan...";
  try {
    const o = await postJSON(`/api/orders/${id}/production`, data);
    dropDraft(id);
    patchOrder(o);
    replaceRow(o);
    const msgEl = $(`#pform-${id} .pform-msg`);
    if (msgEl) msgEl.textContent = "Tersimpan.";
  } catch (err) {
    if (err.code === "CONFLICT" && err.data?.order) {
      // Jika yang berubah hanya data lain (misalnya Halimah mengubah catatan), kolom produksi aman: simpan ulang otomatis.
      const latest = err.data.order;
      if (!editable(latest)) {
        // Order ternyata sudah ditandai selesai/dibatalkan orang lain: tidak bisa disimpan.
        const idx = state.orders.findIndex((x) => x.id === id);
        if (idx >= 0) state.orders[idx] = latest;
        pruneDrafts();
        replaceRow(latest);
        return;
      }
      if (mergeConflict(id, mine, latest) === "auto" && !f.dataset.retried) {
        const f2 = $(`#pform-${id}`);
        if (f2?.querySelector('[type="submit"]')) { f2.dataset.retried = "1"; f2.requestSubmit(); }
      }
    } else {
      f.querySelector(".pform-msg").textContent = err.message;
      if (!err.code) handleError(err);
      if (btn.isConnected) btn.disabled = false;
    }
  }
});

// Gabungkan isian saya dengan data terbaru dari server, per kolom.
function mergeConflict(id, mine, latest) {
  const base = bases.get(id)?.values || fromOrder(orderById(id) || latest);
  const theirs = fromOrder(latest);
  const merged = {}, conflicts = {};
  const takenFromThem = [];
  for (const k of FIELDS) {
    if (theirs[k] === base[k]) merged[k] = mine[k];                     // hanya saya yang (mungkin) mengubah
    else if (mine[k] === base[k]) { merged[k] = theirs[k]; takenFromThem.push(FIELD_LABEL[k]); } // hanya dia yang mengubah
    else if (mine[k] === theirs[k]) merged[k] = mine[k];                // sama-sama mengisi nilai yang sama
    else { merged[k] = mine[k]; conflicts[k] = theirs[k]; }             // bentrok: harus dipilih
  }
  const who = latest.updated_by_name || "orang lain";
  const nothingChangedByThem = FIELDS.every((k) => theirs[k] === base[k]);
  bases.set(id, { values: theirs, version: latest.version });
  drafts.set(id, merged);
  const nConf = Object.keys(conflicts).length;
  notes.set(id, {
    who, conflicts,
    text: nConf
      ? `${who} baru saja mengubah kolom yang sama (ditandai). Pilih isian yang benar untuk tiap kolom, lalu klik Simpan.`
      : `${who} baru saja menyimpan order ini.${takenFromThem.length ? ` Perubahan ${who} (${takenFromThem.join(", ")}) sudah digabung ke isian Anda.` : ""} Cek lagi, lalu klik Simpan.`
  });
  // Data order lain (tanggal kirim, catatan, status) ikut diperbarui; draf tetap dipakai di form.
  const idx = state.orders.findIndex((x) => x.id === id);
  if (idx >= 0) state.orders[idx] = latest;
  replaceRow(latest);
  return nothingChangedByThem ? "auto" : "merged";
}
