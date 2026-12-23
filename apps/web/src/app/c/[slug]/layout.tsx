import type { Metadata } from "next";
import type { ReactNode } from "react";
import { fetchClinic } from "@/lib/api";

type Props = { params: Promise<{ slug: string }> };

// Whitelabel tidak boleh menampilkan "AEVIA", termasuk di judul tab: templat root ("%s · AEVIA") diganti
// nama klinik saja. Cobrand tetap memakai akhiran AEVIA.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const clinic = await fetchClinic(slug).catch(() => null);
  if (!clinic) return {};
  if (clinic.brand_mode === "whitelabel") return { title: { default: clinic.name, template: "%s" } };
  return { title: { default: `${clinic.name} · AEVIA`, template: "%s · AEVIA" } };
}

export default function ClinicLayout({ children }: { children: ReactNode }) {
  return children;
}
