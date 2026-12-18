import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

// Judul tab bawaan; halaman yang punya metadata.title menjadi "<judul> · AEVIA".
export const metadata: Metadata = { title: { default: "AEVIA", template: "%s · AEVIA" } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
