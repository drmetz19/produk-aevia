import { compressForUpload, fmtBytes } from "./compress";
import { readQrLink } from "./qr";

export type SendResult = { done: number; error?: string; summary: string; /** Tautan dari QR alat yang terbaca tetapi fotonya belum bisa ditarik. */ links: string[] };

/**
 * Kompres lalu kirim berkas satu per satu ke `url` (badan = isi berkas). Berhenti di galat pertama.
 * Bila `pullUrl` diisi: gambar yang ternyata QR dari alat skin analyzer tidak disimpan sebagai foto;
 * tautannya dibaca dan foto hasil ditarik dari halaman itu.
 */
export async function sendFiles(files: File[], url: string, onStep: (text: string) => void, pullUrl?: string): Promise<SendResult> {
  let before = 0;
  let after = 0;
  let done = 0;
  let pulled = 0;
  const links: string[] = [];
  const notes: string[] = [];
  for (const [i, f] of files.entries()) {
    try {
      const link = pullUrl ? await readQrLink(f) : null;
      if (link && pullUrl) {
        onStep(`QR terbaca. Menarik foto hasil ${i + 1}/${files.length}…`);
        const res = await fetch(pullUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }) });
        const b = (await res.json().catch(() => ({}))) as { added?: number; message?: string };
        if (!res.ok) return { done: done + pulled, error: b.message ?? "QR belum bisa diproses.", summary: "", links };
        if (b.added) pulled += b.added;
        else links.push(link);
        if (b.message) notes.push(b.message);
        continue;
      }
      onStep(`Mengompres & mengirim ${i + 1}/${files.length}…`);
      const { blob, type } = await compressForUpload(f);
      before += f.size;
      after += blob.size;
      const res = await fetch(url, { method: "POST", headers: { "content-type": type }, body: blob });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { message?: string };
        return { done: done + pulled, error: b.message ?? "Berkas belum terkirim. Silakan coba lagi.", summary: "", links };
      }
      done++;
    } catch {
      return { done: done + pulled, error: "Berkas belum terkirim. Periksa koneksi lalu coba lagi.", summary: "", links };
    }
  }
  const parts = [
    done ? `${done} foto terkirim (${fmtBytes(before)} → ${fmtBytes(after)})` : "",
    pulled ? `${pulled} foto ditarik dari QR alat` : "",
    ...notes,
  ].filter(Boolean);
  return { done: done + pulled, summary: parts.join(". "), links };
}
