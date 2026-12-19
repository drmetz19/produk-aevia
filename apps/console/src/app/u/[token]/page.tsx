import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicUploadInfoSchema } from "@aevia/core";
import { AeviaMark, PoweredByAevia } from "@aevia/ui/logo";
import { API_URL } from "@/lib/api";
import { PhoneUploader } from "./PhoneUploader";

export const metadata: Metadata = { title: { absolute: "Unggah hasil analisa — AEVIA" }, robots: { index: false, follow: false } };

/** Halaman publik dari QR: unggah foto hasil analisa ke satu pendaftaran tanpa login. */
export default async function UnggahDariHp({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{20,64}$/.test(token);
  const res = valid ? await fetch(`${API_URL}/v1/upload-links/${token}`, { cache: "no-store" }).catch(() => null) : null;
  // Tautan salah format atau tidak dikenal: status 404 sungguhan (halaman ramahnya ada di not-found.tsx).
  if (!valid || res?.status === 404) notFound();
  const info = res?.ok ? publicUploadInfoSchema.parse(await res.json()) : null;
  const err = !info ? ((await res?.json().catch(() => ({}))) as { message?: string } | undefined)?.message : undefined;
  return (
    <main className="min-h-dvh bg-ivory px-4 py-8">
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex items-center gap-2">
          <AeviaMark size={30} decorative />
          <span className="text-[13px] font-semibold tracking-[0.2em] text-copper-ink">UNGGAH HASIL ANALISA</span>
        </div>
        {info ? (
          <>
            <section className="rounded-2xl bg-white p-5 shadow-soft ring-1 ring-line">
              <p className="text-[13px] text-slate">{info.clinic_name} · {info.branch_name}</p>
              <h1 className="mt-1 font-serif text-[30px] leading-9 text-navy">{info.patient}</h1>
              <p className="mt-1 font-mono text-[13px] text-slate">{info.ticket}</p>
            </section>
            <PhoneUploader token={token} count={info.files_count} max={info.max_files} expiresAt={info.expires_at} />
          </>
        ) : (
          <section role="alert" className="rounded-2xl bg-white p-6 text-center shadow-soft ring-1 ring-line">
            <h1 className="font-serif text-[26px] text-navy">Tautan tidak bisa dipakai</h1>
            <p className="mt-2 text-[15px] leading-6 text-body">{err ?? "Tautan unggah ini tidak dikenal atau sudah kedaluwarsa. Minta QR baru ke admin klinik."}</p>
          </section>
        )}
        <div className="flex justify-center pt-2"><PoweredByAevia /></div>
      </div>
    </main>
  );
}
