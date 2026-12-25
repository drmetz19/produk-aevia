import Link from "next/link";
import { ExternalLink, Link2, MapPin, MessageCircle, UserPlus, Video } from "lucide-react";
import {
  PREFERRED_TIME_LABELS,
  QUICK_SERVICE_LABELS,
  QUICK_STATUSES,
  QUICK_STATUS_LABELS,
  recommendationTemplatesViewSchema,
  staffQuickRegistrationListSchema,
  type QuickStatus,
  type StaffQuickRegistration,
} from "@aevia/core";
import { PoweredByAevia } from "@aevia/ui/logo";
import { fmtDate, requireStaff, staffFetch } from "@/lib/api";
import { ActionForm, Submit } from "@/components/Ui";
import { CopyLink } from "@/components/CopyLink";
import { inputCls, labelCls, primaryCls } from "@/lib/ui-classes";
import { updateQuickRegistration } from "../pengaturan/actions";
import { GuestAssessment } from "@/components/analisa/GuestAssessment";
import { QuickIntakeForm } from "@/components/analisa/QuickIntakeForm";
import { AnalysisSection } from "@/components/analisa/AnalysisSection";

/** Alamat web pasien (Form Cepat publik). Diatur per lingkungan; bawaan = domain AEVIA. */
const WEB = (process.env.WEB_PUBLIC_URL ?? "https://aevia.biz.id").replace(/\/$/, "");

const BADGE: Record<QuickStatus, string> = {
  new: "bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
  contacted: "bg-sand text-navy",
  booked: "bg-[var(--status-success-bg)] text-[var(--status-success)]",
  done: "bg-ivory text-body ring-1 ring-line",
  cancelled: "bg-[var(--status-critical-bg)] text-[var(--status-critical)]",
};
const SOURCE: Record<StaffQuickRegistration["source"], string> = { form: "Form web", qr: "Scan QR", staff: "Diisi admin", simulation: "Simulasi" };
type Props = { searchParams: Promise<{ cabang?: string; status?: string }> };

const card = "rounded-lg border border-line bg-white shadow-soft";

function Card({ r, templates }: { r: StaffQuickRegistration; templates: string[] }) {
  const wa = `https://wa.me/${r.phone}?text=${encodeURIComponent(`Halo ${r.name}, kami dari ${r.branch_name} terkait pendaftaran ${r.ticket}.`)}`;
  return (
    <li className={`${card} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-navy font-serif text-lg text-white">
            {r.name.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="text-[17px] font-semibold text-navy">{r.name}</p>
            <p className="text-[13px] text-slate">
              <span className="font-mono text-navy">{r.ticket}</span> · {r.branch_name} · {SOURCE[r.source]} · {fmtDate(r.created_at)}
            </p>
          </div>
        </div>
        <span className={`inline-flex rounded-pill px-2.5 py-1 text-[11px] font-semibold ${BADGE[r.status]}`}>{QUICK_STATUS_LABELS[r.status]}</span>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1 text-[14px] text-body sm:grid-cols-2">
        {r.complaint && (
          <div className="sm:col-span-2">
            <dt className="inline font-semibold text-navy">Keluhan: </dt>
            <dd className="inline">{r.complaint}</dd>
          </div>
        )}
        {r.source !== "staff" && (
          <>
            <div><dt className="inline font-semibold text-navy">Layanan: </dt><dd className="inline">{QUICK_SERVICE_LABELS[r.service]}</dd></div>
            <div><dt className="inline font-semibold text-navy">Jadwal: </dt><dd className="inline">{r.preferred_date ?? "Bebas"}{r.preferred_time ? ` · ${PREFERRED_TIME_LABELS[r.preferred_time]}` : ""}</dd></div>
          </>
        )}
      </dl>
      {r.assessment && <GuestAssessment id={r.id} a={r.assessment} />}
      <AnalysisSection r={r} templates={templates} />
      <ActionForm action={updateQuickRegistration} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <>
          <input type="hidden" name="id" value={r.id} />
          <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line px-4 text-[13px] font-semibold text-navy hover:bg-ivory">
            <MessageCircle size={16} aria-hidden="true" /> WhatsApp
          </a>
          <label className="sr-only" htmlFor={`st-${r.id}`}>Status</label>
          <select id={`st-${r.id}`} name="status" defaultValue={r.status} className={`${inputCls} sm:w-44`}>
            {QUICK_STATUSES.map((s) => <option key={s} value={s}>{QUICK_STATUS_LABELS[s]}</option>)}
          </select>
          <label className="sr-only" htmlFor={`nt-${r.id}`}>Catatan staf</label>
          <input id={`nt-${r.id}`} name="staff_note" defaultValue={r.staff_note ?? ""} placeholder="Catatan staf (opsional)" maxLength={1000} className={`${inputCls} sm:flex-1`} />
          <Submit className={primaryCls}>Simpan</Submit>
        </>
      </ActionForm>
    </li>
  );
}

export default async function Pendaftaran({ searchParams }: Props) {
  const me = await requireStaff(["professional", "clinic_admin"]);
  const q = await searchParams;
  const status = (QUICK_STATUSES as readonly string[]).includes(q.status ?? "") ? q.status : undefined;
  const qs = new URLSearchParams({ ...(q.cabang ? { branch: q.cabang } : {}), ...(status ? { status } : {}) });
  const res = await staffFetch(`/v1/staff/quick-registrations?${qs}`);
  const data = res.ok ? staffQuickRegistrationListSchema.parse(await res.json()) : { items: [], summary: [] };
  // Cabang nonaktif tetap tampil di filter (riwayat), tapi tidak bisa dipilih untuk pendaftaran baru atau dibagikan tautannya.
  const activeBranches = data.summary.filter((b) => b.active);
  const tr = await staffFetch("/v1/staff/recommendation-templates");
  const templates = tr.ok ? recommendationTemplatesViewSchema.parse(await tr.json()).items : [];
  const href = (cabang?: string, st?: string) => {
    const p = new URLSearchParams({ ...(cabang ? { cabang } : {}), ...(st ? { status: st } : {}) });
    return `/pendaftaran${p.size ? `?${p}` : ""}`;
  };
  const total = data.summary.reduce((a, b) => a + b.total, 0);
  const fresh = data.summary.reduce((a, b) => a + b.new, 0);
  const withFiles = data.items.filter((r) => r.files.length > 0).length;
  const linkOf = (slug: string) => `${WEB}/c/${me.clinic_slug ?? ""}/daftar?cabang=${slug}`;
  const cekOf = (slug: string) => `${WEB}/c/${me.clinic_slug ?? ""}/cek?cabang=${slug}`;
  const pill = (on: boolean) =>
    `inline-flex min-h-10 items-center gap-2 rounded-pill px-4 text-[13px] font-semibold transition-colors ${on ? "bg-navy text-white" : "bg-white text-body ring-1 ring-line hover:ring-line-strong"}`;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-10">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[24px] bg-[radial-gradient(110%_140%_at_0%_0%,#1B3A66_0%,#0B1F3A_50%,#071426_100%)] p-6 text-white shadow-hover md:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-copper/20 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-copper-light">Form Cepat · {me.clinic_slug ?? "klinik"}</p>
            <h1 className="mt-2 text-[34px] leading-10 md:text-[44px] md:leading-[52px]">Pendaftaran cabang</h1>
            <p className="mt-2 max-w-xl text-[15px] leading-6 text-white/70">Daftarkan pasien dalam hitungan detik, kirim seri hasil analisa kulit (zoom, tandai, catat, beri rekomendasi), lalu tindak lanjuti lewat WhatsApp.</p>
          </div>
          <PoweredByAevia tone="light" className="rounded-pill bg-white/10 px-3 py-1.5" />
        </div>
        <dl className="relative mt-8 grid grid-cols-3 gap-3">
          {[
            ["Total pendaftar", total],
            ["Belum dihubungi", fresh],
            ["Ada hasil analisa", withFiles],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-lg border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
              <dt className="text-[12px] font-medium text-white/60">{k}</dt>
              <dd className="mt-1 font-serif text-[32px] leading-none">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Form singkat admin */}
        <section className={`${card} p-5 md:p-6`} aria-labelledby="daftar-cepat">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-sand text-copper-ink"><UserPlus size={18} aria-hidden="true" /></span>
            <div>
              <h2 id="daftar-cepat" className="text-[18px] font-semibold text-navy">Daftarkan pasien</h2>
              <p className="text-[13px] text-slate">Diisi admin di meja depan · 4 isian + foto wajah atau QR</p>
            </div>
          </div>
          <QuickIntakeForm
            branches={activeBranches.map((b) => ({ slug: b.branch_slug, name: b.branch_name }))}
            defaultBranch={activeBranches.find((b) => b.branch_slug === q.cabang)?.branch_slug ?? activeBranches.find((b) => b.kind === "offline")?.branch_slug}
          />
        </section>

        {/* Tautan langsung per cabang */}
        <section className={`${card} p-5 md:p-6`} aria-labelledby="tautan">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-sand text-copper-ink"><Link2 size={18} aria-hidden="true" /></span>
            <div>
              <h2 id="tautan" className="text-[18px] font-semibold text-navy">Tautan langsung Form Cepat</h2>
              <p className="text-[13px] text-slate">Bagikan ke pasien lewat WhatsApp, bio Instagram, atau cetak jadi QR</p>
            </div>
          </div>
          <ul className="mt-5 space-y-3">
            {activeBranches.map((b) => {
              const url = linkOf(b.branch_slug);
              const Icon = b.kind === "online" ? Video : MapPin;
              return (
                <li key={b.branch_slug} className="rounded-md border border-line bg-ivory/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-[15px] font-semibold text-navy">
                      <Icon size={15} className="text-copper" aria-hidden="true" /> {b.branch_name}
                    </p>
                    <span className="rounded-pill bg-white px-2 py-0.5 text-[11px] font-semibold text-body ring-1 ring-line">{b.new} baru · {b.total}</span>
                  </div>
                  <p className="mt-2 truncate rounded bg-white px-2 py-1.5 font-mono text-[12px] text-navy ring-1 ring-line" title={url}>{url}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <CopyLink url={url} />
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-ivory">
                      <ExternalLink size={14} aria-hidden="true" /> Buka
                    </a>
                    <a href={`https://wa.me/?text=${encodeURIComponent(`Daftar ${b.branch_name}: ${url}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-ivory">
                      <MessageCircle size={14} aria-hidden="true" /> Bagikan
                    </a>
                  </div>
                  <div className="mt-3 border-t border-line pt-3">
                    <p className="text-[13px] font-semibold text-navy">Link assessment (tanpa login)</p>
                    <p className="mt-1 truncate rounded bg-white px-2 py-1.5 font-mono text-[12px] text-navy ring-1 ring-line" title={cekOf(b.branch_slug)}>{cekOf(b.branch_slug)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <CopyLink url={cekOf(b.branch_slug)} />
                      <a href={`https://wa.me/?text=${encodeURIComponent(`Isi assessment singkat ${b.branch_name}: ${cekOf(b.branch_slug)}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-ivory">
                        <MessageCircle size={14} aria-hidden="true" /> Bagikan
                      </a>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Daftar pendaftar */}
      <section className="mt-10" aria-labelledby="daftar">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="daftar" className="font-serif text-[28px] leading-9 text-navy">Pendaftar</h2>
          <p className="text-[13px] text-slate">Angka cabang: belum dihubungi / total</p>
        </div>
        <nav aria-label="Cabang" className="mt-4 flex flex-wrap gap-2">
          <Link href={href(undefined, status)} className={pill(!q.cabang)}>Semua cabang</Link>
          {data.summary.map((b) => (
            <Link key={b.branch_slug} href={href(b.branch_slug, status)} className={pill(q.cabang === b.branch_slug)}>
              {b.branch_name}
              <span className="font-mono text-[11px] opacity-80">{b.new}/{b.total}</span>
            </Link>
          ))}
        </nav>
        <nav aria-label="Status" className="mt-2 flex flex-wrap gap-2">
          <Link href={href(q.cabang)} className={pill(!status)}>Semua status</Link>
          {QUICK_STATUSES.map((s) => <Link key={s} href={href(q.cabang, s)} className={pill(status === s)}>{QUICK_STATUS_LABELS[s]}</Link>)}
        </nav>
        {data.items.length ? (
          <ul className="mt-6 space-y-4">{data.items.map((r) => <Card key={r.id} r={r} templates={templates} />)}</ul>
        ) : (
          <p className={`${card} mt-6 p-8 text-center text-base text-body`}>Belum ada pendaftaran untuk pilihan ini.</p>
        )}
      </section>
      <footer className="mt-12 flex justify-center"><PoweredByAevia /></footer>
    </main>
  );
}
