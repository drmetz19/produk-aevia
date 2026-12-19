import type { Metadata } from "next";
import { AeviaMark, PoweredByAevia } from "@aevia/ui/logo";

export const metadata: Metadata = { title: { absolute: "Unggah hasil analisa — AEVIA" }, robots: { index: false, follow: false } };

/** Tautan unggah tidak dikenal: dijawab 404, dengan pesan yang sama ramahnya. */
export default function TautanTidakDikenal() {
  return (
    <main className="min-h-dvh bg-ivory px-4 py-8">
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex items-center gap-2">
          <AeviaMark size={30} decorative />
          <span className="text-[13px] font-semibold tracking-[0.2em] text-copper-ink">UNGGAH HASIL ANALISA</span>
        </div>
        <section role="alert" className="rounded-2xl bg-white p-6 text-center shadow-soft ring-1 ring-line">
          <h1 className="font-serif text-[26px] text-navy">Tautan tidak bisa dipakai</h1>
          <p className="mt-2 text-[15px] leading-6 text-body">Tautan unggah ini tidak dikenal atau sudah kedaluwarsa. Minta QR baru ke admin klinik.</p>
        </section>
        <div className="flex justify-center pt-2"><PoweredByAevia /></div>
      </div>
    </main>
  );
}
