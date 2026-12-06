"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, MapPin, MessageCircle, Video } from "lucide-react";
import { PREFERRED_TIMES, PREFERRED_TIME_LABELS, QUICK_SERVICES, QUICK_SERVICE_LABELS, type PublicBranch } from "@aevia/core";
import { SubmitButton } from "@/components/SubmitButton";
import { submitQuickForm, type QuickFormState } from "./actions";

const label = "block text-[13px] font-semibold text-navy";
const primary = "w-full rounded-md bg-action px-6 py-3.5 text-base font-semibold text-white transition active:scale-[0.98] disabled:cursor-wait disabled:opacity-70";

function waLink(b: PublicBranch, ticket: string, name: string) {
  if (!b.whatsapp) return null;
  const text = `Halo ${b.name}, saya ${name}. Saya sudah isi Form Cepat (tiket ${ticket}).`;
  return `https://wa.me/${b.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

export function QuickForm({ slug, branches, initialBranch, source, utm }: { slug: string; branches: PublicBranch[]; initialBranch?: string; source: "form" | "qr"; utm: Record<string, string> }) {
  const [state, action] = useActionState<QuickFormState, FormData>(submitQuickForm, {});
  const v = state.values ?? {};
  const [branch, setBranch] = useState(v.branch ?? initialBranch ?? (branches.length === 1 ? branches[0]!.slug : ""));
  const today = new Date().toISOString().slice(0, 10);

  if (state.done) {
    const { ticket, branch: b, name } = state.done;
    const wa = waLink(b, ticket, name);
    return (
      <div role="status" className="space-y-4 text-center">
        <span aria-hidden="true" className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sand text-copper-ink">
          <CheckCircle2 size={26} strokeWidth={1.75} />
        </span>
        <h2 className="text-xl font-bold text-navy">Terima kasih, {name.split(" ")[0]}.</h2>
        <p className="text-base text-body">
          Pendaftaran Anda di <strong className="text-navy">{b.name}</strong> sudah kami terima. Tim kami akan menghubungi Anda lewat WhatsApp untuk mengatur jadwal.
        </p>
        <p className="rounded-md border border-line bg-ivory px-4 py-3 text-base text-navy">
          Nomor tiket: <span className="font-mono font-bold tracking-wider">{ticket}</span>
        </p>
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={`${primary} inline-flex items-center justify-center gap-2`}>
            <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" /> Chat {b.name} sekarang
          </a>
        )}
        <a href={`/c/${slug}/assessment`} className="block text-[14px] font-semibold text-navy underline underline-offset-4">
          Sambil menunggu, isi assessment singkat bersama asisten kami
        </a>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-5" noValidate={false}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="source" value={source} />
      {Object.entries(utm).map(([k, val]) => (
        <input key={k} type="hidden" name={k} value={val} />
      ))}
      {/* honeypot anti-bot: disembunyikan dari pengguna & pembaca layar */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Situs web
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className={label}>Pilih cabang</legend>
        <div className="grid gap-2">
          {branches.map((b) => {
            const Icon = b.kind === "online" ? Video : MapPin;
            const on = branch === b.slug;
            return (
              <label key={b.slug} className={`flex cursor-pointer items-start gap-3 rounded-md border px-4 py-3 transition ${on ? "border-action bg-sand" : "border-line bg-surface hover:bg-ivory"}`}>
                <input type="radio" name="branch" value={b.slug} required checked={on} onChange={() => setBranch(b.slug)} className="mt-1 accent-[var(--brand-primary-action,#0B1F3A)]" />
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-copper-ink" />
                <span>
                  <span className="block text-base font-semibold text-navy">{b.name}</span>
                  <span className="block text-[13px] text-slate">{b.kind === "online" ? "Konsultasi online dari rumah" : (b.address ? `Kunjungan langsung · ${b.address}` : "Kunjungan langsung ke klinik")}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-2">
        <label htmlFor="name" className={label}>Nama lengkap</label>
        <input id="name" name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={v.name} className="field" />
      </div>
      <div className="space-y-2">
        <label htmlFor="phone" className={label}>Nomor WhatsApp</label>
        <input id="phone" name="phone" type="tel" inputMode="tel" required autoComplete="tel" placeholder="0812 3456 7890" defaultValue={v.phone} className="field" />
      </div>
      <div className="space-y-2">
        <label htmlFor="service" className={label}>Layanan yang diminati</label>
        <select id="service" name="service" required defaultValue={v.service ?? ""} className="field">
          <option value="" disabled>Pilih layanan</option>
          {QUICK_SERVICES.map((s) => (
            <option key={s} value={s}>{QUICK_SERVICE_LABELS[s]}</option>
          ))}
        </select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="preferred_date" className={label}>Tanggal yang diinginkan <span className="font-normal text-slate">(opsional)</span></label>
          <input id="preferred_date" name="preferred_date" type="date" min={today} defaultValue={v.preferred_date} className="field" />
        </div>
        <div className="space-y-2">
          <label htmlFor="preferred_time" className={label}>Waktu <span className="font-normal text-slate">(opsional)</span></label>
          <select id="preferred_time" name="preferred_time" defaultValue={v.preferred_time ?? ""} className="field">
            <option value="">Bebas</option>
            {PREFERRED_TIMES.map((t) => (
              <option key={t} value={t}>{PREFERRED_TIME_LABELS[t]}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="complaint" className={label}>Ceritakan singkat kebutuhan Anda <span className="font-normal text-slate">(opsional)</span></label>
        <textarea id="complaint" name="complaint" rows={3} maxLength={1000} defaultValue={v.complaint} className="field" />
      </div>
      <div className="space-y-2">
        <label htmlFor="email" className={label}>Email <span className="font-normal text-slate">(opsional)</span></label>
        <input id="email" name="email" type="email" autoComplete="email" placeholder="nama@email.com" defaultValue={v.email} className="field" />
      </div>
      <label className="flex items-start gap-3 text-[14px] text-body">
        <input type="checkbox" name="consent_contact" required className="mt-1 accent-[var(--brand-primary-action,#0B1F3A)]" />
        <span>Saya bersedia dihubungi tim klinik melalui WhatsApp untuk pengaturan jadwal.</span>
      </label>
      {state.error && (
        <p role="alert" className="text-base text-critical">{state.error}</p>
      )}
      <SubmitButton className={primary} pendingLabel="Mengirim…">Kirim pendaftaran</SubmitButton>
    </form>
  );
}
