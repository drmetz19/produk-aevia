"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ImagePlus, Loader2, QrCode, X } from "lucide-react";
import { createQuickIntake } from "@/app/(app)/pengaturan/actions";
import { inputCls, labelCls, primaryCls } from "@/lib/ui-classes";
import { sendFiles } from "./upload";
import { UploadQr } from "./UploadQr";

const MAX = 10;
type Mode = "foto" | "qr";
type Done = { id: string; ticket: string; name: string; note: string; mode: Mode };

/**
 * Form Cepat admin: cabang, nama, WhatsApp, keluhan + hasil analisa wajah.
 * Pilih "Unggah foto" (maks. 10, dikompres otomatis di browser) atau "QR" (otomatis dibuat setelah simpan → scan dari HP/tablet).
 */
export function QuickIntakeForm({ branches, defaultBranch }: { branches: { slug: string; name: string }[]; defaultBranch?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("foto");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState<{ text: string; problems?: string[] } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : ""));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);

  const add = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list); // salin dulu: FileList ikut kosong saat input di-reset
    setFiles((cur) => [...cur, ...picked].slice(0, MAX));
    if (picker.current) picker.current.value = "";
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setStep("Menyimpan pendaftaran…");
    const r = await createQuickIntake({ branch: String(fd.get("branch")), name: String(fd.get("name") ?? ""), phone: String(fd.get("phone") ?? ""), complaint: String(fd.get("complaint") ?? "") });
    if (!r.id) {
      setBusy(false);
      setStep("");
      setError({ text: r.error ?? "Pendaftaran belum tersimpan.", problems: r.problems });
      return;
    }
    let note = "";
    if (mode === "foto" && files.length) {
      const s = await sendFiles(files, `/berkas/unggah/${r.id}`, setStep, `/berkas/tarik/${r.id}`);
      note = s.error ? `${s.done} foto terkirim. ${s.error} Foto lain bisa ditambah di kartu pasien.` : `${s.summary || "Belum ada foto yang masuk"}.${s.links.length ? ` Tautan dari QR: ${s.links.join(", ")}` : ""}`;
    }
    setBusy(false);
    setStep("");
    setDone({ id: r.id, ticket: r.ticket ?? "", name: r.name ?? "", note, mode });
    setFiles([]);
    form.current?.reset();
    router.refresh();
  };

  const tab = (m: Mode, Icon: typeof QrCode, label: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-md text-[13px] font-semibold transition ${mode === m ? "bg-navy text-white shadow-soft" : "text-body hover:bg-white"}`}>
      <Icon size={15} aria-hidden="true" /> {label}
    </button>
  );

  return (
    <div className="mt-5 space-y-4">
      {done && (
        <div role="status" className="space-y-3 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-bg)] p-4">
          <div className="flex items-start gap-2">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
            <p className="flex-1 text-[14px] text-navy">
              <b>Tercatat: {done.name}</b> ({done.ticket}). {done.note}
              {done.mode === "foto" && !done.note && " Foto bisa ditambah di kartu pasien di bawah."}
            </p>
            <button type="button" onClick={() => setDone(null)} aria-label="Tutup" className="grid size-7 place-items-center rounded hover:bg-white/60"><X size={15} /></button>
          </div>
          {done.mode === "qr" && <UploadQr regId={done.id} tone="card" />}
        </div>
      )}
      <form ref={form} onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="qi-branch" className={labelCls}>Cabang</label>
          <select id="qi-branch" name="branch" required defaultValue={defaultBranch} className={`${inputCls} mt-1`}>
            {branches.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="qi-name" className={labelCls}>Nama</label>
            <input id="qi-name" name="name" required minLength={2} maxLength={120} autoComplete="off" placeholder="Nama pasien" className={`${inputCls} mt-1`} />
          </div>
          <div>
            <label htmlFor="qi-phone" className={labelCls}>No. WhatsApp</label>
            <input id="qi-phone" name="phone" required inputMode="tel" autoComplete="off" placeholder="0812…" className={`${inputCls} mt-1`} />
          </div>
        </div>
        <div>
          <label htmlFor="qi-complaint" className={labelCls}>Keluhan</label>
          <textarea id="qi-complaint" name="complaint" rows={2} maxLength={1000} placeholder="Mis. flek di pipi, kulit kusam" className={`${inputCls} mt-1`} />
        </div>

        <fieldset className="space-y-3">
          <legend className={labelCls}>Foto wajah / hasil analisa</legend>
          <div role="tablist" aria-label="Cara kirim foto" className="flex gap-1 rounded-lg bg-sand p-1">
            {tab("foto", ImagePlus, "Foto / QR dari alat")}
            {tab("qr", QrCode, "Unggah dari HP")}
          </div>
          {mode === "foto" ? (
            <div className="space-y-2">
              <input ref={picker} id="qi-files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only" onChange={(e) => add(e.target.files)} disabled={files.length >= MAX} />
              <div className="grid grid-cols-5 gap-2">
                {files.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="relative aspect-square overflow-hidden rounded-md bg-sand ring-1 ring-line">
                    {previews[i] ? <img src={previews[i]} alt={`Foto ${i + 1}`} className="size-full object-cover" /> : <span className="grid size-full place-items-center text-[11px] text-slate">PDF</span>}
                    <button type="button" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} aria-label={`Hapus foto ${i + 1}`} className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-white/90 text-navy shadow"><X size={12} /></button>
                  </div>
                ))}
                {files.length < MAX && (
                  <label htmlFor="qi-files" className="grid aspect-square cursor-pointer place-items-center rounded-md border-2 border-dashed border-line-strong text-slate hover:border-copper hover:text-copper-ink">
                    <span className="flex flex-col items-center gap-1 text-[11px] font-semibold"><ImagePlus size={18} aria-hidden="true" />Tambah</span>
                  </label>
                )}
              </div>
              <p className="text-[12px] text-slate">{files.length}/{MAX} · foto dikompres otomatis · <b>gambar QR dari alat skin analyzer</b> dibaca tautannya dan foto hasilnya ditarik otomatis</p>
            </div>
          ) : (
            <p className="rounded-md bg-ivory p-3 text-[13px] leading-5 text-body ring-1 ring-line">
              Setelah disimpan, <b>QR dibuat otomatis</b>. Scan QR dengan HP atau tablet skin analyzer → pilih foto → foto langsung masuk ke pendaftaran pasien ini (maks. 10, berlaku 2 jam, tanpa login).
            </p>
          )}
        </fieldset>

        {error && (
          <div role="alert" className="text-[14px] text-critical">
            {error.text}
            {error.problems?.length ? <ul className="mt-1 list-disc pl-5">{error.problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          </div>
        )}
        <button type="submit" disabled={busy} className={`${primaryCls} w-full`}>
          {busy ? (<span className="inline-flex items-center gap-2"><Loader2 size={15} className="animate-spin" aria-hidden="true" />{step || "Menyimpan…"}</span>) : mode === "qr" ? "Simpan & buat QR" : files.length ? `Simpan pendaftaran + ${files.length} foto` : "Simpan pendaftaran"}
        </button>
      </form>
    </div>
  );
}
