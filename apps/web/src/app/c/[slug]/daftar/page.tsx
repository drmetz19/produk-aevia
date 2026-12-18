import { notFound } from "next/navigation";
import Link from "next/link";
import { ClipboardList, ShieldCheck } from "lucide-react";
import { publicBranchListSchema, type PublicBranch } from "@aevia/core";
import { ClinicHeader } from "@/components/ClinicHeader";
import { PageIntro } from "@/components/PageIntro";
import { brandStyle, fetchClinic } from "@/lib/api";
import { API_URL } from "@/lib/session";
import { QuickForm } from "./QuickForm";

export const metadata = { title: "Form Cepat" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ cabang?: string; via?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string }>;
};

async function fetchBranches(slug: string): Promise<PublicBranch[]> {
  const res = await fetch(`${API_URL}/v1/clinics/${encodeURIComponent(slug)}/branches`, { cache: "no-store" });
  if (!res.ok) return [];
  return publicBranchListSchema.parse(await res.json()).branches;
}

/**
 * Form Cepat: pendaftaran singkat tanpa login, per cabang.
 * Tautan per cabang (untuk QR di meja resepsionis/brosur): /c/<klinik>/daftar?cabang=<slug>&via=qr
 */
export default async function Daftar({ params, searchParams }: Props) {
  const { slug } = await params;
  const q = await searchParams;
  const clinic = await fetchClinic(slug);
  if (!clinic) notFound();
  const branches = await fetchBranches(slug);
  const initial = branches.find((b) => b.slug === q.cabang)?.slug;
  const utm = Object.fromEntries(Object.entries({ utm_source: q.utm_source, utm_medium: q.utm_medium, utm_campaign: q.utm_campaign }).filter(([, v]) => v).map(([k, v]) => [k, String(v).slice(0, 200)]));
  return (
    <div style={brandStyle(clinic)} className="page-atmos min-h-screen">
      <ClinicHeader clinic={clinic} />
      <main className="mx-auto max-w-lg px-4 pb-14 pt-8 sm:pt-12">
        <PageIntro eyebrow="Form Cepat" title={`Daftar di ${clinic.name}`}>
          <p>Isi sekitar 1 menit, tanpa membuat akun. Tim kami menghubungi Anda lewat WhatsApp untuk jadwal.</p>
        </PageIntro>
        <div style={{ "--d": 3 } as React.CSSProperties} className="reveal relative mt-6 rounded-lg border border-line bg-surface p-4 sm:p-6">
          <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-md bg-sand text-copper-ink">
            <ClipboardList size={20} strokeWidth={1.75} />
          </span>
          {branches.length ? (
            <QuickForm slug={clinic.slug} branches={branches} initialBranch={initial} source={q.via === "qr" ? "qr" : "form"} utm={utm} />
          ) : (
            <p className="text-base text-body">Pendaftaran cepat belum tersedia untuk klinik ini. Silakan hubungi klinik secara langsung.</p>
          )}
        </div>
        <p className="mt-6 flex items-start justify-center gap-2 text-center text-[13px] font-medium text-slate">
          <ShieldCheck aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span>
            Data Anda hanya dipakai tim klinik untuk menghubungi Anda. Lihat{" "}
            <Link href={`/c/${clinic.slug}/syarat`} className="underline underline-offset-4">syarat &amp; ketentuan</Link>.
          </span>
        </p>
      </main>
    </div>
  );
}
