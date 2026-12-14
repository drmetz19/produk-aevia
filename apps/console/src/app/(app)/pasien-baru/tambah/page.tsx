import Link from "next/link";
import { ClipboardList, FileText } from "lucide-react";
import { INTAKE_FORM_TYPES } from "@aevia/core";
import { requireStaff } from "@/lib/api";
import { PageHead } from "@/components/Ui";
import { IntakeForm } from "./IntakeForm";

export const metadata = { title: "Tambah pasien baru" };

/** Langkah 1: pilih jenis form. Simple form siap dipakai; template comprehensive tampil sebagai "segera". */
function FormPicker() {
  return (
    <ul className="mt-6 space-y-3">
      {INTAKE_FORM_TYPES.map((f) => {
        const Icon = f.kind === "simple" ? FileText : ClipboardList;
        const body = (
          <>
            <Icon aria-hidden="true" size={24} strokeWidth={1.75} className="mt-0.5 shrink-0 text-action" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-lg font-semibold text-navy">
                {f.label}
                {!f.ready && <span className="rounded-pill border border-line bg-sand px-2 py-0.5 text-[11px] font-semibold text-body">Segera</span>}
              </span>
              <span className="block text-[13px] text-slate">{f.ready ? f.hint : `${f.hint} Isinya sedang disiapkan dari template klinik.`}</span>
            </span>
          </>
        );
        return (
          <li key={f.key}>
            {f.ready ? (
              <Link href={`/pasien-baru/tambah?form=${f.key}`} className="flex min-h-16 items-start gap-3 rounded-lg border border-line bg-white p-4 hover:border-action">
                {body}
              </Link>
            ) : (
              <div aria-disabled="true" className="flex min-h-16 items-start gap-3 rounded-lg border border-dashed border-line bg-white p-4 opacity-70">
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default async function TambahPasien({ searchParams }: { searchParams: Promise<{ form?: string }> }) {
  await requireStaff(["clinic_admin", "professional"]);
  const { form } = await searchParams;
  const simple = form === "simple";
  return (
    <main className="mx-auto max-w-2xl px-4 pb-6 pt-6 md:px-8 md:py-10">
      <Link href={simple ? "/pasien-baru/tambah" : "/pasien-baru"} className="text-base font-medium text-action underline underline-offset-4">
        {simple ? "Ganti jenis form" : "Kembali ke daftar"}
      </Link>
      <div className="mt-3" />
      {simple ? (
        <>
          <PageHead eyebrow="Pasien baru · Simple form" title="Simple form" lead="Cukup nama lengkap dan nomor telepon. Keluhan, rekam medis, dan link boleh menyusul." />
          <IntakeForm />
        </>
      ) : (
        <PageHead eyebrow="Pasien baru" title="Pilih jenis form" lead="Simple form untuk pencatatan cepat. Template konsultasi menyusul." />
      )}
      {!simple && <FormPicker />}
    </main>
  );
}
