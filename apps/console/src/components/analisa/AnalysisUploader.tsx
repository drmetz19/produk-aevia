"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2 } from "lucide-react";
import { MAX_QUICK_FILES } from "@aevia/core";
import { sendFiles } from "./upload";

/** Pilih beberapa foto/PDF sekaligus → dikompres otomatis → dikirim satu per satu ke pendaftaran. */
export function AnalysisUploader({ regId, remaining }: { regId: string; remaining: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, remaining);
    const skipped = list.length - files.length;
    setBusy(true);
    setMsg(null);
    setLinks([]);
    const r = await sendFiles(files, `/berkas/unggah/${regId}`, (text) => setMsg({ ok: true, text }), `/berkas/tarik/${regId}`);
    setBusy(false);
    if (input.current) input.current.value = "";
    setLinks(r.links);
    if (r.error) setMsg({ ok: false, text: r.error });
    else setMsg({ ok: r.done > 0 || r.links.length === 0, text: `${r.summary || "Belum ada foto yang masuk"}.${skipped > 0 ? ` ${skipped} berkas dilewati: batas ${MAX_QUICK_FILES} per pendaftaran.` : ""}` });
    if (r.done) router.refresh();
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
        {remaining <= 0 ? `Seri penuh (${MAX_QUICK_FILES})` : "Tambah foto / QR alat"}
      </label>
      <p role="status" className={`text-[12px] ${msg && !msg.ok ? "text-critical" : "text-slate"}`}>
        {msg?.text ?? `Foto, PDF, atau gambar QR dari alat skin analyzer · sisa ${remaining}`}
        {links.map((l) => (
          <a key={l} href={l} target="_blank" rel="noreferrer" className="mt-1 block break-all font-semibold text-navy underline decoration-copper underline-offset-2">Buka tautan dari QR: {l}</a>
        ))}
      </p>
    </div>
  );
}
