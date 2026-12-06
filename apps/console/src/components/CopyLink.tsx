"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Tombol salin tautan (Form Cepat per cabang). */
export function CopyLink({ url, label = "Salin" }: { url: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setOk(true);
          setTimeout(() => setOk(false), 1800);
        } catch {
          window.prompt("Salin tautan ini:", url);
        }
      }}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-navy px-3 text-[13px] font-semibold text-white hover:brightness-110"
      aria-live="polite"
    >
      {ok ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      {ok ? "Tersalin" : label}
    </button>
  );
}
