import Link from "next/link";
import { programListSchema } from "@aevia/core";
import { API_URL, requireStaff } from "@/lib/api";
import { PageHead } from "@/components/Ui";
import { IntakeForm } from "./IntakeForm";

export const metadata = { title: "Tambah pasien baru" };

export default async function TambahPasien() {
  const me = await requireStaff(["clinic_admin", "professional"]);
  let programs: { value: string; label: string }[] = [];
  if (me.clinic_slug) {
    const res = await fetch(`${API_URL}/v1/clinics/${encodeURIComponent(me.clinic_slug)}/programs`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) programs = programListSchema.parse(await res.json()).programs.map((p) => ({ value: p.id, label: p.name }));
  }
  return (
    <main className="mx-auto max-w-2xl px-4 pb-6 pt-6 md:px-8 md:py-10">
      <Link href="/pasien-baru" className="text-base font-medium text-action underline underline-offset-4">Kembali ke daftar</Link>
      <div className="mt-3" />
      <PageHead eyebrow="Pasien baru" title="Form pasien baru" lead="Isi saat pasien datang atau chat. Sebagian besar cukup tap." />
      <IntakeForm programs={programs} />
    </main>
  );
}
