// Halaman Kelola Akun (superadmin): akun staf, penyimpanan, ekspor, perawatan, riwayat aktivitas.
import { $, esc, state, api, postJSON, toast, dialog, openModal, closeModal, fmtDateTime, fmtSize, ROLE_LABEL, auditDetailHTML } from "./core.js";
import { makeThumb } from "./compress.js";

let users = [];
let editingUser = null;
let auditBefore = null;

export async function showAdmin() {
  await Promise.all([loadUsers(), loadStats(), loadAudit(true)]);
}

async function loadUsers() {
  try {
    users = await api("/api/users");
    renderUsers();
  } catch (e) { $("#userTable").innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
}

function renderUsers() {
  $("#userTable").innerHTML = `<thead><tr><th>Nama</th><th>Nama pengguna</th><th>Email</th><th>Peran</th><th>Status</th><th>Terakhir masuk</th><th><span class="sr-only">Aksi</span></th></tr></thead><tbody>${
    users.map((u) => {
      const me = u.id === state.user.id;
      return `<tr class="${u.active ? "" : "inactive"}">
      <td data-label="Nama"><b>${esc(u.name)}</b>${me ? ' <small class="muted">(Anda)</small>' : ""}</td>
      <td data-label="Nama pengguna">${esc(u.username)}</td>
      <td data-label="Email">${u.email ? esc(u.email) : '<span class="warn-text">Belum ada (belum bisa masuk)</span>'}</td>
      <td data-label="Peran">${esc(ROLE_LABEL[u.role] || u.role)}</td>
      <td data-label="Status">${u.active ? (u.must_change_password ? "Aktif · password sementara" : "Aktif") : "Nonaktif"}</td>
      <td data-label="Terakhir masuk">${u.last_login_at ? esc(fmtDateTime(u.last_login_at)) : "-"}</td>
      <td class="row-actions"><button type="button" class="btn ghost sm" data-edit-user="${u.id}">Ubah</button>${me ? "" : `<button type="button" class="btn ghost sm" data-reset-user="${u.id}">Reset password</button><button type="button" class="btn ghost sm danger" data-delete-user="${u.id}">Hapus</button>`}</td>
    </tr>`;
    }).join("")}</tbody>`;
}

async function loadStats() {
  try {
    const s = await api("/api/admin/stats");
    const otp = { email: `Masuk memakai kode OTP lewat email${s.smtp ? "" : " (SMTP belum diisi!)"}.`, log: "Mode uji: kode OTP ditulis di log server, BUKAN dikirim email.", off: "OTP mati: masuk hanya dengan password (mode uji)." }[s.otpMode];
    $("#otpStatus").textContent = otp || "";
    $("#otpStatus").classList.toggle("warn-text", s.otpMode !== "email");
    $("#statsBox").innerHTML = [
      ["Ukuran database", fmtSize(Number(s.db_bytes))],
      ["Total foto", `${s.images} file · ${fmtSize(Number(s.image_bytes))}`],
      ["Order", `${s.orders} (arsip ${s.archived})`],
      ["Foto detail di arsip", fmtSize(Number(s.archived_detail_bytes))]
    ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${esc(v)}</b></div>`).join("");
  } catch (e) { $("#statsBox").textContent = e.message; }
}

let auditLoading = null;
let auditSeq = 0;
async function loadAudit(reset = false) {
  // Klik cepat dua kali tidak memuat halaman yang sama dua kali.
  if (!reset && auditLoading) return auditLoading;
  const seq = ++auditSeq;
  auditLoading = (async () => {
  if (reset) { auditBefore = null; $("#auditList").innerHTML = ""; }
  $("#moreAudit").disabled = true;
  try {
    const d = await api(`/api/audit${auditBefore ? `?before=${auditBefore}` : ""}`);
    if (seq !== auditSeq) return; // sudah ada permintaan yang lebih baru
    const link = (r) => (r.entity === "order" && r.entity_id && r.action !== "order_delete" ? ` <a href="#/order/${r.entity_id}">lihat</a>` : "");
    const html = d.items.map((r) => `<li><span class="h-time">${esc(fmtDateTime(r.created_at))}</span><b>${esc(r.who || "Sistem")}</b> ${esc(r.summary)}${link(r)}${auditDetailHTML(r.details)}</li>`).join("");
    $("#auditList").insertAdjacentHTML("beforeend", html || (reset ? '<li class="muted">Belum ada aktivitas.</li>' : ""));
    auditBefore = d.items.length ? d.items[d.items.length - 1].id : auditBefore;
    $("#moreAudit").hidden = !d.more;
  } catch (e) { $("#auditList").innerHTML = `<li>${esc(e.message)}</li>`; }
  finally { $("#moreAudit").disabled = false; }
  })();
  try { await auditLoading; } finally { if (seq === auditSeq) auditLoading = null; }
}
$("#moreAudit").addEventListener("click", () => loadAudit(false));

function openUserModal(u) {
  editingUser = u || null;
  $("#userModalTitle").textContent = u ? `Ubah akun ${u.username}` : "Tambah akun";
  $("#uName").value = u?.name || "";
  $("#uUsername").value = u?.username || "";
  $("#uUsername").disabled = !!u;
  $("#uEmail").value = u?.email || "";
  $("#uRole").value = u?.role || "production";
  $("#uActiveRow").hidden = !u;
  $("#uActive").checked = u ? u.active : true;
  $("#uPwNote").hidden = !!u;
  $("#userMsg").textContent = "";
  openModal($("#userModal"));
}

$("#addUserBtn").addEventListener("click", () => openUserModal(null));
$("#userTable").addEventListener("click", async (e) => {
  const ed = e.target.closest("[data-edit-user]");
  if (ed) return openUserModal(users.find((u) => u.id === Number(ed.dataset.editUser)));
  const rs = e.target.closest("[data-reset-user]");
  if (rs) {
    const u = users.find((x) => x.id === Number(rs.dataset.resetUser));
    const ok = await dialog({ title: `Reset password ${u.name}?`, text: "Hanya akun ini yang direset. Password sementara akan dibuat, dan semua sesi masuk akun ini dikeluarkan.", ok: "Reset password", danger: true });
    if (!ok) return;
    try {
      const r = await postJSON(`/api/users/${u.id}/reset-password`, {});
      await dialog({ title: "Password sementara", text: `Berikan password ini kepada ${u.name}. Ia wajib menggantinya saat masuk berikutnya. Password ini tidak akan ditampilkan lagi.`, secret: r.tempPassword, ok: "Selesai", cancel: null });
      loadUsers(); loadAudit(true);
    } catch (err) { toast(err.message, true); }
    return;
  }
  const del = e.target.closest("[data-delete-user]");
  if (del) {
    const u = users.find((x) => x.id === Number(del.dataset.deleteUser));
    const ok = await dialog({
      title: `Hapus akun ${u.name}?`,
      text: `Akun "${u.username}" dihapus dari daftar dan tidak bisa masuk lagi. Order dan riwayat yang pernah dibuat ${u.name} tetap ada, lengkap dengan namanya.\n\nKetik HAPUS untuk melanjutkan.`,
      input: { label: "Ketik HAPUS", maxLength: 10 }, ok: "Hapus akun", danger: true
    });
    if (ok === null || ok === false) return;
    if (String(ok).trim().toUpperCase() !== "HAPUS") { toast("Akun tidak dihapus (konfirmasi tidak sesuai).", true); return; }
    try {
      await postJSON(`/api/users/${u.id}/delete`, {});
      toast(`Akun ${u.username} dihapus.`);
      loadUsers(); loadAudit(true);
    } catch (err) { toast(err.message, true); }
  }
});

$("#userForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = { name: $("#uName").value.trim(), username: $("#uUsername").value.trim().toLowerCase(), email: $("#uEmail").value.trim(), role: $("#uRole").value, active: $("#uActive").checked };
  if (!body.name) { $("#userMsg").textContent = "Nama wajib diisi."; return; }
  if (!body.email) { $("#userMsg").textContent = "Email wajib diisi. Tanpa email, akun tidak bisa masuk (kode masuk dikirim ke email)."; $("#uEmail").focus(); return; }
  $("#userSave").disabled = true;
  try {
    if (editingUser) {
      await postJSON(`/api/users/${editingUser.id}/update`, body);
      closeModal($("#userModal"));
      toast("Akun diperbarui.");
    } else {
      const r = await postJSON("/api/users", body);
      closeModal($("#userModal"));
      if (r.tempPassword) await dialog({ title: "Akun dibuat", text: `Berikan nama pengguna "${r.user.username}" dan password sementara ini kepada ${r.user.name}. Wajib diganti saat masuk pertama. Password ini tidak akan ditampilkan lagi.`, secret: r.tempPassword, ok: "Selesai", cancel: null });
    }
    loadUsers(); loadAudit(true);
  } catch (err) {
    $("#userMsg").textContent = err.message;
  } finally {
    $("#userSave").disabled = false;
  }
});

$("#purgeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const days = Number($("#purgeDays").value);
  if (!Number.isInteger(days) || days < 30) { toast("Isi minimal 30 hari.", true); return; }
  const ok = await dialog({ title: "Bersihkan foto arsip?", text: `Foto detail & sketsa dari order yang diarsipkan lebih dari ${days} hari lalu akan dihapus permanen. Gambar master dan data order tetap ada.`, ok: "Bersihkan", danger: true });
  if (!ok) return;
  try {
    const r = await postJSON("/api/admin/purge-photos", { days });
    toast(r.deleted
      ? `${r.deleted} foto (${fmtSize(r.freedBytes)}) dihapus. Ruangnya dipakai ulang untuk foto baru; klik "Padatkan database" agar ukuran database turun.`
      : "Tidak ada foto arsip yang cocok untuk dihapus.", false, 7000);
    loadStats(); loadAudit(true);
  } catch (err) { toast(err.message, true); }
});

$("#compactBtn").addEventListener("click", async () => {
  const ok = await dialog({
    title: "Padatkan database?",
    text: "Selama proses, SEMUA staf tidak bisa membuka, menyimpan, atau mengubah order dan foto (aplikasi seperti berhenti). Lamanya beberapa detik sampai beberapa menit, tergantung jumlah foto.\n\nLakukan di luar jam kerja. Jika ada staf yang sedang menyimpan, proses dibatalkan otomatis dan bisa dicoba lagi nanti.",
    ok: "Padatkan sekarang", danger: true
  });
  if (!ok) return;
  const btn = $("#compactBtn");
  btn.disabled = true;
  $("#maintMsg").textContent = "Memadatkan database...";
  try {
    const r = await postJSON("/api/admin/compact", {});
    $("#maintMsg").textContent = `Selesai: ${fmtSize(r.before)} menjadi ${fmtSize(r.after)}.`;
    loadStats(); loadAudit(true);
  } catch (err) { $("#maintMsg").textContent = err.message; }
  finally { btn.disabled = false; }
});

// Thumbnail lama (v1.8) dari PNG transparan bisa berlatar hitam. Gambar master diperiksa di browser;
// hanya yang benar-benar transparan dibuatkan thumbnail baru berlatar putih.
async function hasTransparency(blob) {
  const bmp = await createImageBitmap(blob);
  const w = Math.min(200, bmp.width), h = Math.max(1, Math.round(bmp.height * (w / bmp.width)));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
$("#fixThumbsBtn").addEventListener("click", async () => {
  const btn = $("#fixThumbsBtn"), msg = $("#maintMsg");
  btn.disabled = true;
  try {
    // Hanya order yang belum pernah diperiksa (hasil pemeriksaan disimpan di server).
    const list = await api("/api/admin/thumb-candidates");
    if (!list.length) { msg.textContent = "Semua gambar kecil sudah diperiksa. Tidak ada yang perlu diperbaiki."; return; }
    let fixed = 0;
    const failed = [], clean = [];
    for (let i = 0; i < list.length; i++) {
      msg.textContent = `Memeriksa gambar ${i + 1} dari ${list.length}...`;
      try {
        const r = await fetch(`/api/images/${list[i].master_id}`, { credentials: "same-origin" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const blob = await r.blob();
        if (!(await hasTransparency(blob))) { clean.push(list[i].order_id); continue; }
        const thumb = await makeThumb(new File([blob], "master", { type: blob.type }));
        if (!thumb) throw new Error("gagal membuat gambar kecil");
        const fd = new FormData();
        fd.append("thumb", thumb);
        await api(`/api/orders/${list[i].order_id}/thumb`, { method: "POST", body: fd });
        fixed++;
      } catch (e) {
        failed.push(list[i].order_id);
      }
    }
    if (clean.length) await postJSON("/api/admin/thumb-checked", { order_ids: clean }).catch(() => {});
    msg.textContent = [
      fixed ? `${fixed} gambar kecil diperbaiki (latar putih). Muat ulang halaman untuk melihatnya.` : "Tidak ada gambar kecil yang perlu diperbaiki.",
      failed.length ? `${failed.length} gagal diperiksa (order ${failed.map((x) => "#" + x).join(", ")}). Klik tombol ini lagi untuk mencoba ulang.` : ""
    ].filter(Boolean).join(" ");
    msg.classList.toggle("warn-text", failed.length > 0);
  } catch (err) { msg.textContent = err.message; }
  finally { btn.disabled = false; }
});
