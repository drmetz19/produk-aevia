import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AeviaLogo } from "@aevia/ui/logo";
import { fetchClinic } from "@/lib/api";

export const metadata: Metadata = { title: { absolute: "AEVIA — Pendampingan kesehatan dari klinik Anda" } };

/** Slug klinik bawaan untuk alamat utama, dari var Worker `DEFAULT_CLINIC_SLUG` (kosong = tidak ada). */
async function defaultClinicSlug(): Promise<string | null> {
  const slug = (process.env.DEFAULT_CLINIC_SLUG ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{2,48}$/.test(slug)) return null;
  // Gagal menghubungi API diperlakukan seperti klinik tidak ada: tampilkan beranda netral.
  const clinic = await fetchClinic(slug).catch(() => null);
  return clinic ? slug : null;
}

export default async function Home() {
  // Var dibaca saat permintaan (runtime Worker), bukan saat build.
  await connection();
  const slug = await defaultClinicSlug();
  if (slug) redirect(`/c/${slug}`);

  return (
    <div className="page-atmos flex min-h-screen flex-col">
      <header className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
        <AeviaLogo size={36} sub={null} />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 pb-24 text-center">
        <p className="inline-flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-copper-ink">
          <span aria-hidden="true" className="h-px w-8 bg-copper" />
          Guidance for Better Aging.
          <span aria-hidden="true" className="h-px w-8 bg-copper" />
        </p>
        <h1 className="mt-4 text-[30px] leading-[1.15] text-navy sm:text-4xl">Pendampingan kesehatan dari klinik Anda</h1>
        <p className="mt-4 text-body">
          AEVIA dipakai klinik untuk mendampingi pasiennya: assessment, konsultasi, rencana personal, dan hasil analisa.
        </p>
        <p className="mt-3 text-body">
          Untuk memulai, buka tautan atau pindai QR yang Anda terima dari klinik Anda. Bila belum punya, hubungi klinik tempat Anda
          berobat.
        </p>
      </main>
    </div>
  );
}
