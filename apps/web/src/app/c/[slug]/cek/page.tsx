import { notFound, redirect } from "next/navigation";
import { guestQuestions } from "@aevia/core";
import { ClinicHeader } from "@/components/ClinicHeader";
import { SoviaHeader } from "@/components/SoviaHeader";
import { brandStyle, fetchClinic } from "@/lib/api";
import { fetchBranches } from "@/lib/session";
import { GuestAssessmentForm } from "./GuestAssessmentForm";

export const metadata = { title: "Assessment singkat" };

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ cabang?: string; via?: string }> };

/** Assessment tanpa login. Tautan per cabang: /c/<klinik>/cek?cabang=<slug>&via=qr */
export default async function Cek({ params, searchParams }: Props) {
  const { slug } = await params;
  const q = await searchParams;
  const clinic = await fetchClinic(slug);
  if (!clinic) notFound();
  const branches = await fetchBranches(slug);
  // Jawaban tamu menempel ke pendaftaran cabang; klinik tanpa cabang memakai alur dengan akun.
  if (!branches.length) redirect(`/c/${slug}/assessment`);
  return (
    <div style={brandStyle(clinic)} className="page-atmos min-h-screen">
      <ClinicHeader clinic={clinic} />
      <main className="mx-auto max-w-lg px-4 pb-14 pt-6 sm:pt-10">
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <SoviaHeader clinic={clinic} />
          <GuestAssessmentForm
            slug={clinic.slug}
            clinicName={clinic.name}
            questions={guestQuestions}
            branches={branches}
            initialBranch={branches.find((b) => b.slug === q.cabang)?.slug}
            source={q.via === "qr" ? "qr" : "form"}
          />
        </div>
        <p className="py-4 text-center text-[13px] font-medium text-body">Hasil assessment bukan diagnosis. {clinic.assistant_name} adalah AI.</p>
      </main>
    </div>
  );
}
