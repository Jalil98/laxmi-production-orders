// Form Order Baru / Ubah Order: validasi sebelum kompres, foto lama bisa dihapus, peringatan isian belum disimpan.
import { $, $$, esc, state, api, toast, todayISO, fmtSize, fmtDate, patchOrder, findOrder, loadFolders, on } from "./core.js";
import { compressImage, makeThumb } from "./compress.js";

const form = $("#orderForm");
let mode = "new";
let editing = null;
let removeIds = new Set();
export let formDirty = false;
const setDirty = (v) => { formDirty = v; };

form.addEventListener("input", () => setDirty(true));
form.addEventListener("change", () => setDirty(true));
form.notes.addEventListener("input", () => ($("#notesCount").textContent = `${form.notes.value.length}/1000`));

function fillFolderSelect(value) {
  const sel = form.folder_id;
  sel.innerHTML = '<option value="">Belum dikelompokkan</option>' + state.folders.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("");
  sel.value = value && state.folders.some((f) => String(f.id) === String(value)) ? String(value) : "";
}
on("data", () => { if (!$("#page-form").hidden) fillFolderSelect(form.folder_id.value); });

function clearPreviews() {
  for (const id of ["masterPreview", "sketchPreview", "detailPreview"]) $("#" + id).replaceChildren();
}

const FIELDS = ["customer_name", "customer_phone", "order_no", "wearer_name", "garment_type", "delivery_date", "size", "quantity", "notes"];
const FIELD_LABEL = { customer_name: "Nama customer", customer_phone: "Nomor HP", order_no: "Nomor bon", wearer_name: "Nama pemakai", garment_type: "Jenis pakaian", delivery_date: "Tanggal kirim", size: "Ukuran", quantity: "Jumlah", notes: "Catatan" };
let conflicts = {}; // field -> nilai dari orang lain yang bentrok dengan isian Anda
let conflictWho = "";

export async function showForm({ id = null, folder = null } = {}) {
  form.reset();
  clearPreviews();
  clearConflicts();
  removeIds = new Set();
  if (!id) clientToken = newToken(); // token baru setiap form Order Baru dibuka
  $("#formMsg").textContent = "";
  editing = null;
  mode = id ? "edit" : "new";
  if (id) {
    let o = findOrder(id);
    try { o = await api(`/api/orders/${id}`); } catch (e) { if (!o) { $("#formMsg").textContent = e.message; return; } }
    editing = o;
  }
  const today = todayISO();
  $("#formTitle").textContent = mode === "edit" ? "Ubah order" : "Order baru";
  $("#formSubmit").textContent = mode === "edit" ? "Simpan perubahan" : "Simpan order";
  $("#masterLabel").innerHTML = mode === "edit" ? "Ganti gambar master <small>(opsional)</small>" : "Gambar master <em>wajib</em>";
  form.folder_id.closest("label").hidden = mode === "edit";
  fillFolderSelect(folder);
  if (editing) {
    const o = editing;
    for (const k of ["customer_name", "customer_phone", "order_no", "wearer_name", "garment_type", "delivery_date", "size", "quantity", "notes"]) form[k].value = o[k] ?? "";
    form.delivery_date.min = o.delivery_date < today ? o.delivery_date : today;
  } else {
    form.delivery_date.min = today;
  }
  $("#notesCount").textContent = `${form.notes.value.length}/1000`;
  renderExisting();
  setDirty(false);
}

// Foto yang sudah tersimpan (mode ubah): master bisa diganti, sketsa & detail bisa dihapus satu-satu.
function renderExisting() {
  const imgs = (editing?.images || []).filter((i) => !removeIds.has(i.id));
  const master = imgs.find((i) => i.type === "master");
  const sketch = imgs.find((i) => i.type === "sketch");
  const details = imgs.filter((i) => i.type === "detail");
  const tile = (i, removable, label) => `<figure class="ex-tile"><img src="${esc(i.url)}" alt="${esc(label)}" loading="lazy">${removable ? `<button type="button" class="ex-remove" data-remove="${i.id}" aria-label="Hapus ${esc(label)}">✕</button>` : ""}<figcaption>${esc(label)}</figcaption></figure>`;
  $("#existingMaster").hidden = !master;
  $("#existingMaster").innerHTML = master ? tile(master, false, "Gambar master saat ini") : "";
  $("#existingSketch").hidden = !sketch;
  $("#existingSketch").innerHTML = sketch ? tile(sketch, true, "Sketsa saat ini") : "";
  $("#existingDetails").hidden = !details.length;
  $("#existingDetails").innerHTML = details.map((d, i) => tile(d, true, `Foto detail ${i + 1}`)).join("");
  const left = 10 - details.length;
  $("#detailHint").textContent = editing ? `(opsional, bisa tambah ${left} foto lagi)` : "(opsional, maks. 10 foto)";
  form.details.dataset.max = String(left);
}
form.addEventListener("click", (e) => {
  const b = e.target.closest("[data-remove]");
  if (!b) return;
  removeIds.add(Number(b.dataset.remove));
  setDirty(true);
  renderExisting();
});

// ---------- Pratinjau foto yang dipilih ----------
function imagePreview(files, el, max = 1) {
  el.replaceChildren();
  [...files].slice(0, max).forEach((f) => {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(f);
    img.alt = "";
    img.onload = () => URL.revokeObjectURL(img.src);
    el.append(img);
  });
}
form.master.addEventListener("change", (e) => imagePreview(e.target.files, $("#masterPreview")));
form.sketch.addEventListener("change", (e) => imagePreview(e.target.files, $("#sketchPreview")));
form.details.addEventListener("change", (e) => {
  const max = Number(form.details.dataset.max || 10);
  if (e.target.files.length > max) $("#formMsg").textContent = `Foto detail maksimal ${max} lagi. Hanya ${max} pertama yang dipakai.`;
  imagePreview(e.target.files, $("#detailPreview"), max);
});

// ---------- Validasi sebelum kompres (supaya tidak menunggu kompres dulu baru ditolak) ----------
// Token acak per order baru (crypto.getRandomValues juga jalan di http:// jaringan kantor).
function newToken() { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
var clientToken = newToken();
const norm = (x) => String(x ?? "").trim().toLowerCase();
// Isi form sama dengan order yang ternyata sudah tersimpan?
const sameAsForm = (o) => ["order_no", "customer_name", "wearer_name", "delivery_date"].every((k) => norm(o[k]) === norm(form[k].value));

// ---------- Bentrok saat mengubah order: digabung per kolom ----------
function clearConflicts() {
  conflicts = {};
  $$(".conflict-hint", form).forEach((el) => el.remove());
  $$("label.conflict", form).forEach((el) => el.classList.remove("conflict"));
  $("#formSubmit").disabled = false;
}
const showVal = (k, v) => (v === null || v === undefined || v === "" ? "(kosong)" : k === "delivery_date" ? fmtDate(v) : String(v).length > 120 ? String(v).slice(0, 120) + "…" : String(v));
function renderConflicts() {
  $$(".conflict-hint", form).forEach((el) => el.remove());
  $$("label.conflict", form).forEach((el) => el.classList.remove("conflict"));
  for (const [k, theirs] of Object.entries(conflicts)) {
    const label = form[k].closest("label");
    label.classList.add("conflict");
    label.insertAdjacentHTML("beforeend", `<span class="conflict-hint">Isian ${esc(conflictWho)}: <b>${esc(showVal(k, theirs))}</b>
      <span class="conflict-actions"><button type="button" class="btn sm" data-keep-mine="${k}">Pakai isian saya</button>
      <button type="button" class="btn sm" data-take-theirs="${k}">Pakai isian ${esc(conflictWho)}</button></span></span>`);
  }
  const n = Object.keys(conflicts).length;
  $("#formSubmit").disabled = n > 0;
  if (!n && conflictWho) $("#formMsg").textContent = "Semua bentrok sudah dipilih. Cek sekali lagi, lalu klik Simpan.";
}
form.addEventListener("click", (e) => {
  const keep = e.target.closest("[data-keep-mine]"), take = e.target.closest("[data-take-theirs]");
  if (!keep && !take) return;
  const k = (keep || take).dataset.keepMine || (keep || take).dataset.takeTheirs;
  if (take) form[k].value = conflicts[k] ?? "";
  delete conflicts[k];
  setDirty(true);
  renderConflicts();
});
function mergeConflict(latest) {
  const base = editing;
  const merged = [];
  conflicts = {};
  for (const k of FIELDS) {
    const b = norm(base[k]), t = norm(latest[k]), mine = norm(form[k].value);
    if (t === b) continue;                        // orang lain tidak mengubah kolom ini: isian Anda tetap
    if (mine === b) { form[k].value = latest[k] ?? ""; merged.push(FIELD_LABEL[k]); } // hanya orang lain yang mengubah
    else if (mine !== t) conflicts[k] = latest[k] ?? "";                              // keduanya mengubah: pilih
  }
  // Foto: pakai daftar terbaru; foto yang Anda tandai hapus tetap dihapus jika masih ada.
  const latestIds = new Set((latest.images || []).map((i) => i.id));
  const imagesChanged = (base.images || []).map((i) => i.id).join() !== (latest.images || []).map((i) => i.id).join();
  removeIds = new Set([...removeIds].filter((id) => latestIds.has(id)));
  editing = latest;
  conflictWho = latest.updated_by_name || "orang lain";
  renderExisting();
  renderConflicts();
  const n = Object.keys(conflicts).length;
  $("#formMsg").textContent = [
    `${conflictWho} baru saja mengubah order ini.`,
    merged.length ? `Perubahannya (${merged.join(", ")}) sudah dimasukkan ke form.` : "",
    imagesChanged ? "Foto order juga berubah, cek bagian foto." : "",
    n ? `${n} kolom diubah kalian berdua (ditandai merah): pilih isian yang benar dulu.` : "Cek lagi, lalu klik Simpan."
  ].filter(Boolean).join(" ");
}

function validate() {
  const req = [["customer_name", "Nama customer"], ["wearer_name", "Nama pemakai"], ["size", "Ukuran"], ["delivery_date", "Tanggal kirim"]];
  for (const [k, label] of req) if (!form[k].value.trim()) return { el: form[k], msg: `${label} wajib diisi.` };
  for (const el of $$("input[maxlength],textarea[maxlength]", form)) if (el.value.length > el.maxLength) return { el, msg: "Isian terlalu panjang." };
  const d = form.delivery_date.value;
  const unchanged = editing && editing.delivery_date === d;
  if (!unchanged && d < todayISO()) return { el: form.delivery_date, msg: "Tanggal kirim tidak boleh tanggal yang sudah lewat." };
  const q = Number(form.quantity.value);
  if (!Number.isInteger(q) || q < 1 || q > 999) return { el: form.quantity, msg: "Jumlah harus 1 sampai 999." };
  const phone = form.customer_phone.value.trim();
  if (phone && !/^[+0-9][0-9 ()\-.]{5,}$/.test(phone)) return { el: form.customer_phone, msg: "Nomor HP tidak valid (hanya angka, spasi, +, -)." };
  if (mode === "new" && !form.master.files.length) return { el: form.master, msg: "Gambar master wajib diunggah." };
  const all = [...form.master.files, ...form.sketch.files, ...form.details.files];
  const big = all.find((f) => f.size > 25 * 1024 * 1024);
  if (big) return { el: form.master, msg: `File "${big.name}" terlalu besar (maks. 25 MB sebelum dikompres).` };
  return null;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("#formMsg");
  const btn = $("#formSubmit");
  if (Object.keys(conflicts).length) { msg.textContent = "Pilih dulu isian untuk kolom yang ditandai merah."; return; }
  const problem = validate();
  if (problem) { msg.textContent = problem.msg; problem.el.focus(); return; }
  btn.disabled = true;
  // Cek dulu, sebelum foto dikompres & diunggah: (1) apakah order ini ternyata sudah tersimpan
  // (koneksi putus saat menyimpan sebelumnya), (2) apakah nomor bon sudah dipakai.
  const bon = form.order_no.value.trim();
  if (mode === "new" || (bon && bon.toLowerCase() !== String(editing?.order_no || "").toLowerCase())) {
    msg.textContent = "Mengecek...";
    try {
      const c = await api(`/api/orders/check-bon?no=${encodeURIComponent(bon)}${mode === "edit" ? `&exclude=${editing.id}` : `&token=${clientToken}`}`);
      if (c.savedId) {
        if (sameAsForm(c.saved)) {
          setDirty(false);
          clientToken = newToken();
          toast("Order ini ternyata sudah tersimpan sebelumnya (koneksi sempat putus). Tidak disimpan dua kali.", false, 6000);
          try { patchOrder(await api(`/api/orders/${c.savedId}`)); } catch (err) { /* tetap lanjut */ }
          location.hash = `#/order/${c.savedId}`;
          return;
        }
        clientToken = newToken(); // token lama milik order lain: pakai token baru
      }
      if (c.taken) {
        msg.textContent = `Nomor bon "${bon}" sudah dipakai order aktif lain${c.order?.wearer_name ? ` (${c.order.wearer_name})` : ""}. Huruf besar/kecil dianggap sama.`;
        form.order_no.focus();
        btn.disabled = false;
        return;
      }
    } catch (err) { /* jika cek gagal, server tetap mengecek saat menyimpan */ }
  }
  const fd = new FormData();
  for (const k of ["customer_name", "customer_phone", "order_no", "wearer_name", "garment_type", "delivery_date", "size", "quantity", "notes"]) fd.append(k, form[k].value);
  if (mode === "new" && form.folder_id.value) fd.append("folder_id", form.folder_id.value);
  const master = form.master.files[0];
  const sketch = form.sketch.files[0];
  const details = [...form.details.files].slice(0, Number(form.details.dataset.max || 10));
  const all = [master, sketch, ...details].filter(Boolean);
  let before = 0, after = 0, n = 0;
  const squeeze = async (f) => {
    msg.textContent = `Mengompres foto ${++n} dari ${all.length}...`;
    before += f.size;
    const out = await compressImage(f);
    after += out.size;
    return out;
  };
  try {
    if (master) {
      fd.append("master", await squeeze(master));
      const thumb = await makeThumb(master);
      if (thumb) fd.append("thumb", thumb);
    }
    if (sketch) fd.append("sketch", await squeeze(sketch));
    for (const d of details) fd.append("details", await squeeze(d));
  } catch (err) {
    msg.textContent = err.message || "Gagal mengompres foto.";
    btn.disabled = false;
    return;
  }
  const saved = all.length ? ` Foto dikompres: ${fmtSize(before)} menjadi ${fmtSize(after)}.` : "";
  msg.textContent = "Menyimpan...";
  try {
    let o;
    if (mode === "edit") {
      fd.append("version", editing.version);
      fd.append("remove_images", [...removeIds].join(","));
      o = await api(`/api/orders/${editing.id}/update`, { method: "POST", body: fd });
    } else {
      // Token yang sama dipakai jika staf menekan Simpan lagi setelah koneksi putus,
      // sehingga order yang ternyata sudah tersimpan tidak dibuat dua kali.
      fd.append("client_token", clientToken);
      o = await api("/api/orders", { method: "POST", body: fd });
    }
    patchOrder(o);
    if (mode === "new" && o.folder_id) loadFolders().catch(() => {});
    setDirty(false);
    clientToken = newToken();
    toast((o.alreadySaved ? "Order ini ternyata sudah tersimpan sebelumnya." : mode === "edit" ? "Perubahan disimpan." : "Order disimpan.") + (o.alreadySaved ? "" : saved), false, 5000);
    location.hash = `#/order/${o.id}`;
  } catch (err) {
    if (err.code === "CONFLICT" && err.data?.order) {
      // Isian digabung per kolom (sama seperti Input Produksi), bukan langsung ditimpa saat Simpan ditekan lagi.
      patchOrder(err.data.order);
      mergeConflict(err.data.order);
    } else if (!err.status) {
      msg.textContent = "Koneksi terputus saat menyimpan. Cek internet lalu klik Simpan lagi (order tidak akan tersimpan dua kali).";
    } else {
      msg.textContent = err.message;
    }
  } finally {
    btn.disabled = Object.keys(conflicts).length > 0;
  }
});

$("#formBack").addEventListener("click", () => { if (history.length > 1) history.back(); else location.hash = "#/orders"; });
export const markFormClean = () => setDirty(false);
