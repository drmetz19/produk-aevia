"use client";

import { useState } from "react";
import { FileText, MessageSquareText, Paperclip, Plus, QrCode, Trash2, X } from "lucide-react";
import { MAX_QUICK_FILES, type StaffQuickRegistration } from "@aevia/core";
import { ActionForm, Submit } from "@/components/Ui";
import { removeQuickFile, saveAnalysis } from "@/app/(app)/pengaturan/actions";
import { AnalysisUploader } from "./AnalysisUploader";
import { AnalysisViewer } from "./AnalysisViewer";
import { UploadQr } from "./UploadQr";

/** Kotak "Hasil analisa kulit" di kartu pendaftar: seri foto, penampil zoom/anotasi, catatan & rekomendasi. */
export function AnalysisSection({ r, templates }: { r: StaffQuickRegistration; templates: string[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [qr, setQr] = useState(false);
  const [recs, setRecs] = useState<string[]>(r.recommendations);
  const [custom, setCustom] = useState("");
  const options = Array.from(new Set([...templates, ...r.recommendations]));
  const toggle = (t: string) => setRecs((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  const addCustom = () => {
    const t = custom.trim();
    if (t.length >= 2 && !recs.includes(t)) setRecs((l) => [...l, t]);
    setCustom("");
  };
  const annotated = r.files.reduce((a, f) => a + f.annotations.length, 0);

  return (
    <div className="mt-4 rounded-md border border-dashed border-line-strong bg-ivory/70 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-copper-ink">
          <Paperclip size={14} aria-hidden="true" /> Hasil analisa kulit
          <span className="font-mono normal-case tracking-normal text-slate">{r.files.length}/{MAX_QUICK_FILES}{annotated ? ` · ${annotated} tanda` : ""}</span>
        </p>
      </div>

      {r.files.length > 0 && (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
          {r.files.map((f, i) => (
            <li key={f.id} className="group relative">
              <button type="button" onClick={() => setOpen(i)} className="block w-full overflow-hidden rounded-md border border-line bg-white text-left hover:ring-2 hover:ring-copper" aria-label={`Buka foto ${i + 1}${f.caption ? `: ${f.caption}` : ""}`}>
                {f.content_type === "application/pdf" ? (
                  <span className="grid aspect-square place-items-center text-navy"><span className="flex flex-col items-center gap-1 text-[12px] font-semibold"><FileText size={26} strokeWidth={1.5} className="text-copper" aria-hidden="true" /> PDF</span></span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/berkas/${f.id}`} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                )}
                <span className="block truncate px-1.5 py-1 text-[11px] text-body">{f.caption || `Foto ${i + 1}`}</span>
                {f.annotations.length > 0 && <span className="absolute left-1 top-1 rounded-pill bg-navy/85 px-1.5 text-[10px] font-semibold text-white">{f.annotations.length} tanda</span>}
              </button>
              <ActionForm action={removeQuickFile} className="absolute -right-1.5 -top-1.5">
                <>
                  <input type="hidden" name="file_id" value={f.id} />
                  <Submit confirm="Hapus foto/berkas ini dari seri?" className="grid size-7 place-items-center rounded-full border border-line bg-white text-critical opacity-90 shadow-soft group-hover:opacity-100">
                    <Trash2 size={13} aria-label="Hapus berkas" />
                  </Submit>
                </>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <AnalysisUploader regId={r.id} remaining={MAX_QUICK_FILES - r.files.length} />
        {r.files.length < MAX_QUICK_FILES && (
          <button type="button" onClick={() => setQr((v) => !v)} aria-expanded={qr} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-line bg-white px-4 text-[13px] font-semibold text-navy hover:bg-sand">
            <QrCode size={15} aria-hidden="true" /> {qr ? "Tutup QR" : "QR unggah dari HP"}
          </button>
        )}
      </div>
      {qr && <div className="mt-3"><UploadQr regId={r.id} tone="card" /></div>}

      {/* catatan & rekomendasi */}
      <ActionForm action={saveAnalysis} className="mt-4 space-y-3 border-t border-line pt-4">
        <>
          <input type="hidden" name="id" value={r.id} />
          {recs.map((x) => <input key={x} type="hidden" name="rec" value={x} />)}
          <div>
            <label htmlFor={`an-${r.id}`} className="flex items-center gap-2 text-[13px] font-semibold text-navy"><MessageSquareText size={14} className="text-copper" aria-hidden="true" /> Catatan dokter</label>
            <textarea id={`an-${r.id}`} name="analysis_note" defaultValue={r.analysis_note ?? ""} rows={2} maxLength={3000} placeholder="Temuan utama dari hasil analisa (bukan diagnosis)" className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-[14px] text-navy" />
          </div>
          <fieldset>
            <legend className="text-[13px] font-semibold text-navy">Rekomendasi</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {options.map((t) => {
                const on = recs.includes(t);
                return (
                  <button key={t} type="button" aria-pressed={on} onClick={() => toggle(t)} className={`rounded-pill px-3 py-1.5 text-left text-[12px] font-medium transition-colors ${on ? "bg-navy text-white" : "bg-white text-body ring-1 ring-line hover:ring-line-strong"}`}>
                    {on ? "✓ " : ""}{t}
                  </button>
                );
              })}
              {recs.filter((x) => !options.includes(x)).map((t) => (
                <button key={t} type="button" onClick={() => toggle(t)} className="inline-flex items-center gap-1 rounded-pill bg-navy px-3 py-1.5 text-[12px] font-medium text-white">
                  ✓ {t} <X size={12} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <label htmlFor={`rc-${r.id}`} className="sr-only">Rekomendasi lain</label>
              <input id={`rc-${r.id}`} value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} placeholder="Ketik rekomendasi lain…" className="min-w-0 flex-1 rounded-md border border-line bg-white px-3 py-2 text-[13px] text-navy" />
              <button type="button" onClick={addCustom} className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-ivory"><Plus size={14} aria-hidden="true" /> Tambah</button>
            </div>
          </fieldset>
          <Submit className="rounded-md bg-navy px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-60">Simpan catatan &amp; rekomendasi</Submit>
        </>
      </ActionForm>

      {open !== null && r.files.length > 0 && <AnalysisViewer files={r.files} name={r.name} start={Math.min(open, r.files.length - 1)} onClose={() => setOpen(null)} />}
    </div>
  );
}
