import Link from "next/link";
import { MapPin, MessageCircle, Video } from "lucide-react";
import {
  PREFERRED_TIME_LABELS,
  QUICK_SERVICE_LABELS,
  QUICK_STATUSES,
  QUICK_STATUS_LABELS,
  staffQuickRegistrationListSchema,
  type QuickStatus,
  type StaffQuickRegistration,
} from "@aevia/core";
import { fmtDate, requireStaff, staffFetch } from "@/lib/api";
import { ActionForm, PageHead, Submit } from "@/components/Ui";
import { inputCls, primaryCls } from "@/lib/ui-classes";
import { updateQuickRegistration } from "../pengaturan/actions";

const BADGE: Record<QuickStatus, string> = {
  new: "border-current/25 bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
  contacted: "border-line bg-sand text-navy",
  booked: "border-current/25 bg-[var(--status-success-bg)] text-[var(--status-success)]",
  done: "border-line bg-white text-body",
  cancelled: "border-current/25 bg-[var(--status-critical-bg)] text-[var(--status-critical)]",
};
type Props = { searchParams: Promise<{ cabang?: string; status?: string }> };

function Card({ r }: { r: StaffQuickRegistration }) {
  const wa = `https://wa.me/${r.phone}?text=${encodeURIComponent(`Halo ${r.name}, kami dari ${r.branch_name} terkait pendaftaran ${r.ticket}.`)}`;
  return (
    <li className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-base font-semibold text-navy">{r.name}</p>
          <p className="text-[13px] text-slate">
            <span className="font-mono">{r.ticket}</span> · {r.branch_name} · {fmtDate(r.created_at)}
            {r.source === "qr" ? " · via QR" : r.source === "simulation" ? " · simulasi" : ""}
          </p>
        </div>
        <span className={`inline-flex rounded-pill border px-2 py-0.5 text-[11px] font-semibold ${BADGE[r.status]}`}>{QUICK_STATUS_LABELS[r.status]}</span>
      </div>
      <dl className="mt-3 grid gap-1 text-[14px] text-body sm:grid-cols-2">
        <div><dt className="inline font-semibold text-navy">Layanan: </dt><dd className="inline">{QUICK_SERVICE_LABELS[r.service]}</dd></div>
        <div><dt className="inline font-semibold text-navy">Jadwal: </dt><dd className="inline">{r.preferred_date ?? "Bebas"}{r.preferred_time ? ` · ${PREFERRED_TIME_LABELS[r.preferred_time]}` : ""}</dd></div>
        {r.complaint && <div className="sm:col-span-2"><dt className="inline font-semibold text-navy">Kebutuhan: </dt><dd className="inline">{r.complaint}</dd></div>}
      </dl>
      <ActionForm action={updateQuickRegistration} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <>
          <input type="hidden" name="id" value={r.id} />
          <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line px-4 text-[13px] font-semibold text-navy">
            <MessageCircle size={16} aria-hidden="true" /> WhatsApp {r.phone}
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
  await requireStaff(["professional", "clinic_admin"]);
  const q = await searchParams;
  const status = (QUICK_STATUSES as readonly string[]).includes(q.status ?? "") ? q.status : undefined;
  const qs = new URLSearchParams({ ...(q.cabang ? { branch: q.cabang } : {}), ...(status ? { status } : {}) });
  const res = await staffFetch(`/v1/staff/quick-registrations?${qs}`);
  const data = res.ok ? staffQuickRegistrationListSchema.parse(await res.json()) : { items: [], summary: [] };
  const href = (cabang?: string, st?: string) => {
    const p = new URLSearchParams({ ...(cabang ? { cabang } : {}), ...(st ? { status: st } : {}) });
    return `/pendaftaran${p.size ? `?${p}` : ""}`;
  };
  const tab = (on: boolean) => `inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-[13px] font-semibold ${on ? "border-action bg-sand text-navy" : "border-line bg-white text-body"}`;
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 md:px-8">
      <PageHead eyebrow="Form Cepat" title="Pendaftaran cabang" lead="Pendaftar dari Form Cepat tiap cabang. Hubungi lewat WhatsApp lalu perbarui statusnya; lead CRM ikut maju ke “Sudah dihubungi”." />
      <nav aria-label="Cabang" className="mt-6 flex flex-wrap gap-2">
        <Link href={href(undefined, status)} className={tab(!q.cabang)}>Semua cabang</Link>
        {data.summary.map((b) => {
          const Icon = b.kind === "online" ? Video : MapPin;
          return (
            <Link key={b.branch_slug} href={href(b.branch_slug, status)} className={tab(q.cabang === b.branch_slug)}>
              <Icon size={14} aria-hidden="true" /> {b.branch_name}
              <span className="rounded-pill bg-white px-1.5 font-mono text-[11px] text-navy">{b.new}/{b.total}</span>
            </Link>
          );
        })}
      </nav>
      <nav aria-label="Status" className="mt-3 flex flex-wrap gap-2">
        <Link href={href(q.cabang)} className={tab(!status)}>Semua status</Link>
        {QUICK_STATUSES.map((s) => <Link key={s} href={href(q.cabang, s)} className={tab(status === s)}>{QUICK_STATUS_LABELS[s]}</Link>)}
      </nav>
      <p className="mt-4 text-[13px] text-slate">Angka pada tab cabang: belum dihubungi / total. Tautan form per cabang untuk QR: <span className="font-mono">/c/&lt;klinik&gt;/daftar?cabang=&lt;cabang&gt;&amp;via=qr</span></p>
      {data.items.length ? (
        <ul className="mt-6 space-y-3">{data.items.map((r) => <Card key={r.id} r={r} />)}</ul>
      ) : (
        <p className="mt-6 rounded-lg border border-line bg-white p-6 text-base text-body">Belum ada pendaftaran untuk pilihan ini.</p>
      )}
    </main>
  );
}
