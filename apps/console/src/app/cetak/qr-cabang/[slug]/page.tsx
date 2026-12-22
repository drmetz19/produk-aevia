import { notFound } from "next/navigation";
import { publicClinicSchema, staffBranchListSchema } from "@aevia/core";
import { API_URL, publicFileUrl, quickFormUrl, requireStaff, staffFetch } from "@/lib/api";
import { QrPoster } from "./QrPoster";

export const metadata = { title: "Cetak QR cabang" };

/** Halaman cetak QR Form Cepat satu cabang (A5/A4). Di luar tata letak console agar yang tercetak hanya posternya. */
export default async function CetakQrCabang({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await requireStaff(["clinic_admin"]);
  if (!me.clinic_slug) notFound();
  const res = await staffFetch("/v1/staff/branches");
  if (!res.ok) throw new Error("Daftar cabang belum bisa dimuat.");
  const branch = staffBranchListSchema.parse(await res.json()).branches.find((b) => b.slug === slug);
  if (!branch) notFound();
  let clinic: { name: string; logo_url: string | null } = { name: me.clinic_slug, logo_url: null };
  try {
    const r = await fetch(`${API_URL}/v1/clinics/${encodeURIComponent(me.clinic_slug)}/public`, { cache: "no-store" });
    if (r.ok) clinic = publicClinicSchema.parse(await r.json());
  } catch {
    // tanpa logo pun poster tetap bisa dicetak
  }
  return (
    <QrPoster
      clinicName={clinic.name}
      logoUrl={clinic.logo_url ? publicFileUrl(clinic.logo_url) : null}
      branchName={branch.name}
      branchActive={branch.active}
      address={branch.kind === "offline" ? branch.address : null}
      hours={branch.hours}
      url={quickFormUrl(me.clinic_slug, branch.slug, "qr")}
    />
  );
}
