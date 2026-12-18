import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

// Judul tab bawaan; halaman yang punya metadata.title menjadi "<judul> · AEVIA Console".
export const metadata: Metadata = { title: { default: "AEVIA Console", template: "%s · AEVIA Console" } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
