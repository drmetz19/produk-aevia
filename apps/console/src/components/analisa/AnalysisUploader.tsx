"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2 } from "lucide-react";
import { compressForUpload, fmtBytes } from "./compress";

/** Pilih beberapa foto/PDF sekaligus → dikompres otomatis → dikirim satu per satu ke pendaftaran. */
export function AnalysisUploader({ regId, remaining }: { regId: string; remaining: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, remaining);
    const skipped = list.length - files.length;
    setBusy(true);
    setMsg(null);
    let before = 0;
    let after = 0;
    let done = 0;
    for (const [i, f] of files.entries()) {
      setMsg({ ok: true, text: `Mengompres & mengirim ${i + 1}/${files.length}…` });
      try {
        const { blob, type } = await compressForUpload(f);
        before += f.size;
        after += blob.size;
        const res = await fetch(`/berkas/unggah/${regId}`, { method: "POST", headers: { "content-type": type }, body: blob });
        if (!res.ok) {
          const b = (await res.json().catch(() => ({}))) as { message?: string };
          setMsg({ ok: false, text: b.message ?? "Berkas belum terkirim. Silakan coba lagi." });
          break;
        }
        done++;
      } catch {
        setMsg({ ok: false, text: "Berkas belum terkirim. Periksa koneksi lalu coba lagi." });
        break;
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (done) {
      setMsg({ ok: true, text: `${done} berkas terkirim (${fmtBytes(before)} → ${fmtBytes(after)}).${skipped > 0 ? ` ${skipped} berkas dilewati: batas 10 per pendaftaran.` : ""}` });
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <input ref={input} id={`up-${regId}`} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only" onChange={(e) => run(e.target.files)} disabled={busy || remaining <= 0} />
      <label
        htmlFor={`up-${regId}`}
        aria-disabled={busy || remaining <= 0}
        className={`inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-md bg-copper px-4 text-[13px] font-semibold text-deep hover:brightness-95 ${busy || remaining <= 0 ? "pointer-events-none opacity-60" : ""}`}
      >
        {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
        {remaining <= 0 ? "Seri penuh (10)" : "Tambah foto / PDF"}
      </label>
      <p role="status" className={`text-[12px] ${msg && !msg.ok ? "text-critical" : "text-slate"}`}>
        {msg?.text ?? `Bisa pilih beberapa sekaligus · sisa ${remaining} · foto dikompres otomatis`}
      </p>
    </div>
  );
}
