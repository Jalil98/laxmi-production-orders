// Kompres foto di browser: WebP maks. 200 KB (Safari yang belum bisa WebP: JPEG maks. 200 KB).
export const MAX_PHOTO = 200 * 1024;

// Cek sekali apakah browser bisa membuat WebP, supaya Safari tidak membuang waktu mencoba.
const canWebp = (() => {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 2;
    return c.toDataURL("image/webp").startsWith("data:image/webp");
  } catch (e) { return false; }
})();
const TYPE = canWebp ? "image/webp" : "image/jpeg";
const EXT = canWebp ? "webp" : "jpg";

async function decode(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (e) {
    // Cadangan untuk browser lama.
    const url = URL.createObjectURL(file);
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      return im;
    } finally { URL.revokeObjectURL(url); }
  }
}
const toBlob = (c, q) => new Promise((r) => c.toBlob(r, TYPE, q));

function draw(img, maxDim) {
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const s = Math.min(1, maxDim / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; // PNG transparan diberi latar putih (bukan hitam)
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export async function compressImage(file, maxBytes = MAX_PHOTO) {
  if (file.type === "image/webp" && file.size <= maxBytes) return file;
  const img = await decode(file);
  const base = (file.name || "foto").replace(/\.[^.]+$/, "").slice(0, 60);
  const qualities = canWebp ? [0.84, 0.74, 0.64, 0.54] : [0.82, 0.7, 0.58];
  let maxDim = canWebp ? 2200 : 1800;
  while (maxDim >= 320) {
    const c = draw(img, maxDim);
    for (const q of qualities) {
      const blob = await toBlob(c, q);
      if (blob && blob.size <= maxBytes) return new File([blob], `${base}.${EXT}`, { type: blob.type });
    }
    maxDim = Math.round(maxDim * 0.78);
  }
  throw new Error(`Foto "${file.name}" tidak bisa dikompres di bawah 200 KB.`);
}

export async function makeThumb(file) {
  try {
    const img = await decode(file);
    const c = draw(img, 600);
    const blob = await toBlob(c, 0.8);
    return blob ? new File([blob], `thumb.${EXT}`, { type: blob.type }) : null;
  } catch (e) {
    return null;
  }
}
