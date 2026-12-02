// Ambil foto dari kamera (laptop & HP) lalu masukkan ke kolom upload yang sama.
// Browser hanya mengizinkan kamera di https:// atau http://localhost.
import { $, openModal, closeModal, toast } from "./core.js";

const modal = $("#camModal");
const video = $("#camVideo"), shot = $("#camShot"), msg = $("#camMsg"), count = $("#camCount");
const btnSnap = $("#camSnap"), btnRetake = $("#camRetake"), btnUse = $("#camUse"), btnSwitch = $("#camSwitch");

const targets = {
  master: { input: () => document.querySelector('#orderForm input[name="master"]'), multiple: false, title: "Foto gambar master" },
  sketch: { input: () => document.querySelector('#orderForm input[name="sketch"]'), multiple: false, title: "Foto sketsa / flat drawing" },
  details: { input: () => document.querySelector("#details"), multiple: true, title: "Foto detail & pola penjahit" }
};

let stream = null, facing = "environment", target = null, lastBlob = null, added = 0;
let session = 0; // naik setiap kamera dibuka/ditutup; mencegah kamera menyala setelah jendela ditutup

const hasCamera = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext;
const maxFor = (t) => (t.multiple ? Number(t.input().dataset.max || 10) : 1);

function addFiles(t, files) {
  const input = t.input();
  const dt = new DataTransfer();
  if (t.multiple) [...input.files].forEach((f) => dt.items.add(f));
  for (const f of files) {
    if (t.multiple && dt.files.length >= maxFor(t)) break;
    dt.items.add(f);
    if (!t.multiple) break;
  }
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return input.files.length;
}

function nativeCapture(t) {
  const tmp = document.createElement("input");
  tmp.type = "file";
  tmp.accept = "image/*";
  tmp.setAttribute("capture", "environment");
  tmp.onchange = () => tmp.files.length && addFiles(t, tmp.files);
  tmp.click();
}

function stopStream() {
  if (stream) stream.getTracks().forEach((tr) => tr.stop());
  stream = null;
  video.srcObject = null;
}

async function startStream() {
  const my = ++session;
  stopStream();
  msg.textContent = "Menyalakan kamera...";
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false
    });
    if (my !== session || modal.hidden) { s.getTracks().forEach((tr) => tr.stop()); return; } // jendela sudah ditutup
    stream = s;
    video.srcObject = s;
    await video.play().catch(() => {});
    const settings = s.getVideoTracks()[0].getSettings();
    video.classList.toggle("mirror", settings.facingMode === "user" || (!settings.facingMode && facing === "user"));
    msg.textContent = "";
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    btnSwitch.hidden = cams.length < 2;
  } catch (e) {
    if (my !== session) return;
    msg.textContent = e.name === "NotAllowedError" ? "Izin kamera ditolak. Izinkan kamera di pengaturan browser, lalu coba lagi."
      : e.name === "NotFoundError" ? "Kamera tidak ditemukan di perangkat ini." : "Kamera tidak bisa dibuka: " + e.message;
  }
}

function showLive() {
  shot.hidden = true;
  video.hidden = false;
  btnSnap.hidden = false;
  btnRetake.hidden = btnUse.hidden = true;
  lastBlob = null;
}

function open(key) {
  target = targets[key];
  if (target.multiple && maxFor(target) <= target.input().files.length) { toast("Jumlah foto detail sudah maksimal.", true); return; }
  if (!hasCamera()) return nativeCapture(target);
  added = 0;
  count.textContent = "";
  $("#camTitle").textContent = target.title;
  btnUse.textContent = target.multiple ? "Pakai & ambil lagi" : "Pakai foto ini";
  showLive();
  openModal(modal, { onClose: cleanup });
  startStream();
}

function cleanup() {
  session++;
  stopStream();
  if (shot.src) URL.revokeObjectURL(shot.src);
  shot.removeAttribute("src");
}
export const closeCamera = () => { if (!modal.hidden) closeModal(modal, "close"); };

btnSnap.onclick = () => {
  if (!stream || !video.videoWidth) return;
  const c = document.createElement("canvas");
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext("2d").drawImage(video, 0, 0);
  c.toBlob((blob) => {
    lastBlob = blob;
    if (shot.src) URL.revokeObjectURL(shot.src);
    shot.src = URL.createObjectURL(blob);
    shot.hidden = false;
    video.hidden = true;
    btnSnap.hidden = true;
    btnRetake.hidden = btnUse.hidden = false;
    btnUse.focus();
  }, "image/jpeg", 0.92);
};
btnRetake.onclick = showLive;
btnUse.onclick = () => {
  if (!lastBlob) return;
  const name = `kamera-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
  const total = addFiles(target, [new File([lastBlob], name, { type: "image/jpeg" })]);
  if (!target.multiple) return closeCamera();
  added++;
  const max = maxFor(target);
  count.textContent = `${added} foto ditambahkan (total ${total} dari maksimal ${max}). Tutup jika sudah selesai.`;
  if (total >= max) return closeCamera();
  showLive();
};
btnSwitch.onclick = () => { facing = facing === "environment" ? "user" : "environment"; startStream(); };
$("#camClose").onclick = closeCamera;

document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-cam]");
  if (b) open(b.dataset.cam);
});
// Kamera dimatikan jika tab disembunyikan atau pindah halaman.
document.addEventListener("visibilitychange", () => { if (document.hidden) closeCamera(); });
window.addEventListener("hashchange", closeCamera);
window.addEventListener("pagehide", cleanup);
