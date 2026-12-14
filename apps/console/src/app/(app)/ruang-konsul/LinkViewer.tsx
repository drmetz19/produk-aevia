"use client";

import { useState } from "react";
import { ExternalLink, Eye, QrCode } from "lucide-react";

type L = { url: string; source: string };

const label = (u: string) => {
  try {
    const x = new URL(u);
    return x.host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/**
 * Link hasil pemeriksaan (mis. laporan skin analyzer dari QR) untuk dokter di ruang konsul.
 * "Lihat di sini" memuat halaman di bingkai terisolasi (sandbox, tanpa referrer). Sebagian situs menolak
 * ditampilkan di bingkai; untuk itu selalu ada "Buka di tab baru".
 */
export function LinkViewer({ links }: { links: L[] }) {
  const [open, setOpen] = useState<string | null>(links.length === 1 ? links[0]!.url : null);
  if (!links.length) return <p className="text-base text-body">Belum ada link hasil pemeriksaan.</p>;
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {links.map((l, i) => (
          <li key={l.url} className={`rounded-lg border p-3 ${open === l.url ? "border-action" : "border-line"} bg-white`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-2 text-base font-semibold text-navy">
                {l.source === "qr" && <QrCode aria-label="Dari QR" size={18} strokeWidth={1.75} className="shrink-0 text-slate" />}
                <span className="truncate">Link {i + 1} · {label(l.url)}</span>
              </span>
              <button type="button" onClick={() => setOpen(open === l.url ? null : l.url)} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-white px-4 text-base font-semibold text-navy hover:bg-ivory">
                <Eye aria-hidden="true" size={18} strokeWidth={1.75} /> {open === l.url ? "Tutup" : "Lihat di sini"}
              </button>
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-action px-4 text-base font-semibold text-white hover:brightness-90">
                <ExternalLink aria-hidden="true" size={18} strokeWidth={1.75} /> Buka di tab baru
              </a>
            </div>
            <p className="mt-1 break-all text-[13px] text-slate">{l.url}</p>
          </li>
        ))}
      </ul>
      {open && (
        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <iframe
            key={open}
            src={open}
            title="Pratinjau hasil pemeriksaan"
            className="h-[70vh] w-full"
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerPolicy="no-referrer"
            loading="lazy"
          />
          <p className="border-t border-line px-3 py-2 text-[13px] text-slate">Kalau bingkai ini kosong, situsnya tidak mengizinkan ditampilkan di sini. Tap Buka di tab baru.</p>
        </div>
      )}
    </div>
  );
}
