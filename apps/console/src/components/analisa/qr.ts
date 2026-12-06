import jsQR from "jsqr";

/** Baca QR/barcode 2D dari sebuah gambar (di browser). Mengembalikan tautan web di dalamnya, atau null bila bukan QR bertautan. */
export async function readQrLink(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return null;
  try {
    // coba beberapa ukuran: QR kecil di screenshot besar terbaca di resolusi penuh, QR besar lebih cepat di ukuran kecil
    for (const max of [1000, 1800, 2800]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k));
      const h = Math.max(1, Math.round(bmp.height * k));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const hit = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" });
      const text = hit?.data.trim();
      if (text && /^https?:\/\/\S+$/i.test(text)) return text;
      if (k === 1) break;
    }
    return null;
  } finally {
    bmp.close();
  }
}
