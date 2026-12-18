import Link from "next/link";
import { CalendarDays, Camera, CheckCircle2, MessageSquareText } from "lucide-react";
import { recommendationTemplatesViewSchema, staffQuickRegistrationListSchema, type StaffQuickRegistration } from "@aevia/core";
import { PoweredByAevia } from "@aevia/ui/logo";
import { requireStaff, staffFetch } from "@/lib/api";
import { ConsultRoom } from "@/components/konsul/ConsultRoom";
import { ScrollToCurrent } from "@/components/konsul/ScrollToCurrent";

type Props = { searchParams: Promise<{ cabang?: string; p?: string; rentang?: string }> };

const TZ = "Asia/Jakarta";
const dayKey = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

/** Ruang konsul: layar kerja dokter. Antrean pasien hari ini di kiri, foto hasil analisa di tengah, catatan & rekomendasi di kanan. */
export default async function KonsulPage({ searchParams }: Props) {
  const me = await requireStaff(["professional", "clinic_admin"]);
  const sp = await searchParams;
  const all = sp.rentang === "semua";
  const qs = new URLSearchParams({ limit: "200" });
  if (sp.cabang) qs.set("branch", sp.cabang);
  const [res, tplRes] = await Promise.all([staffFetch(`/v1/staff/quick-registrations?${qs}`), staffFetch("/v1/staff/recommendation-templates")]);
  const { items, summary } = res.ok ? staffQuickRegistrationListSchema.parse(await res.json()) : { items: [], summary: [] };
  const templates = tplRes.ok ? recommendationTemplatesViewSchema.parse(await tplRes.json()).items : [];

  const today = dayKey(new Date());
  // urut kedatangan (paling awal dulu); pendaftaran batal tidak masuk ruang konsul
  const queue = items
    .filter((r) => r.status !== "cancelled" && (all || dayKey(r.created_at) === today))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const current = queue.find((r) => r.id === sp.p) ?? queue.find((r) => r.status !== "done" && r.files.length > 0) ?? queue.find((r) => r.status !== "done") ?? queue[0];
  const href = (o: { cabang?: string | null; p?: string | null; rentang?: string | null }) => {
    const q = new URLSearchParams();
    const cabang = o.cabang === undefined ? sp.cabang : o.cabang;
    const rentang = o.rentang === undefined ? sp.rentang : o.rentang;
    if (cabang) q.set("cabang", cabang);
    if (rentang) q.set("rentang", rentang);
    if (o.p) q.set("p", o.p);
    const s = q.toString();
    return s ? `/konsul?${s}` : "/konsul";
  };
  // kunjungan lain pasien yang sama (kontak CRM atau nomor WA sama), urut tanggal → pembanding before/after
  const visits = current
    ? items.filter((v) => v.status !== "cancelled" && (v.id === current.id || (current.contact_id ? v.contact_id === current.contact_id : v.phone === current.phone))).sort((a, b) => a.created_at.localeCompare(b.created_at))
    : [];
  const waiting = queue.filter((r) => r.status !== "done").length;
  const pill = (on: boolean) => `inline-flex min-h-9 items-center rounded-pill px-4 text-[13px] font-semibold transition-colors ${on ? "bg-navy text-white" : "bg-white text-body ring-1 ring-line hover:ring-line-strong"}`;

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-copper-ink">Ruang konsul</p>
          <h1 className="mt-1 font-serif text-[30px] leading-9 text-navy md:text-[36px] md:leading-[44px]">{all ? "Semua pasien" : "Pasien hari ini"}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[14px] text-slate">
            <CalendarDays size={15} aria-hidden="true" className="text-copper" />
            {new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ })}
            <span aria-hidden="true">·</span>
            <span>{queue.length} pasien, {waiting} menunggu</span>
          </p>
        </div>
        <nav aria-label="Saring pasien" className="flex flex-wrap items-center gap-2">
          <Link href={href({ rentang: null, p: null })} className={pill(!all)} aria-current={!all ? "true" : undefined}>Hari ini</Link>
          <Link href={href({ rentang: "semua", p: null })} className={pill(all)} aria-current={all ? "true" : undefined}>Semua</Link>
          <Link href="/ruang-konsul" className={pill(false)}>Pasien simple form</Link>
          {summary.length > 1 && (
            <>
              <span aria-hidden="true" className="mx-1 h-5 w-px bg-line-strong" />
              <Link href={href({ cabang: null, p: null })} className={pill(!sp.cabang)}>Semua cabang</Link>
              {summary.map((b) => (
                <Link key={b.branch_slug} href={href({ cabang: b.branch_slug, p: null })} className={pill(sp.cabang === b.branch_slug)}>{b.branch_name}</Link>
              ))}
            </>
          )}
        </nav>
      </header>

      {queue.length === 0 || !current ? (
        <section className="mt-8 grid place-items-center rounded-[20px] border border-line bg-white px-6 py-20 text-center shadow-soft">
          <span className="grid size-16 place-items-center rounded-full bg-sand text-copper-ink"><Camera size={28} strokeWidth={1.5} aria-hidden="true" /></span>
          <h2 className="mt-5 font-serif text-[26px] text-navy">Belum ada pasien {all ? "" : "hari ini"}</h2>
          <p className="mt-2 max-w-md text-[15px] text-body">Pasien muncul di sini begitu admin mencatatnya di Form Cepat dan mengirim foto hasil analisa kulit.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!all && <Link href={href({ rentang: "semua", p: null })} className="rounded-md border border-line bg-white px-5 py-2.5 text-[14px] font-semibold text-navy hover:bg-ivory">Lihat semua pasien</Link>}
            <Link href="/pendaftaran" className="rounded-md bg-navy px-5 py-2.5 text-[14px] font-semibold text-white hover:brightness-110">Buka pendaftaran</Link>
          </div>
        </section>
      ) : (
        <div className="mt-6 space-y-5">
          <nav aria-label="Antrean pasien">
            <ol className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:thin]">
              {queue.map((r, i) => <QueueItem key={r.id} r={r} n={i + 1} on={r.id === current.id} href={href({ p: r.id })} all={all} />)}
            </ol>
            <ScrollToCurrent id={current.id} />
          </nav>
          <ConsultRoom key={current.id} r={current} visits={visits} templates={templates} time={clock(current.created_at)} doctor={me.name} />
        </div>
      )}

      <footer className="mt-8 flex justify-end"><PoweredByAevia /></footer>
    </main>
  );
}

function QueueItem({ r, n, on, href, all }: { r: StaffQuickRegistration; n: number; on: boolean; href: string; all: boolean }) {
  const done = r.status === "done";
  const noted = Boolean(r.analysis_note) || r.recommendations.length > 0;
  return (
    <li className="shrink-0">
      <Link
        href={href}
        scroll={false}
        aria-current={on ? "true" : undefined}
        className={`relative flex w-[220px] items-center gap-3 rounded-[14px] px-3 py-2.5 transition-colors ${on ? "bg-navy text-white shadow-soft" : "bg-white text-navy ring-1 ring-line hover:ring-line-strong"} ${done && !on ? "opacity-60" : ""}`}
      >
        <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-full font-serif text-[17px] ${on ? "bg-copper text-deep" : "bg-sand text-navy"}`}>{n}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{r.name}</span>
          <span className={`mt-0.5 flex items-center gap-2 text-[12px] ${on ? "text-white/70" : "text-slate"}`}>
            <span className="font-mono">{all ? new Date(r.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: TZ }) : clock(r.created_at)}</span>
            <span className="inline-flex items-center gap-1"><Camera size={12} aria-hidden="true" /> {r.files.length}<span className="sr-only"> foto</span></span>
            {noted && <MessageSquareText size={12} aria-label="Sudah ada catatan" className={on ? "text-copper-light" : "text-copper"} />}
          </span>
        </span>
        {done && <CheckCircle2 size={18} aria-label="Selesai" className={on ? "text-copper-light" : "text-[var(--status-success)]"} />}
      </Link>
    </li>
  );
}
