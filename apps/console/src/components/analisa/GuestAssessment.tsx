import { AlertTriangle } from "lucide-react";
import { areaLabel, findQuestion, type GuestAssessment as Data } from "@aevia/core";
import { removeGuestAssessment } from "@/app/(app)/pengaturan/actions";
import { ActionForm, Submit } from "@/components/Ui";

/** Assessment yang diisi pasien sendiri tanpa login. Konteks awal, bukan diagnosis. */
export function GuestAssessment({ id, a }: { id: string; a: Data }) {
  return (
    <section aria-label="Assessment pasien" className="mt-4 rounded-md border border-line bg-ivory/60 p-4 text-[14px] text-body">
      {a.flagged && (
        <p role="alert" className="mb-3 flex items-start gap-2 font-semibold text-critical">
          <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> Tulisan pasien memuat tanda yang perlu perhatian segera. Mohon hubungi lebih dulu.
        </p>
      )}
      <p className="font-semibold text-navy">Assessment pasien</p>
      {a.result.goal && <p className="mt-1">Tujuan: {a.result.goal}</p>}
      <p className="mt-1">Dibahas lebih dulu: {a.result.priorities.map(areaLabel).join(", ")}</p>
      <details className="mt-2">
        <summary className="cursor-pointer font-semibold text-navy">Lihat semua jawaban</summary>
        <dl className="mt-2 space-y-2">
          {a.answers.map((x) => {
            const q = findQuestion(x.question_id);
            return q ? (
              <div key={x.question_id}>
                <dt className="text-[13px] text-slate">{q.text}</dt>
                <dd className="text-navy">{q.options.find((o) => o.value === x.value)?.label}</dd>
              </div>
            ) : null;
          })}
        </dl>
      </details>
      <p className="mt-2 text-[12px] text-slate">Diisi sendiri tanpa login; identitas belum terverifikasi. {a.result.disclaimer}</p>
      <ActionForm action={removeGuestAssessment} className="mt-2 space-y-2">
        <input type="hidden" name="id" value={id} />
        <Submit
          className="min-h-11 text-[13px] font-semibold text-critical underline underline-offset-4 disabled:opacity-60"
          confirm="Hapus jawaban dan hasil assessment pasien ini? Tidak bisa dikembalikan. Data pendaftarannya tetap ada."
        >
          Pasien mencabut persetujuan: hapus assessment
        </Submit>
      </ActionForm>
    </section>
  );
}
