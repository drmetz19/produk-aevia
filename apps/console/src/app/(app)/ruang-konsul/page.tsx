import Link from "next/link";
import { Phone } from "lucide-react";
import { intakeLines, intakeLinks, staffContactListSchema, type StaffContact } from "@aevia/core";
import { fmtDate, requireStaff, staffFetch } from "@/lib/api";
import { PageHead } from "@/components/Ui";
import { AutoRefresh } from "./AutoRefresh";
import { LinkViewer } from "./LinkViewer";

export const metadata = { title: "Ruang konsul" };
export const dynamic = "force-dynamic";

const FRESH_MS = 30 * 60_000;
const time = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

function Detail({ c }: { c: StaffContact }) {
  const lines = c.intake ? intakeLines(c.intake) : [];
  const links = c.intake ? intakeLinks(c.intake) : [];
  return (
    <section aria-labelledby="pasien-aktif" className="space-y-5 rounded-lg border border-line bg-white p-4 md:p-6">
      <div>
        <h2 id="pasien-aktif" className="text-2xl font-semibold leading-8 text-navy">{c.name ?? "Tanpa nama"}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-body">
          {c.phone && (
            <span className="inline-flex items-center gap-1">
              <Phone aria-hidden="true" size={16} strokeWidth={1.75} /> +{c.phone}
            </span>
          )}
          <span>Dicatat {fmtDate(c.created_at)}, {time(c.created_at)}{c.intake?.recorded_by ? ` oleh ${c.intake.recorded_by}` : ""}</span>
        </p>
      </div>
      {lines.length > 0 ? (
        <dl className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {lines.map((l) => (
            <div key={l.label} className="rounded-md bg-sand p-3">
              <dt className="text-[13px] font-semibold text-navy">{l.label}</dt>
              <dd className="mt-1 whitespace-pre-line text-lg text-navy">{l.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-base text-body">Keluhan dan rekam medis belum diisi.</p>
      )}
      {c.notes && <p className="text-base text-body">{c.notes}</p>}
      <div>
        <h3 className="mb-2 text-lg font-semibold text-navy">Hasil pemeriksaan</h3>
        <LinkViewer links={links} />
      </div>
      {c.patient_id && (
        <Link href={`/pasien/${c.patient_id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-base font-semibold text-navy hover:bg-ivory">
          Buka data pasien lengkap
        </Link>
      )}
    </section>
  );
}

/** Layar dokter di ruang konsul: pasien yang baru dicatat admin muncul otomatis, lengkap dengan link hasil pemeriksaan. */
export default async function RuangKonsul({ searchParams }: { searchParams: Promise<{ pasien?: string }> }) {
  await requireStaff(["professional", "clinic_admin"]);
  const { pasien } = await searchParams;
  const res = await staffFetch("/v1/staff/contacts?limit=30");
  const { contacts } = res.ok ? staffContactListSchema.parse(await res.json()) : { contacts: [] };
  const active = contacts.find((c) => c.id === pasien) ?? contacts[0];
  const now = Date.now();
  return (
    <main className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHead eyebrow="Ruang konsul" title="Pasien di ruang konsul" lead="Pasien yang dicatat admin muncul di sini, lengkap dengan keluhan dan link hasil pemeriksaan." />
        <AutoRefresh />
      </div>
      {!active ? (
        <p className="mt-6 rounded-lg border border-line bg-white p-4 text-base text-body">Belum ada pasien. Begitu admin menyimpan simple form, pasiennya muncul di sini.</p>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <nav aria-label="Daftar pasien" className="order-2 lg:order-1">
            <ul className="space-y-2">
              {contacts.map((c) => {
                const fresh = now - new Date(c.created_at).getTime() < FRESH_MS;
                const n = c.intake?.links.length ?? 0;
                return (
                  <li key={c.id}>
                    <Link
                      href={`/ruang-konsul?pasien=${c.id}`}
                      aria-current={c.id === active.id ? "true" : undefined}
                      className={`block rounded-lg border bg-white p-3 hover:border-action ${c.id === active.id ? "border-action ring-1 ring-action" : "border-line"}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-base font-semibold text-navy">{c.name ?? "Tanpa nama"}</span>
                        {fresh && <span className="shrink-0 rounded-pill border border-current/25 bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-warning)]">Baru</span>}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-slate">
                        {fmtDate(c.created_at)}, {time(c.created_at)}{n ? ` · ${n} link` : ""}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="order-1 lg:order-2">
            <Detail c={active} />
          </div>
        </div>
      )}
    </main>
  );
}
