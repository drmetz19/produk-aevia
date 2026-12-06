import { compressForUpload, fmtBytes } from "./compress";

/** Kompres lalu kirim berkas satu per satu ke `url` (badan = isi berkas). Berhenti di galat pertama. */
export async function sendFiles(files: File[], url: string, onStep: (text: string) => void): Promise<{ done: number; error?: string; summary: string }> {
  let before = 0;
  let after = 0;
  let done = 0;
  for (const [i, f] of files.entries()) {
    onStep(`Mengompres & mengirim ${i + 1}/${files.length}…`);
    try {
      const { blob, type } = await compressForUpload(f);
      before += f.size;
      after += blob.size;
      const res = await fetch(url, { method: "POST", headers: { "content-type": type }, body: blob });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { message?: string };
        return { done, error: b.message ?? "Berkas belum terkirim. Silakan coba lagi.", summary: "" };
      }
      done++;
    } catch {
      return { done, error: "Berkas belum terkirim. Periksa koneksi lalu coba lagi.", summary: "" };
    }
  }
  return { done, summary: `${done} foto terkirim (${fmtBytes(before)} → ${fmtBytes(after)})` };
}
