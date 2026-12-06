"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Loader2, QrCode, RefreshCw } from "lucide-react";
import { createUploadLink } from "@/app/(app)/pengaturan/actions";

const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

/** QR otomatis untuk unggah hasil analisa dari HP/tablet (tanpa login). Dibuat saat komponen tampil; bisa dibuat ulang. */
export function UploadQr({ regId, tone = "light" }: { regId: string; tone?: "light" | "card" }) {
  const [state, setState] = useState<{ url?: string; svg?: string; exp?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const make = async () => {
    setBusy(true);
    const r = await createUploadLink(regId);
    if (!r.token) {
      setState({ error: r.error ?? "QR belum bisa dibuat. Coba lagi." });
    } else {
      const url = `${window.location.origin}/u/${r.token}`;
      const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B1F3A", light: "#FFFFFF" } });
      setState({ url, svg, exp: r.expires_at });
    }
    setBusy(false);
  };
  useEffect(() => {
    void make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regId]);

  const copy = async () => {
    if (!state.url) return;
    await navigator.clipboard.writeText(state.url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div data-link={state.url} className={`flex flex-col items-center gap-3 rounded-lg border border-line p-4 text-center sm:flex-row sm:items-start sm:text-left ${tone === "card" ? "bg-white" : "bg-ivory"}`}>
      <div className="grid size-[176px] shrink-0 place-items-center rounded-md bg-white p-2 ring-1 ring-line">
        {state.svg ? (
          <span className="block size-full [&>svg]:size-full" role="img" aria-label="QR unggah hasil analisa" dangerouslySetInnerHTML={{ __html: state.svg }} />
        ) : busy ? (
          <Loader2 className="animate-spin text-slate" aria-hidden="true" />
        ) : (
          <QrCode className="text-slate" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[14px] font-semibold text-navy">Scan untuk unggah dari HP / tablet</p>
        <p className="text-[13px] leading-5 text-body">Buka kamera HP, arahkan ke QR, lalu pilih foto. Foto langsung masuk ke pendaftaran ini (maks. 10, dikompres otomatis). Tanpa login.</p>
        {state.error && <p role="alert" className="text-[13px] text-critical">{state.error}</p>}
        {state.exp && <p className="text-[12px] text-slate">Berlaku sampai pukul {time.format(new Date(state.exp))} WIB</p>}
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          <button type="button" onClick={copy} disabled={!state.url} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-sand disabled:opacity-50">
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {copied ? "Tersalin" : "Salin link"}
          </button>
          <button type="button" onClick={make} disabled={busy} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-sand disabled:opacity-50">
            <RefreshCw size={14} aria-hidden="true" /> Buat QR baru
          </button>
        </div>
      </div>
    </div>
  );
}
