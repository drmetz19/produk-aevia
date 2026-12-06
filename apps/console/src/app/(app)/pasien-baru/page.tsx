import Link from "next/link";
import { ExternalLink, MessageCircle, Plus } from "lucide-react";
import { publicClinicSchema, intakeLines, intakeLinks, staffContactListSchema, waInviteUrl, type StaffContact } from "@aevia/core";
import { API_URL, fmtDate, requireStaff, staffFetch } from "@/lib/api";
import { PageHead } from "@/components/Ui";
import { RowActions } from "./RowActions";

export const metadata = { title: "Pasien baru" };

const STAGE_CLS: Record<string, string> = {
  new: "border-current/25 bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
  lost: "border-line bg-sand text-body",
};
const DEFAULT_STAGE_CLS = "border-current/25 bg-[var(--status-success-bg)] text-[var(--status-success)]";

/** Alamat web pasien untuk link undangan. Isi PATIENT_WEB_URL di Vercel (mis. https://aevia-web-theta.vercel.app). */
const PATIENT_WEB_URL = (process.env.PATIENT_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Link hasil pemeriksaan (dari isian admin atau QR) — dibuka di tab baru. */
function LinkList({ links }: { links: { url: string; source: string }[] }) {
  return (
    <ul className="mt-2 space-y-1 text-[13px]">
      {links.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 break-all font-medium text-action underline underline-offset-4">
            <ExternalLink aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
            {l.url.replace(/^https?:\/\//, "")}
            {l.source === "qr" && <span className="no-underline text-slate"> (QR)</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Card({ c, link, clinicName, fresh }: { c: StaffContact; link: string | null; clinicName: string; fresh: boolean }) {
  const lines = c.intake ? intakeLines(c.intake) : [];
  const links = c.intake ? intakeLinks(c.intake) : [];
  return (
    <li id={`k-${c.id}`} className={`rounded-lg border bg-white p-4 ${fresh ? "border-action" : "border-line"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-navy">{c.name ?? "Tanpa nama"}</p>
          <p className="text-[13px] text-slate">
            {c.phone ? `+${c.phone}` : c.email} · {c.source_label} · {fmtDate(c.created_at)}
          </p>
        </div>
        <span className={`shrink-0 rounded-pill border px-2 py-0.5 text-[11px] font-semibold ${STAGE_CLS[c.stage] ?? DEFAULT_STAGE_CLS}`}>{c.stage_label}</span>
      </div>
      {lines.length > 0 && (
        <dl className="mt-3 grid grid-cols-1 gap-1 text-[13px]">
          {lines.map((l) => (
            <div key={l.label} className="flex gap-2">
              <dt className="shrink-0 font-semibold text-navy">{l.label}:</dt>
              <dd className="text-body">{l.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {links.length > 0 && <LinkList links={links} />}
      {c.notes && <p className="mt-2 text-[13px] text-body">{c.notes}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {c.phone && link && (
          <a href={waInviteUrl(c.phone, c.name, clinicName, link)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-action px-4 text-base font-semibold text-white hover:brightness-90">
            <MessageCircle aria-hidden="true" size={18} strokeWidth={1.75} /> Kirim link via WA
          </a>
        )}
        {c.patient_id && (
          <Link href={`/pasien/${c.patient_id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-base font-semibold text-navy hover:bg-ivory">
            Buka data pasien
          </Link>
        )}
      </div>
      {!c.patient_id && <RowActions id={c.id} stage={c.stage} />}
    </li>
  );
}

export default async function PasienBaru({ searchParams }: { searchParams: Promise<{ q?: string; tersimpan?: string }> }) {
  const me = await requireStaff(["clinic_admin", "professional"]);
  const { q, tersimpan } = await searchParams;
  const qs = q && q.trim().length >= 2 ? `?q=${encodeURIComponent(q.trim())}` : "";
  const res = await staffFetch(`/v1/staff/contacts${qs}`);
  const { contacts } = res.ok ? staffContactListSchema.parse(await res.json()) : { contacts: [] };

  let clinicName = "klinik kami";
  let link: string | null = null;
  if (me.clinic_slug) {
    link = `${PATIENT_WEB_URL}/c/${me.clinic_slug}`;
    const pr = await fetch(`${API_URL}/v1/clinics/${encodeURIComponent(me.clinic_slug)}/public`, { cache: "no-store" }).catch(() => null);
    if (pr?.ok) {
      const parsed = publicClinicSchema.safeParse(await pr.json());
      if (parsed.success) clinicName = parsed.data.name;
    }
  }
  const fresh = contacts.find((c) => c.id === tersimpan);
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-10">
      <PageHead eyebrow="Pasien baru" title="Pasien baru" lead="Catat pasien yang datang atau chat, lalu kirim link Aevia lewat WhatsApp." />
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Link href="/pasien-baru/tambah" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-action px-6 text-lg font-semibold text-white hover:brightness-90">
          <Plus aria-hidden="true" size={20} strokeWidth={2} /> Tambah pasien
        </Link>
        <form className="flex flex-1 gap-2" role="search">
          <label htmlFor="cari" className="sr-only">Cari nama atau nomor</label>
          <input id="cari" name="q" defaultValue={q ?? ""} placeholder="Cari nama atau nomor" className="min-h-12 flex-1 rounded-md border border-line bg-white px-4 text-base text-navy" />
          <button type="submit" className="min-h-12 rounded-md border border-line bg-white px-4 text-base font-semibold text-navy">Cari</button>
        </form>
      </div>
      {fresh && (
        <p role="status" className="mt-4 rounded-md bg-sand px-4 py-3 text-base text-navy">
          {fresh.name ?? "Pasien"} tersimpan. Tap Kirim link via WA untuk mengundangnya mengisi assessment.
        </p>
      )}
      {contacts.length === 0 ? (
        <p className="mt-6 rounded-lg border border-line bg-white p-4 text-base text-body">{qs ? "Tidak ada pasien yang cocok." : "Belum ada pasien baru. Tap Tambah pasien untuk mencatat yang pertama."}</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {(fresh ? [fresh, ...contacts.filter((c) => c.id !== fresh.id)] : contacts).map((c) => (
            <Card key={c.id} c={c} link={link} clinicName={clinicName} fresh={c.id === tersimpan} />
          ))}
        </ul>
      )}
    </main>
  );
}
