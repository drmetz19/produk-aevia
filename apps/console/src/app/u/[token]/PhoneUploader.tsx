"use client";

import { useRef, useState } from "react";
import { Camera, CheckCircle2, ImagePlus, Loader2 } from "lucide-react";
import { sendFiles } from "@/components/analisa/upload";

const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

/** Pilih/ambil foto di HP → dikompres → dikirim satu per satu lewat tautan. */
export function PhoneUploader({ token, count, max, expiresAt }: { token: string; count: number; max: number; expiresAt: string }) {
  const [n, setN] = useState(count);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const left = max - n;

  const run = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, left);
    setBusy(true);
    setMsg(null);
    const r = await sendFiles(files, `/u/${token}/kirim`, (t) => setMsg({ ok: true, text: t }));
    setN((x) => x + r.done);
    setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: `${r.summary}. Sudah masuk ke pendaftaran.${list.length > files.length ? ` ${list.length - files.length} foto dilewati: batas ${max}.` : ""}` });
    setBusy(false);
    if (gallery.current) gallery.current.value = "";
    if (camera.current) camera.current.value = "";
  };

  const btn = "flex min-h-14 w-full items-center justify-center gap-2 rounded-xl text-[16px] font-semibold";
  const off = busy || left <= 0;
  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 shadow-soft ring-1 ring-line">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[17px] font-semibold text-navy">Foto wajah / hasil analisa</h2>
        <span className="font-mono text-[14px] text-copper-ink">{n}/{max}</span>
      </div>
      <input ref={gallery} id="pick" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only" onChange={(e) => run(e.target.files)} disabled={off} />
      <input ref={camera} id="cam" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => run(e.target.files)} disabled={off} />
      <label htmlFor="pick" aria-disabled={off} className={`${btn} cursor-pointer bg-navy text-white ${off ? "pointer-events-none opacity-50" : ""}`}>
        {busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />} Pilih dari galeri
      </label>
      <label htmlFor="cam" aria-disabled={off} className={`${btn} cursor-pointer bg-sand text-navy ring-1 ring-line ${off ? "pointer-events-none opacity-50" : ""}`}>
        <Camera size={18} aria-hidden="true" /> Ambil foto
      </label>
      {msg && (
        <p role="status" className={`flex items-start gap-2 text-[14px] ${msg.ok ? "text-navy" : "text-critical"}`}>
          {msg.ok && !busy && <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />}
          {msg.text}
        </p>
      )}
      <p className="text-[12px] leading-5 text-slate">
        {left <= 0 ? "Seri sudah penuh. Hapus foto di console bila ingin mengganti." : `Sisa ${left} foto · dikompres otomatis · berlaku sampai pukul ${time.format(new Date(expiresAt))} WIB.`}
      </p>
    </section>
  );
}
