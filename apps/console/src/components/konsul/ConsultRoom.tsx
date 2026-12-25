"use client";

import { GuestAssessment } from "@/components/analisa/GuestAssessment";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { CalendarDays, Camera, Check, Columns2, ExternalLink, FileText, Image as ImageIcon, Link2, Loader2, Maximize2, MessageCircle, NotebookPen, Plus, QrCode, RotateCcw, ScrollText, Sparkles, SplitSquareHorizontal, Trash2, UnfoldHorizontal, X } from "lucide-react";
import { MAX_QUICK_FILES, MAX_QUICK_LINKS, QUICK_SERVICE_LABELS, SEVERITY_LABEL, type Annotation, type QuickFile, type StaffQuickRegistration } from "@aevia/core";
import { ActionForm, Submit } from "@/components/Ui";
import { addQuickLink, saveAnalysis, saveQuickLinks, setConsultDone, shareResults } from "@/app/(app)/pengaturan/actions";
import { AccountLink } from "@/components/konsul/AccountLink";
import { AnalysisViewer } from "@/components/analisa/AnalysisViewer";
import { AnalysisUploader } from "@/components/analisa/AnalysisUploader";
import { readQrLink } from "@/components/analisa/qr";

const SEV_COLOR: Record<Annotation["severity"], string> = { low: "#047857", medium: "#B45309", high: "#BE123C" };
const TZ = "Asia/Jakarta";
const day = (iso: string, year = false) => new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: TZ });
const card = "rounded-[18px] border border-sand bg-white";
const eyebrow = "text-[11px] font-bold uppercase tracking-[0.1em] text-copper-ink";
type Mode = "single" | "slider" | "side";

function Photo({ f, alt, className }: { f: QuickFile | undefined; alt: string; className: string }) {
  if (!f) return <span className={`grid place-items-center text-[13px] text-slate ${className}`}>Tidak ada foto pembanding</span>;
  if (f.content_type === "application/pdf") return <span className={`grid place-items-center text-navy ${className}`}><span className="flex flex-col items-center gap-2 text-[13px] font-semibold"><FileText size={36} strokeWidth={1.25} className="text-copper" aria-hidden="true" />Laporan PDF</span></span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/berkas/${f.id}`} alt={alt} draggable={false} className={className} />;
}

/**
 * Layar kerja dokter untuk satu pasien (pola desain "Doctor Consultation"):
 * kiri = ringkasan, tautan laporan, anamnesis, detail foto terpilih; kanan = pembanding before/after + seri foto + catatan.
 * `visits` = kunjungan lain pasien yang sama (urut tanggal) untuk pembanding antar tanggal.
 */
export function ConsultRoom({ r, visits, templates, time, doctor }: { r: StaffQuickRegistration; visits: StaffQuickRegistration[]; templates: string[]; time: string; doctor: string }) {
  const router = useRouter();
  const files = r.files;
  const pendingFiles = r.files.filter((x) => !x.shared_at).length;
  const others = visits.filter((v) => v.id !== r.id && v.files.length > 0);
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<Mode>(others.length ? "slider" : "single");
  const [against, setAgainst] = useState(others.length ? others[0]!.id : ""); // kunjungan pembanding
  const [cmp, setCmp] = useState(0); // foto pembanding bila hanya satu kunjungan
  const [pos, setPos] = useState(50);
  const [viewer, setViewer] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  useEffect(() => {
    if (!qrOpen) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setQrOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [qrOpen]);
  const [qr, setQr] = useState("");
  const [recs, setRecs] = useState<string[]>(r.recommendations);
  const [custom, setCustom] = useState("");
  const [link, setLink] = useState({ label: "", url: "" });
  const [linkErr, setLinkErr] = useState("");
  const [busy, startLink] = useTransition();

  const i = Math.min(idx, Math.max(0, files.length - 1));
  const f = files[i];
  const other = others.find((v) => v.id === against);
  const before = other ? (other.files[i] ?? other.files[0]) : files[Math.min(cmp, Math.max(0, files.length - 1))];
  const beforeLabel = other ? `${day(other.created_at, true)}` : `Foto ${Math.min(cmp, Math.max(0, files.length - 1)) + 1}`;
  const afterLabel = other ? day(r.created_at, true) : `Foto ${i + 1}`;
  const marks = files.reduce((a, x) => a + x.annotations.length, 0);
  const done = r.status === "done";
  const firstLink = r.links[0]?.url ?? "";
  const options = Array.from(new Set([...templates, ...r.recommendations]));
  const toggle = (t: string) => setRecs((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  const addCustom = () => {
    const t = custom.trim();
    if (t.length >= 2 && !recs.includes(t)) setRecs((l) => [...l, t]);
    setCustom("");
  };
  const initials = r.name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
  const wa = `https://wa.me/${r.phone}?text=${encodeURIComponent(`Halo ${r.name}, kami dari ${r.branch_name} terkait hasil konsultasi ${r.ticket}.`)}`;

  useEffect(() => {
    if (!firstLink) return setQr("");
    let live = true;
    QRCode.toDataURL(firstLink, { margin: 1, width: 480, color: { dark: "#0B1F3A", light: "#FFFFFF" } }).then((d) => live && setQr(d)).catch(() => live && setQr(""));
    return () => {
      live = false;
    };
  }, [firstLink]);

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    setLinkErr("");
    startLink(async () => {
      const res = await addQuickLink({ id: r.id, label: link.label, url: link.url });
      if (res.error) return setLinkErr(res.problems?.[0] ?? res.error);
      setLink({ label: "", url: "" });
      router.refresh();
    });
  };
  /** Gambar QR dari alat → baca tautannya → simpan sebagai tautan pasien. */
  const linkFromQr = (file: File | undefined) => {
    if (!file) return;
    setLinkErr("");
    startLink(async () => {
      const url = await readQrLink(file).catch(() => null);
      if (!url) return setLinkErr("QR tidak terbaca di gambar itu. Pastikan kotak QR terlihat utuh dan tidak buram, lalu coba lagi.");
      let label = "";
      try {
        const u = new URL(url);
        const cgid = u.searchParams.get("cgid");
        label = /imoreme\.com$/i.test(u.hostname) ? `MoreMe AI+${cgid ? ` · CGID ${cgid}` : ""}` : "";
      } catch {}
      const res = await addQuickLink({ id: r.id, label, url });
      if (res.error) return setLinkErr(res.problems?.[0] ?? res.error);
      router.refresh();
    });
  };
  const removeLink = (url: string) => {
    if (!window.confirm("Hapus tautan ini dari data pasien?")) return;
    startLink(async () => {
      const res = await saveQuickLinks({ id: r.id, links: r.links.filter((l) => l.url !== url) });
      if (res.error) setLinkErr(res.error);
      else router.refresh();
    });
  };

  const modeBtn = (m: Mode, Icon: typeof Columns2, label: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-colors ${mode === m ? "bg-navy text-white" : "text-slate hover:text-navy"}`}>
      <Icon size={14} aria-hidden="true" /> {label}
    </button>
  );
  const pillCls = (on: boolean) => `rounded-[10px] px-3 py-1.5 text-center text-[12px] font-semibold transition-colors ${on ? "bg-navy text-white" : "border border-sand bg-white text-slate hover:text-navy"}`;

  return (
    <div className="min-w-0 space-y-5">
      {/* kepala pasien */}
      <header className={`${card} flex flex-wrap items-center justify-between gap-3 px-5 py-3`}>
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-navy text-[13px] font-bold text-white">{initials}</span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-bold text-navy">
              <span className="truncate">{r.name}</span>
              <span className="rounded-pill border border-sand bg-ivory px-2 py-0.5 font-mono text-[11px] font-semibold text-slate">{r.ticket}</span>
              {done && <span className="inline-flex items-center gap-1 rounded-pill bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-success)]"><Check size={11} aria-hidden="true" /> Selesai</span>}
            </h2>
            <p className="text-[12px] text-slate">{r.branch_name} · {QUICK_SERVICE_LABELS[r.service]} · {day(r.created_at, true)}, {time} WIB{r.links.length ? " · laporan alat terhubung" : ""}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={wa} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-[12px] border border-sand bg-ivory px-3 text-[12px] font-semibold text-navy hover:bg-sand/60"><MessageCircle size={14} className="text-copper-ink" aria-hidden="true" /> WhatsApp</a>
          <button type="button" onClick={() => setQrOpen(true)} disabled={!firstLink} className="inline-flex min-h-10 items-center gap-1.5 rounded-[12px] border border-sand bg-ivory px-3 text-[12px] font-semibold text-navy hover:bg-sand/60 disabled:opacity-50"><QrCode size={14} className="text-copper-ink" aria-hidden="true" /> Barcode laporan</button>
          <ActionForm action={setConsultDone} className="flex items-center gap-2" noticeFirst>
            <>
              <input type="hidden" name="id" value={r.id} />
              {done && <input type="hidden" name="reopen" value="1" />}
              <Submit className={`inline-flex min-h-10 items-center gap-1.5 rounded-[12px] px-4 text-[12px] font-semibold disabled:opacity-60 ${done ? "border border-sand bg-white text-navy hover:bg-ivory" : "bg-navy text-white hover:bg-deep"}`}>
                {done ? <><RotateCcw size={14} aria-hidden="true" /> Buka lagi</> : <><Check size={14} aria-hidden="true" /> Tandai selesai</>}
              </Submit>
            </>
          </ActionForm>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* KIRI */}
        <aside className="min-w-0 space-y-5 lg:col-span-4">
          <section className="space-y-2.5 rounded-[18px] bg-deep p-5 text-white">
            <p className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-copper-light"><Sparkles size={14} aria-hidden="true" /> Ringkasan kunjungan</span>
              <span className="text-[11px] text-white/60">{visits.length > 1 ? `Kunjungan ke-${visits.findIndex((v) => v.id === r.id) + 1}` : "Kunjungan pertama"}</span>
            </p>
            <p className="text-[13px] leading-6 text-white/85">
              {files.length ? <><strong className="text-white">{files.length} foto hasil analisa</strong>{marks ? `, ${marks} tanda dari dokter` : ""}.</> : "Foto hasil analisa belum dikirim."}{" "}
              {others.length > 0 && <>Ada <strong className="text-white">{others.length} kunjungan sebelumnya</strong> ({others.map((v) => day(v.created_at)).join(", ")}) untuk dibandingkan. </>}
              {r.links.length ? `${r.links.length} tautan laporan tersimpan.` : "Belum ada tautan laporan alat."}
            </p>
          </section>

          {/* tautan laporan */}
          <section className={`${card} space-y-3 p-4`}>
            {/* Judul di baris sendiri (lebar penuh kartu) supaya tidak terjepit QR + tombol saat kolom kiri sempit (±1100–1300 px). */}
            <p className={eyebrow}>Tautan laporan &amp; analisa</p>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setQrOpen(true)} disabled={!qr} aria-label="Perbesar barcode laporan" className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-[12px] border border-sand bg-ivory p-1.5 text-slate disabled:cursor-default">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {qr ? <img src={qr} alt="" className="size-full" /> : <QrCode size={26} strokeWidth={1.5} aria-hidden="true" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] leading-5 text-slate">{r.links.length ? `${r.links.length}/${MAX_QUICK_LINKS} tautan · klik untuk membuka` : "Tambahkan tautan laporan alat, atau unggah gambar QR-nya di kolom foto."}</p>
                {qr && <button type="button" onClick={() => setQrOpen(true)} className="mt-1.5 rounded-[10px] border border-sand bg-ivory px-2.5 py-1 text-[11px] font-bold text-navy hover:bg-sand">Cek QR</button>}
              </div>
            </div>
            {r.links.length > 0 && (
              <ul className="space-y-1.5">
                {r.links.map((l, n) => (
                  <li key={l.url} className="flex items-center gap-2 rounded-[10px] bg-ivory px-3 py-2">
                    <Link2 size={14} className="shrink-0 text-copper" aria-hidden="true" />
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-[13px] font-semibold text-navy underline decoration-copper/50 underline-offset-2 hover:text-copper-ink" title={l.url}>
                      {l.label}{n === 0 && r.links.length > 1 ? " (utama)" : ""} <ExternalLink size={11} className="inline" aria-hidden="true" />
                    </a>
                    <button type="button" onClick={() => removeLink(l.url)} disabled={busy} aria-label={`Hapus tautan ${l.label}`} className="grid size-7 shrink-0 place-items-center rounded-full text-slate hover:bg-white hover:text-critical"><Trash2 size={13} aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
            {r.links.length < MAX_QUICK_LINKS && (
              <form onSubmit={submitLink} className="space-y-2 border-t border-sand pt-3">
                <input id="lk-qr" type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { linkFromQr(e.target.files?.[0]); e.target.value = ""; }} />
                <label htmlFor="lk-qr" className={`inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-navy text-[12px] font-bold text-white hover:bg-deep ${busy ? "pointer-events-none opacity-60" : ""}`}>
                  {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <QrCode size={14} aria-hidden="true" />} Unggah gambar QR → jadi tautan
                </label>
                <p className="text-center text-[11px] text-slate">atau ketik tautannya sendiri</p>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-cols-1">
                  <label className="sr-only" htmlFor="lk-label">Nama tautan</label>
                  <input id="lk-label" value={link.label} maxLength={60} onChange={(e) => setLink((v) => ({ ...v, label: e.target.value }))} placeholder="Nama (opsional)" className="min-w-0 rounded-[10px] border border-sand bg-white px-3 py-2 text-[12px] text-navy" />
                  <label className="sr-only" htmlFor="lk-url">Alamat tautan</label>
                  <input id="lk-url" value={link.url} required type="url" maxLength={2000} onChange={(e) => setLink((v) => ({ ...v, url: e.target.value }))} placeholder="https://…" className="min-w-0 rounded-[10px] border border-sand bg-white px-3 py-2 text-[12px] text-navy" />
                </div>
                <button type="submit" disabled={busy || !link.url.trim()} className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border border-sand bg-ivory text-[12px] font-bold text-navy hover:bg-sand disabled:opacity-50">
                  {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />} Tambah tautan
                </button>
                {linkErr && <p role="alert" className="text-[12px] text-critical">{linkErr}</p>}
              </form>
            )}
          </section>

          {/* anamnesis */}
          <section className={`${card} space-y-3 p-5`}>
            <div className="flex items-center justify-between border-b border-sand pb-3">
              <h3 className="flex items-center gap-2 text-[14px] font-bold text-navy"><ScrollText size={17} className="text-copper" aria-hidden="true" /> Anamnesis pasien</h3>
              <span className="text-[11px] font-medium text-slate">{day(r.created_at, true)}</span>
            </div>
            <div>
              <p className={eyebrow}>Keluhan utama</p>
              <p className={`mt-1 text-[13px] leading-6 ${r.complaint ? "text-navy" : "text-slate"}`}>{r.complaint ? `“${r.complaint}”` : "Pasien tidak menuliskan keluhan."}</p>
            </div>
            {r.assessment && <GuestAssessment id={r.id} a={r.assessment} />}
            {r.staff_note && (
              <div className="rounded-[12px] border border-sand bg-ivory p-3">
                <p className="text-[11px] font-bold text-navy">Catatan admin</p>
                <p className="mt-0.5 whitespace-pre-line text-[12px] leading-5 text-body">{r.staff_note}</p>
              </div>
            )}
          </section>

          {/* detail foto terpilih */}
          {f && (
            <section className={`${card} space-y-3 p-5`}>
              <div className="flex items-center justify-between gap-2 border-b border-sand pb-2.5">
                <span className={`${eyebrow} truncate`}>Foto {String(i + 1).padStart(2, "0")}{f.caption ? ` • ${f.caption}` : ""}</span>
                <span className={`shrink-0 rounded-pill px-2 py-0.5 text-[10px] font-bold ${f.annotations.length ? "bg-sand text-navy" : "bg-ivory text-slate"}`}>{f.annotations.length} tanda</span>
              </div>
              {f.annotations.length ? (
                <ul className="space-y-1.5">
                  {f.annotations.map((a, k) => (
                    <li key={k} className="flex items-center gap-2.5 text-[13px] text-navy">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: SEV_COLOR[a.severity] }} />
                      <span className="min-w-0 flex-1 truncate">{a.label || (a.type === "area" ? "Area" : "Titik")}</span>
                      <span className="shrink-0 text-[11px] text-slate">{SEVERITY_LABEL[a.severity]}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] leading-5 text-slate">Belum ada tanda pada foto ini. Perbesar foto untuk menandai titik atau area dan memberi keterangan.</p>
              )}
              <button type="button" onClick={() => setViewer(true)} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-copper text-[13px] font-semibold text-deep hover:brightness-105"><Maximize2 size={14} aria-hidden="true" /> Perbesar &amp; tandai</button>
            </section>
          )}
        </aside>

        {/* KANAN */}
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <section className={`${card} space-y-5 p-5 md:p-6`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sand pb-4">
              <div className="min-w-0">
                <h3 className="font-serif text-[24px] leading-8 text-navy">Komparasi before / after &amp; seri foto</h3>
                <p className="mt-0.5 text-[12px] text-slate">Bandingkan foto antar tanggal kunjungan, lalu tinjau tiap foto hasil analisa.</p>
              </div>
              {files.length > 0 && (
                <div className="flex shrink-0 items-center gap-1 rounded-[12px] border border-sand bg-ivory p-1">
                  {modeBtn("single", ImageIcon, "Satu foto")}
                  {modeBtn("slider", SplitSquareHorizontal, "Slider geser")}
                  {modeBtn("side", Columns2, "Berdampingan")}
                </div>
              )}
            </div>

            {files.length > 0 && mode !== "single" && (
              <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-sand bg-ivory p-3">
                <span className="flex shrink-0 items-center gap-2 text-[12px] font-bold text-navy"><CalendarDays size={15} className="text-copper" aria-hidden="true" /> {others.length ? "Timeline foto:" : "Bandingkan dengan:"}</span>
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  {others.length
                    ? others.map((v) => <button key={v.id} type="button" aria-pressed={against === v.id} onClick={() => setAgainst(v.id)} className={pillCls(against === v.id)}>{day(v.created_at)} vs {day(r.created_at)}</button>)
                    : files.map((x, n) => <button key={x.id} type="button" aria-pressed={cmp === n} onClick={() => setCmp(n)} className={pillCls(cmp === n)}>Foto {n + 1}</button>)}
                </div>
              </div>
            )}

            {!f ? (
              <div className="grid h-[320px] place-items-center rounded-[18px] border border-dashed border-line-strong bg-ivory px-6 text-center">
                <div>
                  <span className="mx-auto grid size-14 place-items-center rounded-full bg-sand text-copper-ink"><Camera size={24} strokeWidth={1.5} aria-hidden="true" /></span>
                  <p className="mt-4 font-serif text-[22px] text-navy">Foto belum dikirim</p>
                  <p className="mx-auto mt-1 max-w-sm text-[13px] text-body">Unggah foto atau gambar QR dari alat skin analyzer lewat tombol di bawah. Foto langsung tampil di sini.</p>
                </div>
              </div>
            ) : mode === "single" ? (
              <div className="flex h-[440px] items-center justify-center overflow-hidden rounded-[18px] border border-sand bg-ivory p-3">
                <button type="button" onClick={() => setViewer(true)} aria-label="Perbesar foto" className="relative inline-flex max-h-full max-w-full cursor-zoom-in overflow-hidden rounded-[12px]">
                  <Photo f={f} alt={f.caption ?? `Foto ${i + 1} milik ${r.name}`} className="block max-h-[414px] max-w-full object-contain" />
                  {f.content_type !== "application/pdf" && (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
                      {f.annotations.map((a, k) =>
                        a.type === "area" ? (
                          <span key={k} className="absolute rounded-[4px] border-2" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${(a.w ?? 0) * 100}%`, height: `${(a.h ?? 0) * 100}%`, borderColor: SEV_COLOR[a.severity], background: `${SEV_COLOR[a.severity]}22` }} />
                        ) : (
                          <span key={k} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, background: SEV_COLOR[a.severity] }} />
                        ),
                      )}
                    </span>
                  )}
                </button>
              </div>
            ) : mode === "slider" ? (
              <div className="relative h-[440px] w-full select-none overflow-hidden rounded-[18px] border border-sand bg-ivory">
                <Photo f={f} alt="Foto after" className="absolute inset-0 size-full object-contain" />
                <span className="absolute right-4 top-4 rounded-pill bg-deep/90 px-3 py-1.5 text-[11px] font-semibold text-white">AFTER • {afterLabel}</span>
                <div className="absolute inset-0 bg-ivory" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
                  <Photo f={before} alt="Foto before" className="absolute inset-0 size-full object-contain" />
                  <span className="absolute left-4 top-4 rounded-pill border border-sand bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-navy">BEFORE • {beforeLabel}</span>
                </div>
                <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 bg-copper" style={{ left: `${pos}%` }}>
                  <span className="absolute top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-copper-light bg-navy text-white shadow-lg"><UnfoldHorizontal size={16} /></span>
                </div>
                <input type="range" min={3} max={97} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Geser pembanding before dan after" className="absolute inset-0 z-10 size-full cursor-ew-resize opacity-0" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                {[{ ph: before, tag: `BEFORE • ${beforeLabel}`, dark: false }, { ph: f, tag: `AFTER • ${afterLabel}`, dark: true }].map((x) => (
                  <div key={x.tag} className="relative h-[400px] overflow-hidden rounded-[18px] border border-sand bg-ivory">
                    <Photo f={x.ph} alt={x.tag} className="absolute inset-0 size-full object-contain" />
                    <span className={`absolute left-3 top-3 rounded-pill px-3 py-1 text-[11px] font-bold ${x.dark ? "bg-deep text-white" : "border border-sand bg-white/95 text-navy"}`}>{x.tag}</span>
                  </div>
                ))}
              </div>
            )}

            {/* seri foto */}
            <div className="space-y-3 border-t border-sand pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-bold text-navy">{files.length} foto hasil analisa <span className="font-normal text-slate">(maks. {MAX_QUICK_FILES})</span></span>
                <span className="text-slate">Klik salah satu foto untuk melihat tanda &amp; keterangannya</span>
              </div>
              {files.length > 0 && (
                <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                  {files.map((x, n) => (
                    <li key={x.id}>
                      <button type="button" onClick={() => setIdx(n)} aria-current={n === i ? "true" : undefined} className={`relative block w-full space-y-1.5 rounded-[12px] bg-ivory p-2 text-left transition-colors ${n === i ? "border-2 border-copper" : "border border-sand hover:border-copper"}`}>
                        {x.content_type === "application/pdf" ? (
                          <span className="grid h-16 w-full place-items-center rounded-[8px] bg-white text-[11px] font-semibold text-navy">PDF</span>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`/berkas/${x.id}`} alt="" loading="lazy" className="h-16 w-full rounded-[8px] object-cover" />
                        )}
                        <span className="block truncate text-[11px] font-bold text-navy">{String(n + 1).padStart(2, "0")}. {x.caption || `Foto ${n + 1}`}</span>
                        {x.annotations.length > 0 && <span className="absolute right-3 top-3 rounded-pill bg-navy/85 px-1.5 text-[10px] font-semibold text-white">{x.annotations.length}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <AnalysisUploader regId={r.id} remaining={MAX_QUICK_FILES - files.length} />
            </div>
          </section>

          {/* catatan dokter */}
          <section className={`${card} p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-[14px] font-bold text-navy"><NotebookPen size={17} className="text-copper" aria-hidden="true" /> Catatan evaluasi dokter &amp; rekomendasi lanjutan</h3>
              <span className="text-[11px] text-slate">{doctor}</span>
            </div>
            <ActionForm action={saveAnalysis} className="mt-3 space-y-4">
              <>
                <input type="hidden" name="id" value={r.id} />
                {recs.map((x) => <input key={x} type="hidden" name="rec" value={x} />)}
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="konsul-note" className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate">Assessment (evaluasi foto)</label>
                    <textarea id="konsul-note" name="analysis_note" defaultValue={r.analysis_note ?? ""} rows={6} maxLength={3000} placeholder="Temuan utama dari hasil analisa…" className="mt-1 w-full rounded-[12px] border border-sand bg-ivory p-3 text-[13px] leading-6 text-navy placeholder:text-slate/70 focus:border-navy" />
                  </div>
                  <fieldset>
                    <legend className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate">Plan (rekomendasi){recs.length > 0 && <span className="ml-1.5 font-mono normal-case tracking-normal text-copper-ink">{recs.length} dipilih</span>}</legend>
                    <div className="mt-1 flex flex-wrap gap-1.5 rounded-[12px] border border-sand bg-ivory p-3">
                      {options.map((t) => {
                        const on = recs.includes(t);
                        return (
                          <button key={t} type="button" aria-pressed={on} onClick={() => toggle(t)} className={`inline-flex items-center gap-1 rounded-pill px-3 py-1.5 text-left text-[12px] font-medium transition-colors ${on ? "bg-navy text-white" : "bg-white text-body ring-1 ring-sand hover:ring-line-strong"}`}>
                            {on && <Check size={12} aria-hidden="true" className="text-copper-light" />}{t}
                          </button>
                        );
                      })}
                      {recs.filter((x) => !options.includes(x)).map((t) => (
                        <button key={t} type="button" onClick={() => toggle(t)} aria-label={`Hapus rekomendasi: ${t}`} className="inline-flex items-center gap-1 rounded-pill bg-navy px-3 py-1.5 text-left text-[12px] font-medium text-white">
                          <Check size={12} aria-hidden="true" className="text-copper-light" />{t} <X size={12} aria-hidden="true" />
                        </button>
                      ))}
                      <div className="mt-1 flex w-full gap-2">
                        <label htmlFor="konsul-rec" className="sr-only">Rekomendasi lain</label>
                        <input id="konsul-rec" value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} placeholder="Ketik rekomendasi lain…" className="min-w-0 flex-1 rounded-[10px] border border-sand bg-white px-3 py-2 text-[12px] text-navy" />
                        <button type="button" onClick={addCustom} aria-label="Tambah rekomendasi" className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-sand bg-white text-navy hover:bg-sand"><Plus size={15} aria-hidden="true" /></button>
                      </div>
                    </div>
                  </fieldset>
                </div>
                <Submit className="rounded-[12px] bg-navy px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-deep disabled:opacity-60">Simpan catatan &amp; rekomendasi</Submit>
              </>
            </ActionForm>
            <AccountLink r={r} />
            <div className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border p-4 ${r.shared_at ? "border-[var(--status-success)]/40 bg-[var(--status-success-bg)]" : "border-sand bg-ivory"}`}>
              <p className="min-w-0 flex-1 text-[13px] text-navy" role="status">
                {r.shared_at ? (
                  <><strong>Sudah dibagikan ke pasien</strong> pada {day(r.shared_at, true)}{r.shared_by_name ? ` oleh ${r.shared_by_name}` : ""}. Perubahan catatan yang Anda simpan langsung terlihat pasien; berkas baru tetap tertutup sampai Anda membagikannya.</>
                ) : (
                  <><strong>Belum dibagikan.</strong> Pasien belum melihat foto, catatan, maupun rekomendasi ini. Simpan catatan dulu, lalu bagikan bila sudah siap.</>
                )}
                {r.shared_at && pendingFiles > 0 && (
                  <span className="mt-1 block text-[var(--status-warning)]">
                    <strong>{pendingFiles} berkas baru belum dibagikan</strong> (mis. dari tautan QR) dan belum terlihat pasien.
                  </span>
                )}
                <span className="mt-1 block text-[12px] text-slate">
                  {r.patient_account ? (
                    <>Penerima: akun pasien <strong>{r.patient_account.name || "(tanpa nama)"}</strong> ({r.patient_account.email}).</>
                  ) : (
                    <><strong>Belum tertaut akun pasien.</strong> Pasien belum bisa melihat hasil ini sampai kunjungan ditautkan ke akunnya (kotak "Akun pasien" di atas).</>
                  )}
                </span>
              </p>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
              {r.shared_at && pendingFiles > 0 && (
                <ActionForm action={shareResults} className="shrink-0" noticeFirst>
                  <>
                    <input type="hidden" name="id" value={r.id} />
                    <Submit className="inline-flex min-h-10 items-center gap-1.5 rounded-[12px] bg-navy px-4 text-[12px] font-semibold text-white hover:bg-deep disabled:opacity-60">Bagikan berkas baru</Submit>
                  </>
                </ActionForm>
              )}
              <ActionForm action={shareResults} className="shrink-0" noticeFirst>
                <>
                  <input type="hidden" name="id" value={r.id} />
                  {r.shared_at && <input type="hidden" name="unshare" value="1" />}
                  <Submit className={`inline-flex min-h-10 items-center gap-1.5 rounded-[12px] px-4 text-[12px] font-semibold disabled:opacity-60 ${r.shared_at ? "border border-sand bg-white text-navy hover:bg-ivory" : "bg-navy text-white hover:bg-deep"}`}>
                    {r.shared_at ? "Tarik kembali" : "Bagikan ke pasien"}
                  </Submit>
                </>
              </ActionForm>
              </div>
            </div>
          </section>
        </div>
      </div>

      {viewer && files.length > 0 && <AnalysisViewer files={files} name={r.name} start={i} onClose={() => setViewer(false)} />}

      {qrOpen && firstLink && (
        <div role="dialog" aria-modal="true" aria-label="Barcode laporan" className="fixed inset-0 z-50 grid place-items-center bg-deep/75 p-6 backdrop-blur-sm" onClick={() => setQrOpen(false)}>
          <div className="w-full max-w-sm space-y-5 rounded-[18px] border border-sand bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={eyebrow}>Tautan laporan</p>
                <h3 className="font-serif text-[22px] text-navy">Pindai barcode laporan</h3>
              </div>
              <button type="button" onClick={() => setQrOpen(false)} aria-label="Tutup" className="grid size-9 place-items-center rounded-full bg-ivory text-navy hover:bg-sand"><X size={16} aria-hidden="true" /></button>
            </div>
            <div className="flex flex-col items-center gap-3 rounded-[18px] border border-sand bg-ivory p-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {qr && <img src={qr} alt={`QR menuju ${r.links[0]!.label}`} className="size-44 rounded-[8px]" />}
              {r.links.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="max-w-full truncate text-[12px] font-bold text-navy underline hover:text-copper-ink">Buka {l.label} ↗</a>
              ))}
            </div>
            <button type="button" onClick={() => setQrOpen(false)} className="w-full rounded-[12px] bg-navy py-2.5 text-[12px] font-semibold text-white hover:bg-deep">Tutup</button>
          </div>
        </div>
      )}
    </div>
  );
}
