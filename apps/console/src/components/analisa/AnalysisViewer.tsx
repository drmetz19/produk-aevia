"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Eye, EyeOff, FileText, Hand, MapPin, Maximize2, Minus, Plus, RotateCcw, Square, Trash2, X } from "lucide-react";
import { SEVERITY_INITIAL, SEVERITY_LABEL, type Annotation, type QuickFile } from "@aevia/core";

type Sev = Annotation["severity"];
type Tool = "pan" | "point" | "area";
const SEV_COLOR: Record<Sev, string> = { low: "#047857", medium: "#B45309", high: "#BE123C" };
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const MIN = 1;
const MAX = 8;

/** Penampil hasil analisa: seri foto, zoom/geser (roda mouse, tombol, cubit dua jari), tanda titik/area, keterangan. */
export function AnalysisViewer({ files, name, start, onClose }: { files: QuickFile[]; name: string; start: number; onClose: () => void }) {
  const router = useRouter();
  const [idx, setIdx] = useState(start);
  const f = files[idx]!;
  const [items, setItems] = useState<Annotation[]>(f.annotations);
  const [caption, setCaption] = useState(f.caption ?? "");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [show, setShow] = useState(true);
  const [tool, setTool] = useState<Tool>("pan");
  const [sev, setSev] = useState<Sev>("medium");
  const [pending, setPending] = useState<Annotation | null>(null);
  const [label, setLabel] = useState("");
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [draftRect, setDraftRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const stage = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: "pan" | "pinch" | "draw"; sx: number; sy: number; vx: number; vy: number; d0?: number; s0?: number; mid?: { x: number; y: number }; o?: { x: number; y: number }; moved: boolean } | null>(null);

  // ganti foto → muat data foto itu
  useEffect(() => {
    setItems(f.annotations);
    setCaption(f.caption ?? "");
    setDirty(false);
    setMsg(null);
    setPending(null);
    setView({ s: 1, x: 0, y: 0 });
  }, [f.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (pending) labelRef.current?.focus();
  }, [pending]);

  const go = useCallback(
    (d: number) => {
      if (dirty && !window.confirm("Perubahan pada foto ini belum disimpan. Pindah foto?")) return;
      setIdx((i) => (i + d + files.length) % files.length);
    },
    [dirty, files.length],
  );
  const close = useCallback(() => {
    if (dirty && !window.confirm("Perubahan belum disimpan. Tutup?")) return;
    onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "+" || e.key === "=") zoomBy(1.4);
      if (e.key === "-") zoomBy(1 / 1.4);
    };
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = "";
    };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  /** Zoom di sekitar titik layar (cx, cy) relatif ke stage. */
  const zoomAt = (factor: number, cx: number, cy: number) =>
    setView((v) => {
      const s = clamp(v.s * factor, MIN, MAX);
      if (s === 1) return { s: 1, x: 0, y: 0 };
      const k = s / v.s;
      return { s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  const zoomBy = (factor: number) => {
    const r = stage.current?.getBoundingClientRect();
    if (r) zoomAt(factor, r.width / 2, r.height / 2);
  };

  // roda mouse = zoom (pasang manual agar bisa preventDefault)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const w = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, [f.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Posisi pointer relatif ke foto (0–1). */
  const rel = (cx: number, cy: number) => {
    const r = content.current!.getBoundingClientRect();
    return { x: clamp((cx - r.left) / r.width), y: clamp((cy - r.top) / r.height) };
  };

  const down = (e: React.PointerEvent) => {
    if (f.content_type === "application/pdf") return;
    stage.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const r = stage.current!.getBoundingClientRect();
    if (pts.length === 2) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      setDraftRect(null);
      gesture.current = { kind: "pinch", sx: 0, sy: 0, vx: view.x, vy: view.y, d0: Math.hypot(a.x - b.x, a.y - b.y), s0: view.s, mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }, moved: true };
    } else if (tool === "area") {
      gesture.current = { kind: "draw", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, o: rel(e.clientX, e.clientY), moved: false };
    } else {
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch") {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      if (!a || !b) return;
      const s = clamp((g.s0! * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0!, MIN, MAX);
      const k = s / g.s0!;
      setView(s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: g.mid!.x - (g.mid!.x - g.vx) * k, y: g.mid!.y - (g.mid!.y - g.vy) * k });
      return;
    }
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
    if (g.kind === "pan" && g.moved && view.s > 1) setView((v) => ({ ...v, x: g.vx + dx, y: g.vy + dy }));
    if (g.kind === "draw" && g.moved) {
      const p = rel(e.clientX, e.clientY);
      const o = g.o!;
      setDraftRect({ x: Math.min(o.x, p.x), y: Math.min(o.y, p.y), w: Math.abs(p.x - o.x), h: Math.abs(p.y - o.y) });
    }
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (g.kind === "draw") {
      if (draftRect && draftRect.w > 0.01 && draftRect.h > 0.01) {
        setPending({ type: "area", ...draftRect, label: "", severity: sev });
        setLabel("");
      }
      setDraftRect(null);
    } else if (g.kind === "pan" && !g.moved && tool === "point") {
      const p = rel(e.clientX, e.clientY);
      setPending({ type: "point", x: p.x, y: p.y, label: "", severity: sev });
      setLabel("");
    }
  };

  const confirmPending = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pending) return;
    setItems((l) => [...l, { ...pending, label: label.trim() || (pending.type === "point" ? "Titik" : "Area") }]);
    setPending(null);
    setDirty(true);
    setMsg(null);
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/berkas/${f.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ caption: caption.trim() || null, annotations: items }) }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      setDirty(false);
      setMsg({ ok: true, text: "Tersimpan." });
      router.refresh();
    } else {
      const b = (await res?.json().catch(() => ({}))) as { message?: string } | undefined;
      setMsg({ ok: false, text: b?.message ?? "Belum tersimpan. Silakan coba lagi." });
    }
  };

  const isPdf = f.content_type === "application/pdf";
  const toolBtn = (t: Tool, Icon: typeof Hand, text: string) => (
    <button type="button" aria-pressed={tool === t} onClick={() => setTool(t)} className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold sm:px-3 ${tool === t ? "bg-copper text-deep" : "text-white/80 hover:bg-white/10"}`}>
      <Icon size={15} aria-hidden="true" /> {text}
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={`Hasil analisa ${name}`} className="fixed inset-0 z-50 flex flex-col bg-deep/95 text-white backdrop-blur-sm lg:flex-row">
      {/* area foto */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2">
          <div className="flex w-full items-center justify-between gap-2 lg:w-auto">
            <p className="truncate text-[14px] font-semibold">
              {name} <span className="font-normal text-white/60">· foto {idx + 1}/{files.length}</span>
            </p>
            <button type="button" onClick={close} aria-label="Tutup" className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-white/10 lg:hidden"><X size={18} /></button>
          </div>
          {!isPdf && (
            <div className="flex flex-wrap items-center gap-1">
              {toolBtn("pan", Hand, "Geser")}
              {toolBtn("point", MapPin, "Titik")}
              {toolBtn("area", Square, "Area")}
              <span className="mx-1 h-5 w-px bg-white/20" aria-hidden="true" />
              <button type="button" onClick={() => zoomBy(1 / 1.4)} aria-label="Perkecil" className="grid size-9 place-items-center rounded-md hover:bg-white/10"><Minus size={16} /></button>
              <span className="w-12 text-center font-mono text-[12px] text-white/70">{Math.round(view.s * 100)}%</span>
              <button type="button" onClick={() => zoomBy(1.4)} aria-label="Perbesar" className="grid size-9 place-items-center rounded-md hover:bg-white/10"><Plus size={16} /></button>
              <button type="button" onClick={() => setView({ s: 1, x: 0, y: 0 })} aria-label="Ukuran awal" className="grid size-9 place-items-center rounded-md hover:bg-white/10"><RotateCcw size={15} /></button>
              <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? "Sembunyikan tanda" : "Tampilkan tanda"} className="grid size-9 place-items-center rounded-md hover:bg-white/10">
                {show ? <Eye size={16} /> : <EyeOff size={16} />}
              </button>
              <a href={`/berkas/${f.id}`} target="_blank" rel="noopener" aria-label="Buka ukuran asli" className="grid size-9 place-items-center rounded-md hover:bg-white/10"><Maximize2 size={15} /></a>
            </div>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          {isPdf ? (
            <iframe src={`/berkas/${f.id}`} title={`PDF hasil analisa ${name}`} className="size-full bg-white" />
          ) : (
            <div
              ref={stage}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              className={`absolute inset-0 touch-none select-none overflow-hidden ${tool === "pan" ? (view.s > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-default") : "cursor-crosshair"}`}
            >
              <div className="absolute inset-0 grid place-items-center p-3" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transformOrigin: "0 0" }}>
                <div ref={content} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/berkas/${f.id}`} alt={f.caption ?? `Hasil analisa ${name}, foto ${idx + 1}`} draggable={false} className="block max-h-[calc(64dvh-170px)] max-w-full lg:max-h-[calc(100dvh-80px)]" />
                  {show &&
                    items.map((a, i) =>
                      a.type === "area" ? (
                        <div key={i} aria-hidden="true" className="absolute rounded-md" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${(a.w ?? 0) * 100}%`, height: `${(a.h ?? 0) * 100}%`, border: `${2 / view.s}px solid ${SEV_COLOR[a.severity]}`, background: `${SEV_COLOR[a.severity]}26` }}>
                          <span className="absolute left-0 top-0 -translate-y-full whitespace-nowrap rounded px-1 text-[11px] font-semibold text-white" style={{ background: SEV_COLOR[a.severity], transform: `translateY(-100%) scale(${1 / view.s})`, transformOrigin: "0 100%" }}>
                            {i + 1}. {a.label}
                          </span>
                        </div>
                      ) : (
                        <span
                          key={i}
                          aria-hidden="true"
                          className="absolute flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white px-1 text-[12px] font-bold text-white shadow"
                          style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, background: SEV_COLOR[a.severity], transform: `translate(-50%, -50%) scale(${1 / view.s})` }}
                          title={a.label}
                        >
                          {i + 1}
                        </span>
                      ),
                    )}
                  {draftRect && <div aria-hidden="true" className="absolute border-2 border-dashed border-white bg-white/20" style={{ left: `${draftRect.x * 100}%`, top: `${draftRect.y * 100}%`, width: `${draftRect.w * 100}%`, height: `${draftRect.h * 100}%` }} />}
                  {pending && (
                    <div aria-hidden="true" className="absolute border-2 border-dashed border-copper-light" style={pending.type === "area" ? { left: `${pending.x * 100}%`, top: `${pending.y * 100}%`, width: `${(pending.w ?? 0) * 100}%`, height: `${(pending.h ?? 0) * 100}%` } : { left: `${pending.x * 100}%`, top: `${pending.y * 100}%`, width: 22, height: 22, borderRadius: 999, transform: `translate(-50%,-50%) scale(${1 / view.s})` }} />
                  )}
                </div>
              </div>
              {files.length > 1 && (
                <>
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(-1)} aria-label="Foto sebelumnya" className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 hover:bg-black/60"><ChevronLeft /></button>
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(1)} aria-label="Foto berikutnya" className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 hover:bg-black/60"><ChevronRight /></button>
                </>
              )}
              <p className="pointer-events-none absolute bottom-2 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-pill bg-black/50 px-3 py-1 text-[11px] text-white/80 sm:block">
                {tool === "pan" ? "Scroll / cubit untuk zoom · seret untuk geser" : tool === "point" ? "Klik foto untuk memberi titik" : "Seret di foto untuk menandai area"}
              </p>
            </div>
          )}
        </div>

        {/* strip seri */}
        <ol className="flex gap-2 overflow-x-auto border-t border-white/10 px-4 py-2" aria-label="Seri foto">
          {files.map((x, i) => (
            <li key={x.id}>
              <button type="button" onClick={() => i !== idx && go(i - idx)} aria-current={i === idx} aria-label={`Foto ${i + 1}${x.caption ? `: ${x.caption}` : ""}`} className={`relative block size-14 overflow-hidden rounded-md ring-2 ${i === idx ? "ring-copper" : "ring-transparent opacity-70 hover:opacity-100"}`}>
                {x.content_type === "application/pdf" ? (
                  <span className="grid size-full place-items-center bg-white/10"><FileText size={20} /></span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/berkas/${x.id}`} alt="" className="size-full object-cover" loading="lazy" />
                )}
                <span className="absolute bottom-0 right-0 rounded-tl bg-black/60 px-1 text-[10px]">{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      {/* panel kanan */}
      <aside className="flex max-h-[36dvh] w-full shrink-0 flex-col overflow-y-auto border-t border-white/10 bg-[#0B1F3A] p-4 lg:max-h-none lg:w-[340px] lg:border-l lg:border-t-0">
        <div className="hidden items-center justify-between lg:flex">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-copper-light">Hasil analisa</p>
          <button type="button" onClick={close} aria-label="Tutup" className="grid size-9 place-items-center rounded-md hover:bg-white/10"><X size={18} /></button>
        </div>
        <label className="mt-2 block text-[12px] font-semibold text-white/70" htmlFor="cap">Keterangan foto</label>
        <input id="cap" value={caption} maxLength={200} onChange={(e) => { setCaption(e.target.value); setDirty(true); setMsg(null); }} placeholder="Mis. Depan · UV · sesi 1" className="mt-1 w-full rounded-md border border-white/15 bg-white/5 px-3 py-2 text-[14px] text-white placeholder:text-white/40" />

        {!isPdf && (
          <>
            <div className="mt-4 flex items-center gap-2">
              <span className="text-[12px] font-semibold text-white/70">Tingkat tanda baru:</span>
              {(Object.keys(SEVERITY_LABEL) as Sev[]).map((s) => (
                <button key={s} type="button" aria-pressed={sev === s} onClick={() => { setSev(s); if (pending) setPending({ ...pending, severity: s }); }} className={`rounded-pill px-2.5 py-1 text-[12px] font-semibold ${sev === s ? "text-white" : "text-white/60 ring-1 ring-white/20"}`} style={sev === s ? { background: SEV_COLOR[s] } : undefined}>
                  {SEVERITY_LABEL[s]}
                </button>
              ))}
            </div>
            {pending && (
              <form onSubmit={confirmPending} className="mt-3 rounded-md border border-copper/40 bg-copper/10 p-3">
                <label htmlFor="lbl" className="text-[12px] font-semibold text-copper-light">Label {pending.type === "point" ? "titik" : "area"} baru</label>
                <input id="lbl" ref={labelRef} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Mis. flek, jerawat, kemerahan" className="mt-1 w-full rounded-md border border-white/15 bg-white/10 px-3 py-2 text-[14px] text-white placeholder:text-white/40" />
                <div className="mt-2 flex gap-2">
                  <button type="submit" className="rounded-md bg-copper px-3 py-1.5 text-[13px] font-semibold text-deep">Tambahkan</button>
                  <button type="button" onClick={() => setPending(null)} className="rounded-md px-3 py-1.5 text-[13px] font-semibold text-white/80 ring-1 ring-white/20">Batal</button>
                </div>
              </form>
            )}
            <h3 className="mt-4 text-[12px] font-semibold text-white/70">Tanda di foto ({items.length})</h3>
            {items.length === 0 ? (
              <p className="mt-1 text-[13px] text-white/50">Pilih alat Titik atau Area, lalu klik/seret di foto.</p>
            ) : (
              <ol className="mt-2 space-y-1.5">
                {items.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 rounded-md bg-white/5 px-2.5 py-1.5 text-[13px]">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={{ background: SEV_COLOR[a.severity] }}>{i + 1}</span>
                      <span className="truncate">{a.label}</span>
                      <span className="text-[11px] text-white/50">{a.type === "point" ? "titik" : "area"} · {SEVERITY_INITIAL[a.severity]}</span>
                    </span>
                    <button type="button" onClick={() => { setItems((l) => l.filter((_, j) => j !== i)); setDirty(true); }} aria-label={`Hapus tanda ${i + 1}`} className="grid size-7 place-items-center rounded hover:bg-white/10"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}

        <div className="mt-auto pt-4">
          <button type="button" onClick={save} disabled={!dirty || saving} className="w-full rounded-md bg-copper px-4 py-2.5 text-[14px] font-semibold text-deep disabled:opacity-50">
            {saving ? "Menyimpan…" : "Simpan foto ini"}
          </button>
          <p role="status" className={`mt-2 text-center text-[12px] ${msg && !msg.ok ? "text-[#FDA4AF]" : "text-white/60"}`}>{msg?.text ?? (dirty ? "Ada perubahan belum disimpan" : " ")}</p>
        </div>
      </aside>
    </div>
  );
}
