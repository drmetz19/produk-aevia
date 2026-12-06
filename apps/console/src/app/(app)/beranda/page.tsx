import Link from "next/link";
import { ArrowRight, Building2, ClipboardList, MapPin, Sparkles, UserPlus } from "lucide-react";
import { staffQuickRegistrationListSchema } from "@aevia/core";
import { PoweredByAevia } from "@aevia/ui/logo";
import { fmtDate, requireStaff, staffFetch } from "@/lib/api";

const greet = () => {
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Jakarta" }));
  return h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 18 ? "Selamat sore" : "Selamat malam";
};

export default async function Beranda() {
  const me = await requireStaff();
  const clinicRole = me.role !== "aevia_admin";
  const res = clinicRole ? await staffFetch("/v1/staff/quick-registrations?limit=5") : null;
  const data = res?.ok ? staffQuickRegistrationListSchema.parse(await res.json()) : { items: [], summary: [] };
  const total = data.summary.reduce((a, b) => a + b.total, 0);
  const fresh = data.summary.reduce((a, b) => a + b.new, 0);

  const actions = clinicRole
    ? [
        { href: "/pendaftaran", icon: UserPlus, title: "Daftarkan pasien", text: "Form singkat admin + kirim hasil analisa kulit" },
        { href: "/antrean", icon: ClipboardList, title: "Antrean konsultasi", text: "Permintaan konsultasi online yang menunggu" },
      ]
    : [
        { href: "/admin/klinik", icon: Building2, title: "Kelola klinik", text: "Klinik mitra, merek, dan staf" },
        { href: "/admin/asisten", icon: Sparkles, title: "Nama asisten", text: "Tinjau nama asisten AI tiap klinik" },
      ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-10">
      <section className="relative overflow-hidden rounded-[24px] bg-[radial-gradient(110%_140%_at_0%_0%,#1B3A66_0%,#0B1F3A_50%,#071426_100%)] p-6 text-white shadow-hover md:p-10">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 size-80 rounded-full bg-copper/25 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-copper-light">AEVIA Consult · {me.clinic_slug ?? "platform"}</p>
            <h1 className="mt-3 text-[34px] leading-10 md:text-[48px] md:leading-[56px]">
              {greet()}, <span className="text-copper-light">{me.name.split(" ")[0]}</span>
            </h1>
            <p className="mt-2 max-w-xl text-[15px] leading-6 text-white/70">Guidance for better aging: semua pendaftaran cabang, konsultasi, dan hasil analisa di satu tempat.</p>
          </div>
          <PoweredByAevia tone="light" className="rounded-pill bg-white/10 px-3 py-1.5" />
        </div>
        {clinicRole && (
          <dl className="relative mt-8 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-white/[0.06] p-4">
              <dt className="text-[12px] font-medium text-white/60">Total pendaftar Form Cepat</dt>
              <dd className="mt-1 font-serif text-[36px] leading-none">{total}</dd>
            </div>
            <div className="rounded-lg border border-copper/40 bg-copper/15 p-4">
              <dt className="text-[12px] font-medium text-white/70">Belum dihubungi</dt>
              <dd className="mt-1 font-serif text-[36px] leading-none text-copper-light">{fresh}</dd>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.06] p-4">
              <dt className="text-[12px] font-medium text-white/60">Cabang aktif</dt>
              <dd className="mt-1 font-serif text-[36px] leading-none">{data.summary.length}</dd>
            </div>
          </dl>
        )}
      </section>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {actions.map(({ href, icon: Icon, title, text }) => (
          <Link key={href} href={href} className="group flex items-center gap-4 rounded-lg border border-line bg-white p-5 shadow-soft transition-shadow hover:shadow-hover">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-navy text-copper-light"><Icon size={20} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-navy">{title}</span>
              <span className="block text-[14px] text-body">{text}</span>
            </span>
            <ArrowRight size={18} className="text-copper transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        ))}
      </div>

      {clinicRole && (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="rounded-lg border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="terbaru">
            <div className="flex items-center justify-between">
              <h2 id="terbaru" className="font-serif text-[24px] text-navy">Pendaftar terbaru</h2>
              <Link href="/pendaftaran" className="text-[14px] font-semibold text-copper-ink underline underline-offset-4">Lihat semua</Link>
            </div>
            {data.items.length ? (
              <ul className="mt-4 divide-y divide-line">
                {data.items.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-3">
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-sand font-serif text-navy">{r.name.trim().charAt(0).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-navy">{r.name}</span>
                      <span className="block truncate text-[12px] text-slate">{r.branch_name} · {fmtDate(r.created_at)}</span>
                    </span>
                    {r.files.length > 0 && <span className="rounded-pill bg-sand px-2 py-0.5 text-[11px] font-semibold text-copper-ink">{r.files.length} analisa</span>}
                    {r.status === "new" && <span className="rounded-pill bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-warning)]">Baru</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-[15px] text-body">Belum ada pendaftar. Bagikan tautan Form Cepat cabang dari halaman Pendaftaran.</p>
            )}
          </section>
          <section className="rounded-lg border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="cabang">
            <h2 id="cabang" className="font-serif text-[24px] text-navy">Per cabang</h2>
            <ul className="mt-4 space-y-3">
              {data.summary.map((b) => {
                const pct = total ? Math.round((b.total / total) * 100) : 0;
                return (
                  <li key={b.branch_slug}>
                    <Link href={`/pendaftaran?cabang=${b.branch_slug}`} className="block rounded-md p-2 hover:bg-ivory">
                      <span className="flex items-center justify-between text-[14px]">
                        <span className="flex items-center gap-2 font-semibold text-navy"><MapPin size={14} className="text-copper" aria-hidden="true" />{b.branch_name}</span>
                        <span className="text-body">{b.total} <span className="text-slate">({b.new} baru)</span></span>
                      </span>
                      <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-sand"><span className="block h-full rounded-full bg-copper" style={{ width: `${Math.max(pct, b.total ? 4 : 0)}%` }} /></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
      <p className="mt-10 text-center text-[12px] text-slate">{me.email}</p>
    </main>
  );
}
