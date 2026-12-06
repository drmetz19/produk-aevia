"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { INTAKE_CONCERNS, INTAKE_DURATIONS, INTAKE_GOALS, INTAKE_SOURCES, INTAKE_TREATMENTS } from "@aevia/core";
import { inputCls, labelCls } from "@/lib/ui-classes";
import { saveIntake, type IntakeState } from "../actions";

type Opt = { value: string; label: string };
const chipCls =
  "flex min-h-11 cursor-pointer select-none items-center rounded-md border border-line bg-white px-4 py-2 text-base font-medium text-navy transition active:scale-[0.98] has-[:checked]:border-action has-[:checked]:bg-action has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action";

function Group({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-line bg-white p-4">
      <legend className="sr-only">{legend}</legend>
      <p aria-hidden="true" className="text-base font-semibold text-navy">{legend}</p>
      {hint && <p className="mt-0.5 text-[13px] text-slate">{hint}</p>}
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

function Chips({ name, opts, multi, picked }: { name: string; opts: readonly Opt[]; multi?: boolean; picked: string[] }) {
  return opts.map((o) => (
    <label key={o.value} className={chipCls}>
      <input type={multi ? "checkbox" : "radio"} name={name} value={o.value} defaultChecked={picked.includes(o.value)} className="sr-only" />
      {o.label}
    </label>
  ));
}

function SaveBar() {
  const { pending } = useFormStatus();
  return (
    <div className="sticky bottom-0 -mx-4 border-t border-line bg-ivory/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0">
      <button type="submit" disabled={pending} className="w-full rounded-md bg-action px-6 py-4 text-lg font-semibold text-white hover:brightness-90 disabled:opacity-60 md:w-auto">
        {pending ? "Menyimpan…" : "Simpan pasien"}
      </button>
    </div>
  );
}

export function IntakeForm({ programs }: { programs: Opt[] }) {
  const [s, run] = useActionState<IntakeState, FormData>(saveIntake, {});
  const v = s.values ?? {};
  const pick = (k: string) => {
    const x = v[k];
    return Array.isArray(x) ? x : x ? [x] : [];
  };
  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  return (
    <form key={s.attempt ?? 0} action={run} className="mt-6 space-y-4" noValidate={false}>
      {s.error && (
        <div role="alert" className="rounded-md border border-critical bg-white px-4 py-3 text-base text-critical">
          <p>{s.error}</p>
          {s.problems && s.problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {s.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {s.existingId && (
            <Link href={`/pasien-baru?tersimpan=${s.existingId}`} className="mt-2 inline-block font-semibold text-action underline underline-offset-4">
              Buka data pasien yang sudah ada
            </Link>
          )}
        </div>
      )}

      <div className="space-y-4 rounded-lg border border-line bg-white p-4">
        <div>
          <label className={labelCls} htmlFor="f-name">Nama pasien</label>
          <input id="f-name" name="name" required minLength={2} maxLength={120} autoComplete="off" autoCapitalize="words" defaultValue={text("name")} className={`${inputCls} mt-1`} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-phone">Nomor WhatsApp</label>
          <input id="f-phone" name="phone" required type="tel" inputMode="tel" autoComplete="off" placeholder="0812 3456 7890" defaultValue={text("phone")} className={`${inputCls} mt-1`} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-email">Email <span className="font-normal text-slate">(opsional, dipakai pasien untuk masuk)</span></label>
          <input id="f-email" name="email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" defaultValue={text("email")} className={`${inputCls} mt-1`} />
        </div>
      </div>

      <Group legend="Datang dari">
        <Chips name="source" opts={INTAKE_SOURCES} picked={pick("source")} />
      </Group>
      <Group legend="Keluhan utama" hint="Boleh pilih lebih dari satu.">
        <Chips name="concerns" opts={INTAKE_CONCERNS} multi picked={pick("concerns")} />
      </Group>
      <Group legend="Sejak kapan">
        <Chips name="duration" opts={INTAKE_DURATIONS} picked={pick("duration")} />
      </Group>
      <Group legend="Seberapa mengganggu" hint="1 = sedikit, 10 = sangat mengganggu.">
        <div className="grid w-full grid-cols-5 gap-2">
          {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
            <label key={n} className={`${chipCls} justify-center px-0 font-semibold tabular-nums`}>
              <input type="radio" name="severity" value={n} defaultChecked={pick("severity").includes(n)} className="sr-only" />
              {n}
            </label>
          ))}
        </div>
      </Group>
      <Group legend="Perawatan sebelumnya" hint="Boleh pilih lebih dari satu.">
        <Chips name="treatments" opts={INTAKE_TREATMENTS} multi picked={pick("treatments")} />
      </Group>
      {programs.length > 0 && (
        <Group legend="Minat program">
          <Chips name="program_id" opts={[...programs, { value: "", label: "Belum tahu" }]} picked={pick("program_id")} />
        </Group>
      )}
      <Group legend="Target" hint="Boleh pilih lebih dari satu.">
        <Chips name="goals" opts={INTAKE_GOALS} multi picked={pick("goals")} />
      </Group>

      <div className="rounded-lg border border-line bg-white p-4">
        <label className={labelCls} htmlFor="f-notes">Catatan <span className="font-normal text-slate">(opsional)</span></label>
        <textarea id="f-notes" name="notes" rows={3} maxLength={2000} defaultValue={text("notes")} className={`${inputCls} mt-1`} />
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-white p-4 text-base text-navy has-[:checked]:border-action">
        <input type="checkbox" name="consent" value="1" required defaultChecked={pick("consent").includes("1")} className="mt-1 size-5 accent-action" />
        <span>Pasien setuju datanya dicatat oleh klinik untuk keperluan konsultasi.</span>
      </label>

      <SaveBar />
    </form>
  );
}
