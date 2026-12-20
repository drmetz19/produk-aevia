import type { NextConfig } from "next";

/**
 * Header keamanan untuk semua halaman console. Tanpa CSP: CSP ketat butuh nonce per permintaan
 * (skrip inline Next) dan belum diuji di OpenNext.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  // SAMEORIGIN, bukan DENY: penampil hasil analisa menampilkan PDF dari /berkas/:id console sendiri di iframe.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Kamera tetap boleh untuk asal console sendiri (unggah foto dari HP di /u/:token); sisanya dimatikan.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
];

const config: NextConfig = {
  transpilePackages: ["@aevia/ui", "@aevia/core"],
  // Unggah foto klinis ≤10 MB lewat server action.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
