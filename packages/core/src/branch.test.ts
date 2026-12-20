import { describe, expect, it } from "vitest";
import { checkQuickFile, sniffQuickFile } from "./branch";

// Berkas asli kecil dari encoder Chromium (canvas.toDataURL), bukan buatan tangan.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALIA0Wv/2Q==",
  "base64",
);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4AWI62RT1H4SZGKAAAAAA///BxFVyAAAABklEQVQDAEcaBU3UCuQkAAAAAElFTkSuQmCC", "base64");
const WEBP = Buffer.from(
  "UklGRhoCAABXRUJQVlA4WAoAAAAgAAAAAQAAAQAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggLAAAANABAJ0BKgIAAgABQCYloAJ0ugH4AAOwAP7lhz/4s5GI7PN/8lNf426kAAAA",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");

const cat = (...parts: (Buffer | string)[]) => Buffer.concat(parts.map((p) => (typeof p === "string" ? Buffer.from(p) : p)));
const reason = (b: Uint8Array) => {
  const r = checkQuickFile(b);
  return r.ok ? r.type : r.reason;
};

describe("checkQuickFile: berkas sah lolos", () => {
  it("JPEG, PNG, WebP, PDF asli dikenali dari isinya", () => {
    expect(sniffQuickFile(JPEG)).toBe("image/jpeg");
    expect(sniffQuickFile(PNG)).toBe("image/png");
    expect(sniffQuickFile(WEBP)).toBe("image/webp");
    expect(sniffQuickFile(PDF)).toBe("application/pdf");
  });
  it("JPEG kamera HP dengan data setelah EOI (trailer biner) tetap lolos", () => {
    const trailer = Buffer.alloc(200 * 1024, 0x5a); // mis. video foto bergerak yang ditempel di belakang
    trailer.write("ftypmp42", 4);
    expect(reason(cat(JPEG, trailer))).toBe("image/jpeg");
  });
  it("JPEG dengan segmen APP besar (EXIF + thumbnail ber-EOI sendiri) dilompati sesuai panjang segmen", () => {
    const exif = Buffer.alloc(4 + 3000, 0);
    exif.writeUInt16BE(0xffe1, 0);
    exif.writeUInt16BE(3002, 2);
    exif.write("Exif\0\0", 4);
    exif.writeUInt16BE(0xffd9, 2000); // EOI thumbnail di dalam segmen tidak boleh dianggap akhir gambar
    expect(reason(cat(JPEG.subarray(0, 2), exif, JPEG.subarray(2)))).toBe("image/jpeg");
  });
  it("PDF dengan spasi/baris kosong setelah %%EOF tetap lolos", () => {
    expect(reason(cat(PDF, "\r\n\n   \n"))).toBe("application/pdf");
  });
});

describe("checkQuickFile: regresi berkas sah yang sempat tertolak", () => {
  it("trailer biner JPEG/PNG yang kebetulan memuat \"<svg\"/\"<html\" tetap lolos (mis. motion photo/MPF)", () => {
    const trailer = cat(Buffer.from([0, 0, 0, 0x18]), "ftypmp42", Buffer.from([1, 2, 3]), "<sVg", Buffer.alloc(64, 9), "<html");
    expect(reason(cat(JPEG, trailer))).toBe("image/jpeg");
    expect(reason(cat(PNG, trailer))).toBe("image/png");
  });
  it("JPEG 10 MB dengan trailer penuh '<' diperiksa cepat (bukan detik-an CPU)", () => {
    const big = new Uint8Array(10 * 1024 * 1024).fill(0x3c);
    big.set(JPEG);
    const t = performance.now();
    expect(reason(big)).toBe("image/jpeg");
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("checkQuickFile: berkas tak sah ditolak", () => {
  it("kosong dan terlalu kecil", () => {
    expect(reason(new Uint8Array())).toBe("empty");
    expect(reason(JPEG.subarray(0, 4))).toBe("too_small");
    expect(reason(Buffer.from("%PDF-1.4 hasil"))).toBe("too_small");
  });
  it("format lain (SVG/HTML/teks) tidak didukung", () => {
    expect(reason(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'))).toBe("unsupported");
    expect(reason(Buffer.from("<!doctype html><html><body>halo dunia ini bukan gambar</body></html>"))).toBe("unsupported");
    // PNG dengan tanda tangan yang hanya 4 byte pertamanya benar
    expect(reason(cat(PNG.subarray(0, 4), "\0\0\0\0", PNG.subarray(8)))).toBe("unsupported");
  });
  it("polyglot: kepala JPEG diikuti HTML tanpa EOI", () => {
    const poly = cat(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), "JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "<html><script>alert(document.cookie)</script></html>".repeat(3));
    expect(reason(poly)).toBe("corrupt");
    expect(sniffQuickFile(poly)).toBeNull();
  });
  it("JPEG terpotong (tanpa EOI) atau panjang segmen melebihi berkas", () => {
    expect(reason(JPEG.subarray(0, JPEG.length - 2))).toBe("corrupt");
    expect(reason(JPEG.subarray(0, 300))).toBe("corrupt");
    const badLen = Buffer.from(JPEG);
    badLen.writeUInt16BE(0xfff0, 4); // panjang segmen APP0 jauh melebihi berkas
    expect(reason(badLen)).toBe("corrupt");
  });
  it("PNG tanpa IHDR di depan atau terpotong sebelum IEND", () => {
    const noIhdr = Buffer.from(PNG);
    noIhdr.write("IDAT", 12);
    expect(reason(noIhdr)).toBe("corrupt");
    expect(reason(PNG.subarray(0, PNG.length - 12))).toBe("corrupt");
    const zeroWidth = Buffer.from(PNG);
    zeroWidth.writeUInt32BE(0, 16);
    expect(reason(zeroWidth)).toBe("corrupt");
  });
  it("WebP dengan ukuran RIFF tidak sama dengan panjang berkas", () => {
    expect(reason(cat(WEBP, "<html>tambahan</html>"))).toBe("corrupt");
    expect(reason(WEBP.subarray(0, WEBP.length - 10))).toBe("corrupt");
    const zero = Buffer.from(WEBP);
    zero.writeUInt32LE(0, 4);
    expect(reason(zero)).toBe("corrupt");
  });
  it("PDF tanpa %%EOF di bagian akhir", () => {
    expect(reason(Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\n<html><script>alert(1)</script></html>"))).toBe("corrupt");
    expect(reason(cat(PDF, Buffer.alloc(4096, 0x20).fill(0x41)))).toBe("corrupt");
  });
});
