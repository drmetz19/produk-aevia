"use client";

import { useState } from "react";
import Link from "next/link";
import { Camera, Check, ChevronLeft, ChevronRight, FileText, Maximize2, MessageCircle, Plus, RotateCcw, X } from "lucide-react";
import { QUICK_SERVICE_LABELS, SEVERITY_LABEL, type Annotation, type StaffQuickRegistration } from "@aevia/core";
import { ActionForm, Submit } from "@/components/Ui";
import { saveAnalysis, setConsultDone } from "@/app/(app)/pengaturan/actions";
import { AnalysisViewer } from "@/components/analisa/AnalysisViewer";

const SEV_COLOR: Record<Annotation["severity"], string> = { low: "#047857", medium: "#B45309", high: "#BE123C" };

/** Layar kerja dokter untuk satu pasien: panggung foto gelap + panel catatan & rekomendasi. */
export function ConsultRoom({ r, templates, time }: { r: StaffQuickRegistration; templates: string[]; time: string }) {
  const [idx, setIdx] = useState(0);
  const [viewer, setViewer] = useState(false);
  const [recs, setRecs] = useState<string[]>(r.recommendations);
  const [custom, setCustom] = useState("");
  const options = Array.from(new Set([...templates, ...r.recommendations]));
  const toggle = (t: string) => setRecs((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  const addCustom = () => {
    const t = custom.trim();
    if (t.length >= 2 && !recs.includes(t)) setRecs((l) => [...l, t]);
    setCustom("");
  };
  const files = r.files;
  const i = Math.min(idx, Math.max(0, files.length - 1));
  const f = files[i];
  const step = (d: number) => setIdx((i + d + files.length) % files.length);
  const findings = files.flatMap((x, n) => x.annotations.map((a) => ({ a, n })));
  const done = r.status === "done";
  const wa = `https://wa.me/${r.phone}?text=${encodeURIComponent(`Halo ${r.name}, kami dari ${r.branch_name} terkait hasil konsultasi ${r.ticket}.`)}`;

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* panggung foto */}
      <section aria-label="Foto hasil analisa" className="relative min-w-0 overflow-hidden rounded-[20px] bg-[linear-gradient(165deg,#0B1F3A_0%,#071426_70%)] text-white shadow-soft">
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <p className="min-w-0 truncate text-[12px] font-semibold uppercase tracking-[0.14em] text-copper-light">
            Hasil analisa kulit
            {f && <span className="ml-2 font-mono normal-case tracking-normal text-white/60">{i + 1}/{files.length}{f.caption ? ` · ${f.caption}` : ""}</span>}
          </p>
          {f && (
            <button type="button" onClick={() => setViewer(true)} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-pill bg-copper px-4 text-[13px] font-semibold text-deep hover:brightness-105">
              <Maximize2 size={15} aria-hidden="true" /> Perbesar &amp; tandai
            </button>
          )}
        </div>

        {f ? (
          <>
            <div className="relative flex h-[46vh] min-h-[320px] items-center justify-center px-5 py-4 lg:h-[max(340px,calc(100vh-462px))] lg:max-h-[760px]">
              {f.content_type === "application/pdf" ? (
                <button type="button" onClick={() => setViewer(true)} className="flex flex-col items-center gap-3 rounded-[14px] border border-white/15 px-10 py-12 text-white/85 hover:bg-white/5">
                  <FileText size={44} strokeWidth={1.25} className="text-copper-light" aria-hidden="true" />
                  <span className="text-[15px] font-semibold">Laporan PDF</span>
                  <span className="text-[13px] text-white/60">Ketuk untuk membuka</span>
                </button>
              ) : (
                <button type="button" onClick={() => setViewer(true)} aria-label="Perbesar foto" className="relative inline-flex max-h-full max-w-full cursor-zoom-in overflow-hidden rounded-[12px] ring-1 ring-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img key={f.id} src={`/berkas/${f.id}`} alt={f.caption ?? `Foto ${i + 1} milik ${r.name}`} className="block max-h-[calc(46vh-32px)] min-h-0 max-w-full object-contain lg:max-h-[min(max(308px,calc(100vh-494px)),728px)]" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-0">
                    {f.annotations.map((a, k) =>
                      a.type === "area" ? (
                        <span key={k} className="absolute rounded-[4px] border-2" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${(a.w ?? 0) * 100}%`, height: `${(a.h ?? 0) * 100}%`, borderColor: SEV_COLOR[a.severity], background: `${SEV_COLOR[a.severity]}22` }} />
                      ) : (
                        <span key={k} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, background: SEV_COLOR[a.severity] }} />
                      ),
                    )}
                  </span>
                </button>
              )}
              {files.length > 1 && (
                <>
                  <button type="button" onClick={() => step(-1)} aria-label="Foto sebelumnya" className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20"><ChevronLeft size={22} aria-hidden="true" /></button>
                  <button type="button" onClick={() => step(1)} aria-label="Foto berikutnya" className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20"><ChevronRight size={22} aria-hidden="true" /></button>
                </>
              )}
            </div>
            <ul aria-label="Seri foto" className="flex gap-2 overflow-x-auto border-t border-white/10 px-5 py-3 [scrollbar-width:thin]">
              {files.map((x, n) => (
                <li key={x.id} className="shrink-0">
                  <button type="button" onClick={() => setIdx(n)} aria-current={n === i ? "true" : undefined} aria-label={`Foto ${n + 1}${x.caption ? `: ${x.caption}` : ""}`} className={`relative block size-16 overflow-hidden rounded-[10px] transition ${n === i ? "ring-2 ring-copper" : "opacity-60 ring-1 ring-white/15 hover:opacity-100"}`}>
                    {x.content_type === "application/pdf" ? (
                      <span className="grid size-full place-items-center bg-white/5 text-[11px] font-semibold text-white/80">PDF</span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/berkas/${x.id}`} alt="" loading="lazy" className="size-full object-cover" />
                    )}
                    {x.annotations.length > 0 && <span className="absolute right-1 top-1 rounded-pill bg-copper px-1.5 text-[10px] font-bold leading-4 text-deep">{x.annotations.length}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="grid h-[46vh] min-h-[320px] place-items-center px-6 text-center lg:h-[max(430px,calc(100vh-318px))] lg:max-h-[900px]">
            <div>
              <span className="mx-auto grid size-16 place-items-center rounded-full bg-white/10 text-copper-light"><Camera size={28} strokeWidth={1.5} aria-hidden="true" /></span>
              <p className="mt-5 font-serif text-[24px]">Foto belum dikirim</p>
              <p className="mx-auto mt-2 max-w-sm text-[14px] text-white/65">Admin mengirim foto hasil skin analyzer dari halaman Pendaftaran. Foto langsung tampil di sini.</p>
              <Link href="/pendaftaran" className="mt-5 inline-flex min-h-10 items-center rounded-pill border border-white/25 px-5 text-[13px] font-semibold text-white hover:bg-white/10">Buka pendaftaran</Link>
            </div>
          </div>
        )}
      </section>

      {/* panel pasien */}
      <aside aria-label="Catatan konsultasi" className="flex min-w-0 flex-col rounded-[20px] border border-line bg-white shadow-soft lg:max-h-[max(484px,calc(100vh-318px))]">
        <div className="border-b border-line px-5 pb-4 pt-5">
          <p className="flex items-center gap-2 text-[12px] text-slate">
            <span className="font-mono font-semibold text-copper-ink">{r.ticket}</span>
            <span aria-hidden="true">·</span> {time} WIB
            {done && <span className="ml-auto inline-flex items-center gap-1 rounded-pill bg-[var(--status-success-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-success)]"><Check size={12} aria-hidden="true" /> Selesai</span>}
          </p>
          <h2 className="mt-1 font-serif text-[28px] leading-8 text-navy">{r.name}</h2>
          <p className="mt-1 text-[13px] text-slate">{r.branch_name} · {QUICK_SERVICE_LABELS[r.service]}</p>
          <a href={wa} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-navy underline decoration-copper decoration-2 underline-offset-4 hover:text-copper-ink">
            <MessageCircle size={14} aria-hidden="true" /> WhatsApp pasien
          </a>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">Keluhan</h3>
            <p className={`mt-1.5 rounded-[12px] bg-ivory px-3.5 py-3 text-[14px] leading-6 ${r.complaint ? "text-navy" : "text-slate"}`}>{r.complaint || "Pasien tidak menuliskan keluhan."}</p>
          </section>

          {findings.length > 0 && (
            <section>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">Tanda pada foto</h3>
              <ul className="mt-1.5 space-y-1">
                {findings.map(({ a, n }, k) => (
                  <li key={k}>
                    <button type="button" onClick={() => setIdx(n)} className="flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[13px] text-navy hover:bg-ivory">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: SEV_COLOR[a.severity] }} />
                      <span className="min-w-0 flex-1 truncate">{a.label || (a.type === "area" ? "Area" : "Titik")}</span>
                      <span className="shrink-0 text-[11px] text-slate">{SEVERITY_LABEL[a.severity]} · foto {n + 1}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ActionForm action={saveAnalysis} className="space-y-5">
            <>
              <input type="hidden" name="id" value={r.id} />
              {recs.map((x) => <input key={x} type="hidden" name="rec" value={x} />)}
              <div>
                <label htmlFor="konsul-note" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">Catatan dokter</label>
                <textarea id="konsul-note" name="analysis_note" defaultValue={r.analysis_note ?? ""} rows={4} maxLength={3000} placeholder="Temuan utama dari hasil analisa…" className="mt-1.5 w-full rounded-[12px] border border-line bg-white px-3.5 py-3 text-[14px] leading-6 text-navy placeholder:text-slate/70 focus:border-copper" />
              </div>
              <fieldset>
                <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">Rekomendasi{recs.length > 0 && <span className="ml-1.5 font-mono normal-case tracking-normal text-copper-ink">{recs.length} dipilih</span>}</legend>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {options.map((t) => {
                    const on = recs.includes(t);
                    return (
                      <button key={t} type="button" aria-pressed={on} onClick={() => toggle(t)} className={`inline-flex items-center gap-1 rounded-pill px-3 py-1.5 text-left text-[12px] font-medium transition-colors ${on ? "bg-navy text-white" : "bg-ivory text-body hover:bg-sand"}`}>
                        {on && <Check size={12} aria-hidden="true" className="text-copper-light" />}{t}
                      </button>
                    );
                  })}
                  {recs.filter((x) => !options.includes(x)).map((t) => (
                    <button key={t} type="button" onClick={() => toggle(t)} aria-label={`Hapus rekomendasi: ${t}`} className="inline-flex items-center gap-1 rounded-pill bg-navy px-3 py-1.5 text-left text-[12px] font-medium text-white">
                      <Check size={12} aria-hidden="true" className="text-copper-light" />{t} <X size={12} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <label htmlFor="konsul-rec" className="sr-only">Rekomendasi lain</label>
                  <input id="konsul-rec" value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} placeholder="Ketik rekomendasi lain…" className="min-w-0 flex-1 rounded-[10px] border border-line bg-white px-3 py-2 text-[13px] text-navy" />
                  <button type="button" onClick={addCustom} aria-label="Tambah rekomendasi" className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-line bg-white text-navy hover:bg-ivory"><Plus size={16} aria-hidden="true" /></button>
                </div>
              </fieldset>
              <Submit className="w-full rounded-[12px] bg-navy px-4 py-3 text-[14px] font-semibold text-white hover:brightness-110 disabled:opacity-60">Simpan catatan &amp; rekomendasi</Submit>
            </>
          </ActionForm>
        </div>

        <ActionForm action={setConsultDone} className="border-t border-line px-5 py-3">
          <>
            <input type="hidden" name="id" value={r.id} />
            {done && <input type="hidden" name="reopen" value="1" />}
            <Submit className={`inline-flex w-full items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-[13px] font-semibold disabled:opacity-60 ${done ? "border border-line bg-white text-navy hover:bg-ivory" : "bg-copper text-deep hover:brightness-105"}`}>
              {done ? <><RotateCcw size={14} aria-hidden="true" /> Buka lagi konsultasi</> : <><Check size={15} aria-hidden="true" /> Tandai konsultasi selesai</>}
            </Submit>
          </>
        </ActionForm>
      </aside>

      {viewer && files.length > 0 && <AnalysisViewer files={files} name={r.name} start={i} onClose={() => setViewer(false)} />}
    </div>
  );
}
