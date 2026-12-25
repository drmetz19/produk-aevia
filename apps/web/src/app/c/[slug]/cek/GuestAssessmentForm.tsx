"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, MessageCircle } from "lucide-react";
import { areaLabel, type PublicBranch, type Question } from "@aevia/core";
import { SubmitButton } from "@/components/SubmitButton";
import { submitGuestAssessment, type GuestFormState } from "../daftar/actions";

/** Jeda minimum antarjawaban: ketukan ganda tidak boleh ikut menjawab pertanyaan berikutnya yang muncul di posisi sama. */
const TAP_GAP_MS = 400;
const label = "block text-[13px] font-semibold text-navy";
const primary = "inline-flex w-full items-center justify-center gap-2 rounded-md bg-action px-6 py-3.5 text-base font-semibold text-white transition active:scale-[0.98]";

type Props = { slug: string; clinicName: string; questions: Question[]; branches: PublicBranch[]; initialBranch?: string; source: "form" | "qr" };

export function GuestAssessmentForm({ slug, clinicName, questions, branches, initialBranch, source }: Props) {
  const [state, action] = useActionState<GuestFormState, FormData>(submitGuestAssessment, {});
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const done = Boolean(state.done);
  const lastTap = useRef(-Infinity);
  // Pindah langkah: fokus ke judul baru (pembaca layar & keyboard), bukan ke tombol yang sudah hilang.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step, done]);

  if (state.done) return <Result done={state.done} slug={slug} heading={heading} />;

  const q = questions[step];
  const back = step > 0 && (
    <button type="button" onClick={() => setStep(step - 1)} className="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-navy">
      <ArrowLeft size={18} aria-hidden="true" /> Kembali
    </button>
  );
  return (
    <div className="p-4 sm:p-6">
      <div className="flex justify-between text-[13px] font-medium text-body">
        <span>{q ? `Pertanyaan ${step + 1} dari ${questions.length}` : "Langkah terakhir"}</span>
        <span>Tanpa akun, sekitar 2 menit</span>
      </div>
      <div role="progressbar" aria-label="Kemajuan assessment" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={step} className="mt-2 h-2 overflow-hidden rounded-pill bg-sand">
        <div className="progress-glow h-full rounded-pill transition-[width]" style={{ width: `${(step / questions.length) * 100}%` }} />
      </div>
      {q ? (
        <section className="mt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-copper-ink">{areaLabel(q.area)}</p>
          <h1 ref={heading} tabIndex={-1} className="mt-1 text-xl font-semibold leading-7 text-navy outline-none">{q.text}</h1>
          <div key={q.id} className="mt-4 grid gap-2">
            {q.options.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={answers[q.id] === o.value}
                onClick={(e) => {
                  if (e.timeStamp - lastTap.current < TAP_GAP_MS) return;
                  lastTap.current = e.timeStamp;
                  setAnswers({ ...answers, [q.id]: o.value });
                  setStep(step + 1);
                }}
                className="min-h-12 rounded-md border border-line bg-surface px-4 py-3.5 text-left text-base font-medium text-navy transition hover:border-navy/40 active:scale-[0.99] aria-pressed:border-navy aria-pressed:bg-sand"
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="mt-3">{back}</div>
        </section>
      ) : (
        <form action={action} className="relative mt-6 space-y-5">
          <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold leading-7 text-navy outline-none">Hasil Anda siap. Untuk siapa hasil ini?</h1>
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="source" value={source} />
          {questions.map((x) => <input key={x.id} type="hidden" name={`q:${x.id}`} value={answers[x.id] ?? ""} />)}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>Situs web<input name="website" tabIndex={-1} autoComplete="off" /></label>
          </div>
          <div className="space-y-2">
            <label htmlFor="name" className={label}>Nama</label>
            <input id="name" name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={state.values?.name} className="field" />
          </div>
          <div className="space-y-2">
            <label htmlFor="phone" className={label}>Nomor WhatsApp</label>
            <input id="phone" name="phone" type="tel" inputMode="tel" required autoComplete="tel" placeholder="0812 3456 7890" defaultValue={state.values?.phone} className="field" />
          </div>
          {initialBranch || branches.length === 1 ? (
            <input type="hidden" name="branch" value={initialBranch ?? branches[0]!.slug} />
          ) : (
            <div className="space-y-2">
              <label htmlFor="branch" className={label}>Cabang</label>
              <select key={state.values?.branch} id="branch" name="branch" required defaultValue={state.values?.branch ?? ""} className="field">
                <option value="" disabled>Pilih cabang</option>
                {branches.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
              </select>
            </div>
          )}
          <div className="space-y-2">
            <label htmlFor="complaint" className={label}>Keluhan utama <span className="font-normal text-slate">(boleh kosong)</span></label>
            <textarea id="complaint" name="complaint" rows={2} maxLength={1000} defaultValue={state.values?.complaint} className="field" />
          </div>
          <label className="flex items-start gap-3 text-[14px] text-body">
            <input type="checkbox" name="consent" required className="mt-1 size-5 shrink-0 accent-[var(--brand-primary-action,#0B1F3A)]" />
            <span>
              Saya setuju jawaban dan hasil ini dilihat tim {clinicName}, dan saya boleh dihubungi lewat WhatsApp. Persetujuan bisa dicabut dengan menghubungi klinik.{" "}
              <Link href={`/c/${slug}/syarat`} target="_blank" className="underline underline-offset-4">Syarat &amp; ketentuan</Link>
            </span>
          </label>
          {state.error && <p role="alert" className="text-base text-critical">{state.error}</p>}
          <SubmitButton className={primary} pendingLabel="Menyiapkan hasil…">Lihat hasil</SubmitButton>
          {back}
        </form>
      )}
    </div>
  );
}

function Result({ done, slug, heading }: { done: NonNullable<GuestFormState["done"]>; slug: string; heading: React.RefObject<HTMLHeadingElement | null> }) {
  const { result: r, branch, ticket, name } = done;
  const wa = branch.whatsapp && `https://wa.me/${branch.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Halo ${branch.name}, saya ${name}. Saya sudah isi assessment (tiket ${ticket}).`)}`;
  return (
    <div className="space-y-5 p-4 sm:p-6">
      {done.emergency_message && (
        <div role="alert" className="flex gap-3 rounded-lg border border-critical p-4 text-base text-navy">
          <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0 text-critical" size={22} />
          <p>{done.emergency_message}</p>
        </div>
      )}
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold leading-8 text-navy outline-none">Gambaran awal kondisi Anda</h1>
      {r && (
        <>
          <div className="rounded-lg bg-deep p-5 text-white">
            <h2 className="text-lg font-semibold">Tiga area yang layak dibahas lebih dulu</h2>
            <ol className="mt-3 list-inside list-decimal space-y-1 text-base">
              {r.priorities.map((p) => <li key={p}>{areaLabel(p)}</li>)}
            </ol>
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {r.areas.map((a) => (
              <li key={a.area} className="flex items-center justify-between gap-3 px-4 py-3 text-base">
                <span className="font-semibold text-navy">{a.label}</span>
                <span className="text-right text-[14px] text-body">{a.level_label}</span>
              </li>
            ))}
          </ul>
          <p className="text-[14px] text-body">{r.disclaimer} Hasil ini menjadi bekal awal sebelum konsultasi.</p>
        </>
      )}
      <p className="text-base text-body">
        Hasil sudah diterima <strong className="text-navy">{branch.name}</strong>. Nomor tiket: <span className="font-mono font-bold text-navy">{ticket}</span>. Simpan layar ini bila perlu; tim klinik akan menghubungi Anda lewat WhatsApp.
      </p>
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer" className={primary}>
          <MessageCircle size={18} aria-hidden="true" /> Chat klinik sekarang
        </a>
      )}
      <Link href={`/c/${slug}`} className="block text-center text-[15px] font-semibold text-navy underline underline-offset-4">Kembali ke halaman klinik</Link>
    </div>
  );
}
