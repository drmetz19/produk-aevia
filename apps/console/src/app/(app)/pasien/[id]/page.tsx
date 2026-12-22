import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EyeOff, Ticket } from "lucide-react";
import { PROGRESS_EMPTY, SKIN_CONDITION_LABEL, areaLabel, assignableStaffSchema, intakeLines, intakeLinks, patientDetailSchema, progressSchema, resultSchema, staffContactSchema } from "@aevia/core";
import { ProgressCard } from "@aevia/ui/progress";
import { z } from "zod";
import { fmtDate, requireStaff, staffFetch, wibLocal } from "@/lib/api";
import { EditConsultationDialog } from "@/components/konsul/EditConsultationDialog";
import { AcceptDialog } from "./AcceptDialog";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ info?: string; tab?: string }> };
const statusLabel = { submitted: "Menunggu ditinjau", accepted: "Diterima", declined: "Ditolak" } as const;

export default async function Pasien({ params, searchParams }: Props) {
  const { id } = await params;
  const { info, tab } = await searchParams;
  const me = await requireStaff();
  if (me.role === "aevia_admin") redirect("/beranda");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const res = await staffFetch(`/v1/staff/patients/${id}`);
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`API pasien gagal (${res.status})`);
  const d = patientDetailSchema.parse(await res.json());
  const showProgress = tab === "progres";
  const pRes = showProgress ? await staffFetch(`/v1/staff/patients/${id}/progress`) : null;
  const prog = pRes?.ok
    ? z.object({ progress_visible: z.boolean(), hidden_reason: z.string().nullable(), progress: progressSchema.nullable() }).parse(await pRes.json())
    : null;
  const result = d.assessment ? resultSchema.safeParse(d.assessment.result) : null;
  // Intake dari Form Pasien Baru (admin), bila kontak tertaut lewat email yang sama.
  const iRes = showProgress ? null : await staffFetch(`/v1/staff/patients/${id}/intake`);
  const iParsed = iRes?.ok ? z.object({ contact: staffContactSchema.nullable() }).safeParse(await iRes.json()) : null;
  const intake = iParsed?.success ? iParsed.data.contact : null;
  // Pilihan "Staf yang ditugaskan" (profesional aktif), hanya bila ada permintaan untuk diterima/diubah.
  const needStaff = !showProgress && d.requests.some((r) => r.status === "submitted" || r.consultation);
  const sRes = needStaff ? await staffFetch("/v1/staff/assignable-staff") : null;
  const sParsed = sRes?.ok ? assignableStaffSchema.safeParse(await sRes.json()) : null;
  const assignable = sParsed?.success ? sParsed.data.staff.map((x) => ({ id: x.id, name: x.name })) : [];
  const OPEN = new Set(["scheduled", "no_show"]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 md:px-8">
      <Link href="/antrean" className="text-base font-semibold text-navy underline underline-offset-4">← Antrean</Link>
      <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-copper-ink">Pasien</p>
      <h1 className="mt-1 break-all text-2xl leading-8 text-navy sm:text-4xl sm:leading-[44px]">{d.patient.email}</h1>
      <p className="mt-1 text-base text-body">Terdaftar {fmtDate(d.patient.created_at)}</p>
      {info === "diterima" && (
        <p role="status" className="mt-4 rounded-md bg-sand px-4 py-3 text-base text-navy">Selesai. Konsultasi sudah dijadwalkan dan pasien dapat melihatnya.</p>
      )}
      {info === "diubah" && (
        <p role="status" className="mt-4 rounded-md bg-sand px-4 py-3 text-base text-navy">Selesai. Perubahan konsultasi tersimpan.</p>
      )}

      <nav aria-label="Bagian pasien" className="mt-6 flex gap-2">
        {([["ringkasan", "Ringkasan"], ["progres", "Progres"]] as const).map(([k, l]) => (
          <Link key={k} href={`/pasien/${id}${k === "progres" ? "?tab=progres" : ""}`} aria-current={(showProgress ? "progres" : "ringkasan") === k ? "page" : undefined}
            className={`rounded-md px-5 py-2 text-base font-semibold ${(showProgress ? "progres" : "ringkasan") === k ? "bg-action text-white" : "border border-line bg-white text-navy"}`}>
            {l}
          </Link>
        ))}
      </nav>

      {showProgress && (
        <section aria-labelledby="pg" className="mt-6">
          <h2 id="pg" className="sr-only">Progres pasien</h2>
          {!prog ? (
            <p className="text-base text-body">Data progres belum dapat dimuat. Silakan coba lagi.</p>
          ) : !prog.progress_visible ? (
            <p className="flex gap-2 rounded-lg border border-line bg-white p-4 md:p-6 text-base text-body"><EyeOff aria-hidden="true" size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />{prog.hidden_reason}</p>
          ) : prog.progress && prog.progress.checkin_count > 0 ? (
            <>
              <p className="mb-4 text-base text-body">{prog.progress.checkin_count} check-in · terakhir {fmtDate(prog.progress.last_checkin_at!)}{prog.progress.general ? " · metrik umum (belum ada rencana ditandatangani)" : ""}</p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{prog.progress.metrics.map((m) => <ProgressCard key={m.key} metric={m} />)}</div>
            </>
          ) : (
            <p className="rounded-lg border border-line bg-white p-4 md:p-6 text-base text-body">{PROGRESS_EMPTY}</p>
          )}
        </section>
      )}

      {!showProgress && <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
        {intake?.intake && (
          <section aria-labelledby="in" className="rounded-lg border border-line bg-white p-4 md:p-6">
            <h2 id="in" className="text-xl font-semibold leading-7 text-navy">Catatan awal dari admin</h2>
            <p className="mt-1 text-[13px] font-medium text-body">
              {intake.intake.recorded_by ? `Dicatat ${intake.intake.recorded_by}` : "Dicatat staf klinik"}
              {intake.intake.recorded_at ? ` · ${fmtDate(intake.intake.recorded_at)}` : ""} · {intake.source_label}
            </p>
            <dl className="mt-3 space-y-2 text-base">
              {intakeLines(intake.intake).map((l) => (
                <div key={l.label}>
                  <dt className="text-[13px] font-semibold text-navy">{l.label}</dt>
                  <dd className="text-body">{l.value}</dd>
                </div>
              ))}
            </dl>
            {intakeLinks(intake.intake).length > 0 && (
              <div className="mt-3">
                <p className="text-[13px] font-semibold text-navy">Link hasil pemeriksaan</p>
                <ul className="mt-1 space-y-1">
                  {intakeLinks(intake.intake).map((l) => (
                    <li key={l.url}>
                      <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-base font-medium text-action underline underline-offset-4">
                        {l.url.replace(/^https?:\/\//, "")}
                      </a>
                      {l.source === "qr" && <span className="text-[13px] text-slate"> (dari QR)</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {intake.notes && <p className="mt-3 text-base text-body">{intake.notes}</p>}
          </section>
        )}
        <section aria-labelledby="as" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="as" className="text-xl font-semibold leading-7 text-navy">Assessment</h2>
          {!d.assessment_visible ? (
            <p className="mt-3 flex gap-2 text-base text-body">
              <EyeOff aria-hidden="true" size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />
              {d.hidden_reason}
            </p>
          ) : result?.success ? (
            <>
              {d.assessment?.flagged && (
                <p role="alert" className="mt-3 text-base font-semibold text-critical">Pasien menuliskan tanda yang perlu perhatian segera.</p>
              )}
              <ul className="mt-3 space-y-2">
                {result.data.areas.map((a) => (
                  <li key={a.area} className="flex items-center justify-between gap-3 text-base text-navy">
                    <span>{a.label}</span>
                    <span className="font-semibold">{a.level_label}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-base text-body">
                Prioritas: {result.data.priorities.map(areaLabel).join(", ")}. {result.data.disclaimer}
              </p>
            </>
          ) : (
            <p className="mt-3 text-base text-body">Pasien belum menyelesaikan assessment.</p>
          )}
        </section>

        <section aria-labelledby="bc" className="rounded-lg border border-line bg-white p-4 md:p-6">
          <h2 id="bc" className="text-xl font-semibold leading-7 text-navy">Beauty Code snapshot</h2>
          {!d.external_context.consent_active ? (
            <p className="mt-3 flex gap-2 text-base text-body"><EyeOff aria-hidden="true" size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />Pasien belum memberi persetujuan untuk membagikan konteks dari aplikasi lain, jadi data ini disembunyikan.</p>
          ) : !d.external_context.beautycode ? (
            <p className="mt-3 text-base text-body">Belum ada catatan Beauty Code untuk pasien ini.</p>
          ) : (
            <>
              <p className="mt-1 text-[13px] font-medium text-body">Dicatat {fmtDate(d.external_context.beautycode.recorded_at)}</p>
              <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {(() => {
                  const b = d.external_context.beautycode!;
                  const num = (v: number | null | undefined, unit = "") => (v === null || v === undefined ? "-" : `${String(v).replace(".", ",")}${unit}`);
                  const items: { label: string; value: string }[] = [
                    ...(b.skin_condition ? [{ label: "Kondisi kulit", value: SKIN_CONDITION_LABEL[b.skin_condition] ?? b.skin_condition }] : []),
                    ...(b.skin_barrier !== null ? [{ label: "Skin barrier", value: num(b.skin_barrier) }] : []),
                    { label: "Tidur (jam)", value: num(b.sleep_hours) },
                    ...(b.energy !== null ? [{ label: "Energi", value: num(b.energy, "/10") }] : []),
                    ...(b.stress !== null ? [{ label: "Stres", value: num(b.stress, "/10") }] : []),
                    ...(b.water_liters !== null ? [{ label: "Air (liter)", value: num(b.water_liters) }] : []),
                    ...(b.activity_minutes !== null ? [{ label: "Aktivitas (menit)", value: num(b.activity_minutes) }] : []),
                  ];
                  return items.map((i) => (
                    <div key={i.label} className="min-w-0">
                      <dt className="text-[13px] font-medium text-body">{i.label}</dt>
                      <dd className="font-bold text-2xl text-navy [overflow-wrap:anywhere] sm:text-3xl">{i.value}</dd>
                    </div>
                  ));
                })()}
                {d.external_context.beautycode.diet_triggers.length > 0 && (
                  <div className="col-span-2 sm:col-span-4">
                    <dt className="text-[13px] font-medium text-body">Pemicu makanan</dt>
                    <dd className="mt-1 flex flex-wrap gap-2">
                      {d.external_context.beautycode.diet_triggers.map((t) => <span key={t} className="rounded-pill border border-line px-3 py-1 text-base text-navy">{t}</span>)}
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}
        </section>
        </div>
        <div className="lg:col-span-7">
        <section aria-labelledby="rq" className="space-y-4">
          <h2 id="rq" className="text-xl font-semibold leading-7 text-navy">Permintaan konsultasi</h2>
          {d.requests.length === 0 && <p className="text-base text-body">Belum ada permintaan.</p>}
          {d.requests.map((r) => (
            <article key={r.id} className="rounded-lg border border-line bg-white p-4 md:p-6">
              <p className="text-[13px] font-medium text-body">{fmtDate(r.created_at)} · {statusLabel[r.status]}</p>
              <h3 className="mt-1 text-xl font-semibold leading-7 text-navy">{r.program_name}</h3>
              {r.voucher_code && <p><span className="mt-1 inline-flex items-center gap-1 rounded-md border border-line bg-sand px-2 py-0.5 font-mono text-[13px] font-semibold text-navy" title="Kode voucher yang dipakai"><Ticket aria-hidden="true" size={13} strokeWidth={1.75} />{r.voucher_code}</span></p>}
              {r.prep ? (
                <dl className="mt-3 space-y-3 text-base text-navy">
                  <div><dt className="text-[13px] font-medium text-body">Tujuan</dt><dd>{r.prep.tujuan || "-"}</dd></div>
                  <div><dt className="text-[13px] font-medium text-body">Keluhan</dt><dd>{r.prep.keluhan || "-"}</dd></div>
                  <div>
                    <dt className="text-[13px] font-medium text-body">Pertanyaan untuk profesional</dt>
                    <dd>{r.prep.pertanyaan.length ? <ul className="list-inside list-disc">{r.prep.pertanyaan.map((q) => <li key={q}>{q}</li>)}</ul> : "-"}</dd>
                  </div>
                  <div><dt className="text-[13px] font-medium text-body">Konteks assessment</dt><dd>{r.prep.konteks_assessment || "-"}</dd></div>
                </dl>
              ) : (
                <p className="mt-3 flex gap-2 text-base text-body"><EyeOff aria-hidden="true" size={20} strokeWidth={1.5} className="mt-0.5 shrink-0" />Isi persiapan disembunyikan karena persetujuan assessment tidak aktif.</p>
              )}
              {r.consultation && (
                <>
                  <p className="mt-3 text-base text-navy">
                    Terjadwal {fmtDate(r.consultation.scheduled_at)} ·{" "}
                    <Link href={`/konsultasi/${r.consultation.id}`} className="font-semibold underline underline-offset-4">Buka catatan konsultasi</Link> ·{" "}
                    <a href={r.consultation.meeting_url} rel="noopener noreferrer" className="font-semibold underline underline-offset-4">Tautan pertemuan</a>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <p className="text-base text-navy">
                      <span className="text-[13px] font-medium text-body">Staf yang ditugaskan: </span>
                      <span className="font-semibold">{r.consultation.professional?.name ?? "Belum ada"}</span>
                    </p>
                    {OPEN.has(r.consultation.status) && (me.role === "clinic_admin" || me.id === r.consultation.professional?.id) && (
                      <EditConsultationDialog
                        consultationId={r.consultation.id}
                        back={`/pasien/${d.patient.id}`}
                        staff={assignable}
                        professional={r.consultation.professional}
                        scheduledLocal={wibLocal(r.consultation.scheduled_at)}
                        meetingUrl={r.consultation.meeting_url}
                      />
                    )}
                  </div>
                </>
              )}
              {r.status === "submitted" && <div className="mt-4"><AcceptDialog requestId={r.id} patientId={d.patient.id} staff={assignable} meId={me.id} /></div>}
            </article>
          ))}
        </section>

        </div>
      </div>}
    </main>
  );
}
