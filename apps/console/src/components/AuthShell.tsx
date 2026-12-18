import type { ReactNode } from "react";
import { AeviaLogo, AeviaMark } from "@aevia/ui/logo";

/** Kerangka halaman masuk/atur password console: panel navy di desktop, kartu tunggal di HP. */
export function AuthShell({ eyebrow, title, lead, children }: { eyebrow: string; title: string; lead: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen grid-cols-1 md:grid-cols-[420px_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-[radial-gradient(120%_80%_at_0%_0%,#163056_0%,#0B1F3A_45%,#071426_100%)] p-10 text-white md:flex md:flex-col">
        <AeviaLogo size={42} tone="light" />
        <div className="mt-auto">
          <p className="font-serif text-[34px] leading-[42px]">Guidance for Better Aging.</p>
          <p className="mt-3 max-w-xs text-[14px] leading-6 text-white/65">Console klinik &amp; profesional: pendaftaran cabang, antrean konsultasi, dan hasil analisa dalam satu tempat.</p>
          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.3em] text-copper-light">Healthy aging. Together.</p>
        </div>
        <AeviaMark size={340} tone="light" decorative className="pointer-events-none absolute -right-24 top-24 opacity-[0.06]" />
      </aside>
      <section className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm rounded-lg border border-line bg-white p-5 shadow-soft md:p-8">
          <AeviaLogo size={32} className="md:hidden" />
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-copper-ink md:mt-0">{eyebrow}</p>
          <h1 className="mt-1 text-[32px] leading-10 text-navy">{title}</h1>
          <p className="mt-2 text-base text-body">{lead}</p>
          {children}
        </div>
      </section>
    </main>
  );
}

export const authInput = "w-full rounded-md border border-line bg-white px-4 py-3 text-base text-navy";
export const authLabel = "block text-[13px] font-medium text-navy";
export const authPrimary = "w-full rounded-md bg-action px-6 py-3 text-base font-semibold text-white hover:brightness-90 disabled:opacity-60";
export const authLink = "inline-flex min-h-11 items-center text-base font-semibold text-copper-ink underline underline-offset-4";
