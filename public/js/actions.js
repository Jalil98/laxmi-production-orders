// Aksi order yang dipakai di Daftar Order, kartu, dan Input Produksi.
import { api, postJSON, patchOrder, removeOrder, toast, dialog, canCreate, canFinish, state, folderById, esc, $, openModal, closeModal, loadFolders, emit } from "./core.js";

// Bentrok versi: data sudah diubah orang lain. Server mengirim data terbaru.
export function handleError(err) {
  if (err.code === "CONFLICT" && err.data?.order) {
    patchOrder(err.data.order);
    toast(err.message, true, 6000);
    return;
  }
  toast(err.message, true);
}

export async function setStatus(o, to) {
  try {
    const res = await postJSON(`/api/orders/${o.id}/status`, { status: to, version: o.version });
    patchOrder(res);
    toast(to === "completed" ? "Order ditandai selesai." : to === "in_production" ? "Order dibuka lagi." : "Status diperbarui.");
    return res;
  } catch (e) { handleError(e); return null; }
}

export async function cancelOrder(o) {
  const reason = await dialog({
    title: "Batalkan order?",
    text: `Order ${o.order_no || ""} ${o.wearer_name} akan ditandai Dibatalkan. Nomor bon bisa dipakai lagi untuk order baru. Order masih bisa dipulihkan.`,
    ok: "Batalkan order", danger: true,
    input: { label: "Alasan (opsional)", maxLength: 300, placeholder: "Contoh: salah input, customer batal" }
  });
  if (reason === null) return null;
  try {
    const res = await postJSON(`/api/orders/${o.id}/status`, { status: "cancelled", version: o.version, reason });
    patchOrder(res);
    toast("Order dibatalkan.");
    return res;
  } catch (e) { handleError(e); return null; }
}

export async function restoreOrder(o) {
  try {
    const res = await postJSON(`/api/orders/${o.id}/status`, { status: "restore", version: o.version });
    patchOrder(res);
    toast("Order dipulihkan.");
    return res;
  } catch (e) { handleError(e); return null; }
}

export async function archiveOrder(o, archived = true) {
  try {
    const res = await postJSON(`/api/orders/${o.id}/archive`, { archived });
    patchOrder(res);
    toast(archived ? "Order dipindahkan ke Arsip." : "Order dikeluarkan dari Arsip.");
    return res;
  } catch (e) { handleError(e); return null; }
}

export async function deleteOrder(o) {
  const label = o.order_no || o.wearer_name;
  const typed = await dialog({
    title: "Hapus permanen?",
    text: `Order "${label}" beserta semua fotonya akan dihapus permanen dan tidak bisa dikembalikan. Jika hanya salah input, lebih aman pakai Batalkan.`,
    ok: "Hapus permanen", danger: true,
    input: { label: `Ketik HAPUS untuk konfirmasi`, maxLength: 10 }
  });
  if (typed === null) return false;
  if (typed.trim().toUpperCase() !== "HAPUS") { toast("Penghapusan dibatalkan (konfirmasi tidak sesuai).", true); return false; }
  try {
    await postJSON(`/api/orders/${o.id}/delete`, {});
    removeOrder(o.id);
    toast("Order dihapus permanen.");
    await loadFolders();
    return true;
  } catch (e) { handleError(e); return false; }
}

// ---------- Pindahkan ke folder ----------
let moveIds = [];
let pendingMove = null; // dipakai saat "buat folder baru lalu pindahkan"
export function openMoveModal(ids) {
  moveIds = ids;
  $("#moveTitle").textContent = ids.length > 1 ? `Pindahkan ${ids.length} order ke...` : "Pindahkan order ke...";
  const cur = ids.length === 1 ? (state.orders.find((o) => o.id === ids[0])?.folder_id ?? null) : undefined;
  $("#moveList").innerHTML = [
    `<button type="button" class="move-opt" data-move-to="root"${cur === null ? " disabled" : ""}><span class="move-ico" aria-hidden="true">↩</span>Belum dikelompokkan${cur === null ? " <small>(saat ini)</small>" : ""}</button>`,
    ...state.folders.map((f) => `<button type="button" class="move-opt" data-move-to="${f.id}"${cur === f.id ? " disabled" : ""}><span class="move-ico folder-ico" aria-hidden="true"></span><span>${esc(f.name)} <small>${f.order_count} order${cur === f.id ? ", saat ini" : ""}</small></span></button>`),
    `<button type="button" class="move-opt move-new" data-move-to="new"><span class="move-ico" aria-hidden="true">+</span>Buat folder baru lalu pindahkan</button>`
  ].join("");
  openModal($("#moveModal"));
}
$("#moveList").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-move-to]");
  if (!b) return;
  const ids = moveIds;
  closeModal($("#moveModal"));
  if (b.dataset.moveTo === "new") { pendingMove = ids; openFolderModal(null); return; }
  await moveOrders(ids, b.dataset.moveTo === "root" ? null : Number(b.dataset.moveTo));
});

export async function moveOrders(ids, folderId, beforeAnimate) {
  if (beforeAnimate) await beforeAnimate();
  try {
    const res = await postJSON("/api/orders/move", { order_ids: ids, folder_id: folderId });
    res.orders.forEach(patchOrder);
    await loadFolders();
    emit("moved", ids);
    toast(`${ids.length} order dipindahkan ke "${folderId ? folderById(folderId)?.name : "Belum dikelompokkan"}".`);
    return true;
  } catch (e) { handleError(e); emit("orders-changed", {}); return false; }
}

// ---------- Modal folder (buat / ubah) ----------
export function openFolderModal(folder) {
  $("#folderModalTitle").textContent = folder ? "Ubah folder" : (pendingMove ? "Folder baru (order akan dipindahkan ke sini)" : "Folder baru");
  $("#folderName").value = folder ? folder.name : "";
  $("#folderDesc").value = folder ? folder.description : "";
  $("#folderForm").dataset.editId = folder ? folder.id : "";
  $("#folderMsg").textContent = "";
  // Jika modal ditutup tanpa menyimpan, rencana pindah dibatalkan (tidak terbawa ke folder berikutnya).
  openModal($("#folderModal"), { onClose: (reason) => { if (reason !== "saved") pendingMove = null; } });
}
$("#folderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = $("#folderForm").dataset.editId;
  const name = $("#folderName").value.trim();
  if (!name) { $("#folderMsg").textContent = "Nama folder wajib diisi."; return; }
  $("#folderSave").disabled = true;
  try {
    const body = { name, description: $("#folderDesc").value };
    const f = await postJSON(editId ? `/api/folders/${editId}/update` : "/api/folders", body);
    const ids = pendingMove;
    pendingMove = null;
    closeModal($("#folderModal"), "saved");
    await loadFolders();
    if (ids && !editId) await moveOrders(ids, f.id);
    else toast(editId ? "Folder diperbarui." : `Folder "${f.name}" dibuat.`);
  } catch (err) {
    $("#folderMsg").textContent = err.message;
  } finally {
    $("#folderSave").disabled = false;
  }
});

// ---------- Menu aksi untuk satu order ----------
export function orderMenuItems(o, { onView, onEdit } = {}) {
  const admin = canCreate();
  const items = [];
  if (onView) items.push({ label: "Lihat & unduh kartu", run: onView });
  if (admin && o.status !== "cancelled") items.push({ label: "Ubah order", run: onEdit });
  if (admin && !o.archived_at) items.push({ label: "Pindahkan ke folder", run: () => openMoveModal([o.id]) });
  if (canFinish() && ["incoming", "in_production"].includes(o.status)) items.push({ label: "Tandai selesai", run: () => setStatus(o, "completed") });
  if (canFinish() && o.status === "completed") items.push({ label: "Buka lagi (belum selesai)", run: () => setStatus(o, "in_production") });
  if (admin) {
    items.push("-");
    if (o.status === "cancelled") items.push({ label: "Pulihkan order", run: () => restoreOrder(o) });
    else items.push({ label: "Batalkan order", run: () => cancelOrder(o), danger: true });
    if (["completed", "cancelled"].includes(o.status)) items.push({ label: o.archived_at ? "Keluarkan dari arsip" : "Arsipkan", run: () => archiveOrder(o, !o.archived_at) });
    items.push({ label: "Hapus permanen", run: () => deleteOrder(o), danger: true });
  }
  return items;
}
