import type { NextConfig } from "next";

/**
 * Header keamanan untuk semua halaman web pasien. Tanpa CSP: CSP ketat butuh nonce per permintaan
 * (skrip inline Next) dan belum diuji di OpenNext.
 */
const securityHeaders = [
  // Tanpa includeSubDomains: web juga melayani domain milik klinik, dan subdomain mereka bisa saja belum HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // Web pasien tidak pernah perlu ditampilkan di dalam bingkai (iframe) situs lain.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Tidak ada fitur kamera/mikrofon/lokasi di web pasien.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const config: NextConfig = {
  transpilePackages: ["@aevia/ui", "@aevia/core"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
