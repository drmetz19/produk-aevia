/** Kompres foto di browser sebelum diunggah: sisi terpanjang ≤ 2048 px, WebP kualitas 0,82 (±300–600 KB). PDF tidak diubah. */
export async function compressForUpload(file: File): Promise<{ blob: Blob; type: string }> {
  if (file.type === "application/pdf") return { blob: file, type: file.type };
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions).catch(() => null);
  if (!bmp) return { blob: file, type: file.type };
  const max = 2048;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k);
  const h = Math.round(bmp.height * k);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const webp = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.82));
  if (webp && webp.type === "image/webp") return { blob: webp, type: "image/webp" };
  const jpg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  return jpg ? { blob: jpg, type: "image/jpeg" } : { blob: file, type: file.type };
}

export const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
