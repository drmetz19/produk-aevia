/**
 * Baca QR/barcode dari gambar (mis. screenshot hasil skin analyzer) langsung di HP admin.
 * Gambar tidak dikirim ke server; yang disimpan hanya teks/link hasil bacaan.
 * 1) BarcodeDetector bawaan browser (Chrome Android: QR + barcode umum) bila ada.
 * 2) Cadangan: jsQR (QR saja), dicoba di beberapa ukuran karena QR kecil di screenshot besar.
 */
type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = { new (o?: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

async function viaDetector(bmp: ImageBitmap): Promise<string[]> {
  const Ctor = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (!Ctor) return [];
  try {
    const formats = (await Ctor.getSupportedFormats?.()) ?? ["qr_code"];
    const found = await new Ctor({ formats }).detect(bmp);
    return found.map((f) => f.rawValue).filter(Boolean);
  } catch {
    return [];
  }
}

async function viaJsQr(bmp: ImageBitmap): Promise<string[]> {
  const { default: jsQR } = await import("jsqr");
  const longest = Math.max(bmp.width, bmp.height);
  for (const target of [Math.min(longest, 2000), 1200, 800]) {
    const scale = target / longest;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(bmp, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const r = jsQR(img.data, w, h, { inversionAttempts: "attemptBoth" });
    if (r?.data) return [r.data];
  }
  return [];
}

/** Semua teks QR/barcode yang terbaca di gambar (bisa lebih dari satu). Kosong bila tidak ada. */
export async function readCodesFromImage(file: File): Promise<string[]> {
  const bmp = await createImageBitmap(file);
  try {
    const a = await viaDetector(bmp);
    const out = a.length ? a : await viaJsQr(bmp);
    return [...new Set(out.map((s) => s.trim()).filter(Boolean))];
  } finally {
    bmp.close();
  }
}
