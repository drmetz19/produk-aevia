import { useId } from "react";

/**
 * Logo AEVIA (Brand Identity Guideline v1.0, "The Continuous Path"): monogram pita ΛV — Λ navy lalu
 * sapuan copper yang naik — dan wordmark "ΛEVIΛ" garis tipis berjarak lebar (A tanpa palang).
 * SVG inline, tanpa berkas gambar. Untuk tampilan cobrand / console AEVIA dan baris "powered by AEVIA".
 */

const NAVY = "#0B1F3A";
const IVORY = "#F7F4EF";

type Tone = "dark" | "light";

/** Monogram ΛV. `tone="light"` untuk latar gelap (Λ jadi ivory). `decorative`: sembunyikan dari pembaca layar. */
export function AeviaMark({ size = 32, decorative = false, tone = "dark", className }: { size?: number; decorative?: boolean; tone?: Tone; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const cu = `aevia-cu-${uid}`;
  const nv = `aevia-nv-${uid}`;
  const navyTop = tone === "light" ? "#FFFFFF" : "#1C3A63";
  const navyEnd = tone === "light" ? IVORY : NAVY;
  return (
    <svg
      data-aevia-mark=""
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 48"
      width={size}
      height={Math.round(size * 0.75)}
      fill="none"
      className={className}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": "AEVIA" })}
    >
      <defs>
        <linearGradient id={cu} x1="30" y1="44" x2="62" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8F5134" />
          <stop offset="0.55" stopColor="#C9825A" />
          <stop offset="1" stopColor="#EDB892" />
        </linearGradient>
        <linearGradient id={nv} x1="4" y1="44" x2="30" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={navyEnd} />
          <stop offset="1" stopColor={navyTop} />
        </linearGradient>
      </defs>
      {/* Λ navy: kaki kiri naik, puncak membulat, turun ke lembah */}
      <path d="M4 44 L19.5 9.5 Q22 4 24.5 9.5 L36.5 36" stroke={`url(#${nv})`} strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" />
      {/* sapuan copper: dari lembah naik melengkung ke kanan atas (V) */}
      <path d="M30 22 Q36 44 42 41 Q47 38.5 60 6" stroke={`url(#${cu})`} strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Wordmark "ΛEVIΛ" (garis tipis geometris, sesuai guideline). Tinggi = `height` px. */
export function AeviaWordmark({ height = 16, color = NAVY, className }: { height?: number; color?: string; className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 118 24" height={height} width={Math.round((height * 118) / 24)} fill="none" aria-hidden="true" className={className}>
      <g stroke={color} strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
        <path d="M1 23 L10 1.5 L19 23" />
        <path d="M43 1.5 H30.5 V22.5 H43 M30.5 12 H41" />
        <path d="M52 1.5 L61 22.5 L70 1.5" />
        <path d="M82 1.5 V22.5" />
        <path d="M98 23 L107 1.5 L116 23" />
      </g>
    </svg>
  );
}

/** Logo lengkap horizontal: monogram + wordmark + sub-baris (mis. "CONSULT" atau tagline). `tone="light"` untuk latar gelap. */
export function AeviaLogo({ size = 36, tone = "dark", sub = "CONSULT", className = "" }: { size?: number; tone?: Tone; sub?: string | null; className?: string }) {
  const main = tone === "light" ? IVORY : NAVY;
  const accent = tone === "light" ? "#E8B48F" : "#9A5A35";
  return (
    <span role="img" aria-label={sub ? `AEVIA ${sub}` : "AEVIA"} className={`inline-flex items-center gap-2.5 ${className}`}>
      <AeviaMark size={size} tone={tone} decorative />
      <span aria-hidden="true" className="flex flex-col">
        <AeviaWordmark height={Math.round(size * 0.42)} color={main} />
        {sub ? (
          <span style={{ fontSize: Math.max(8, Math.round(size * 0.22)), letterSpacing: "0.34em", fontWeight: 600, color: accent, marginTop: Math.round(size * 0.12), lineHeight: 1 }}>{sub}</span>
        ) : null}
      </span>
    </span>
  );
}

/** Co-branding kecil sesuai guideline: "powered by" di atas monogram + ΛEVIΛ. Brand klinik tetap identitas utama. */
export function PoweredByAevia({ tone = "dark", label = "program by", className = "" }: { tone?: Tone; label?: string; className?: string }) {
  const muted = tone === "light" ? "rgba(247,244,239,0.7)" : "#697386";
  const main = tone === "light" ? IVORY : NAVY;
  return (
    <span role="img" aria-label={`${label} AEVIA`} className={`inline-flex items-center gap-1.5 ${className}`}>
      <span aria-hidden="true" className="text-[10px] font-medium leading-none" style={{ color: muted }}>{label}</span>
      <AeviaMark size={20} tone={tone} decorative />
      <AeviaWordmark height={10} color={main} />
    </span>
  );
}
