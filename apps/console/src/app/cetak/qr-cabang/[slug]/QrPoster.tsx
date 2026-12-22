"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { ArrowLeft, Loader2, Printer } from "lucide-react";

type Props = { clinicName: string; logoUrl: string | null; branchName: string; branchActive: boolean; address: string | null; hours: string | null; url: string };
type Paper = "A5" | "A4";

/** Poster QR Form Cepat. QR dibuat di peramban (pustaka yang sama dengan QR unggah). Tombol & pilihan kertas tidak ikut tercetak. */
export function QrPoster({ clinicName, logoUrl, branchName, branchActive, address, hours, url }: Props) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [paper, setPaper] = useState<Paper>("A5");

  useEffect(() => {
    QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0B1F3A", light: "#FFFFFF" } })
      .then(setSvg)
      .catch(() => setError(true));
  }, [url]);

  const big = paper === "A4";
  return (
    <div className="min-h-screen bg-ivory print:min-h-0 print:bg-white">
      {/* Ukuran kertas mengikuti pilihan; margin kecil agar poster mengisi halaman. */}
      <style>{`@page { size: ${paper} portrait; margin: 12mm; } @media print { html, body { background: #fff !important; } }`}</style>
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4 print:hidden">
        <Link href="/pengaturan/cabang" className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-navy">
          <ArrowLeft size={16} aria-hidden="true" /> Kembali ke Cabang
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <fieldset className="flex items-center gap-1 rounded-md border border-line bg-white p-1">
            <legend className="sr-only">Ukuran kertas</legend>
            {(["A5", "A4"] as const).map((p) => (
              <label key={p} className="cursor-pointer rounded px-3 py-1.5 text-[13px] font-semibold text-navy has-[:checked]:bg-navy has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
                <input type="radio" name="paper" value={p} checked={paper === p} onChange={() => setPaper(p)} className="sr-only" />
                {p}
              </label>
            ))}
          </fieldset>
          <button type="button" onClick={() => window.print()} disabled={!svg} className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-action px-4 text-[14px] font-semibold text-white hover:brightness-90 disabled:opacity-60">
            <Printer size={16} aria-hidden="true" /> Cetak
          </button>
        </div>
        {!branchActive && <p role="alert" className="w-full text-[13px] text-critical">Cabang ini sedang nonaktif, jadi QR-nya belum bisa dipakai mendaftar. Aktifkan dulu sebelum dicetak.</p>}
      </div>

      <article
        aria-label={`Poster QR ${branchName}`}
        className={`mx-auto mb-10 flex flex-col items-center bg-white text-center text-navy shadow-soft ring-1 ring-line print:m-0 print:w-full print:max-w-none print:break-inside-avoid print:px-0 print:py-0 print:shadow-none print:ring-0 ${big ? "max-w-[186mm] gap-8 px-12 py-14" : "max-w-[124mm] gap-5 px-8 py-10"}`}
      >
        <header className="flex flex-col items-center gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={`Logo ${clinicName}`} className={`${big ? "size-24" : "size-16"} rounded-full object-cover`} />
          ) : null}
          <p className={`${big ? "text-[22px]" : "text-[16px]"} font-semibold uppercase tracking-[0.08em] text-copper-ink`}>{clinicName}</p>
          <h1 className={`${big ? "text-[40px] leading-[48px]" : "text-[28px] leading-9"} font-semibold`}>{branchName}</h1>
        </header>

        <p className={`${big ? "text-[30px]" : "text-[22px]"} font-semibold`}>Pindai untuk daftar</p>

        <div className={`${big ? "size-[110mm]" : "size-[72mm]"} grid place-items-center`}>
          {svg ? (
            <span className="block size-full [&>svg]:size-full" role="img" aria-label={`QR Form Cepat ${branchName}`} dangerouslySetInnerHTML={{ __html: svg }} />
          ) : error ? (
            <p role="alert" className="text-[14px] text-critical">QR belum bisa dibuat. Muat ulang halaman ini.</p>
          ) : (
            <Loader2 className="animate-spin text-slate" aria-hidden="true" />
          )}
        </div>

        <p className={`${big ? "text-[18px]" : "text-[14px]"} max-w-[90%] text-body`}>Buka kamera HP, arahkan ke kode di atas, lalu isi formulir singkat. Tim kami akan menghubungi Anda.</p>

        <footer className="flex w-full flex-col items-center gap-1 border-t border-line pt-4">
          <p className={`${big ? "text-[14px]" : "text-[11px]"} text-slate`}>Atau buka alamat ini:</p>
          <p className={`${big ? "text-[15px]" : "text-[11px]"} break-all font-mono text-navy`}>{url}</p>
          {(address || hours) && (
            <p className={`${big ? "text-[15px]" : "text-[12px]"} mt-2 text-body`}>
              {address}
              {address && hours ? " · " : ""}
              {hours}
            </p>
          )}
        </footer>
      </article>
    </div>
  );
}
