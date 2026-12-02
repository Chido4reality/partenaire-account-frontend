// PRODUCT PHOTOS (Peter 2026-12-02; BE migration 20261208a) — the tiny thumbnail the guest menu and Bar Mode show.
// Made HERE, on the phone, from the photo already chosen: a square 128 px centre crop, WebP (JPEG where the browser
// cannot write WebP), quality lowered step by step until it is ≤ 15 KB. The server only checks it (≤ 20 KB, real
// WebP / JPEG bytes). A thumbnail that cannot be made is simply left out: the photo still uploads, as before.
export const THUMB_PX = 128;
export const THUMB_TARGET_BYTES = 15 * 1024;

const bytesOf = (dataUrl) => Math.floor(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

// a data URL (or object URL) → a thumbnail data URL, or null
export async function makeThumb(src) {
  try {
    const img = await loadImage(src);
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (!w || !h) return null;
    const side = Math.min(w, h), c = document.createElement("canvas");
    c.width = THUMB_PX; c.height = THUMB_PX;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, THUMB_PX, THUMB_PX);
    const webp = c.toDataURL("image/webp", 0.7).startsWith("data:image/webp");
    const type = webp ? "image/webp" : "image/jpeg";
    for (const q of [0.7, 0.55, 0.4, 0.3]) {
      const out = c.toDataURL(type, q);
      if (bytesOf(out) <= THUMB_TARGET_BYTES) return out;
    }
    return null;
  } catch { return null; }
}

// the upload body for POST /products/:id/photo: the photo + its thumbnail when one could be made
export async function photoBody(dataUrl) {
  const thumb = await makeThumb(dataUrl);
  return thumb ? { data_url: dataUrl, thumb_data_url: thumb } : { data_url: dataUrl };
}
