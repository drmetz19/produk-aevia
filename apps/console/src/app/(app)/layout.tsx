import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { AeviaLogo, AeviaMark } from "@aevia/ui/logo";
import { SidebarNav, type NavItem } from "@/components/SidebarNav";
import { publicClinicSchema } from "@aevia/core";
import { API_URL, publicFileUrl, requireStaff } from "@/lib/api";
import { staffLogout } from "../actions";

const roleLabel = { professional: "Profesional", clinic_admin: "Admin klinik", aevia_admin: "Admin platform", patient: "Pasien" };

/** Nama + logo klinik untuk kepala sidebar (publik; gagal → tanpa blok klinik, console tetap jalan). */
async function clinicBrand(slug: string | null | undefined) {
  if (!slug) return null;
  try {
    const res = await fetch(`${API_URL}/v1/clinics/${encodeURIComponent(slug)}/public`, { cache: "no-store" });
    return res.ok ? publicClinicSchema.parse(await res.json()) : null;
  } catch {
    return null;
  }
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff();
  const clinic = await clinicBrand(me.clinic_slug);
  const nav: NavItem[] = [
    { href: "/beranda", label: "Beranda", icon: "home" },
    ...(me.role === "aevia_admin"
      ? [
          { href: "/admin/klinik", label: "Klinik", icon: "building" },
          { href: "/admin/asisten", label: "Nama asisten", icon: "sparkles" },
        ]
      : [
          { href: "/konsul", label: "Ruang konsul", icon: "stethoscope" },
          { href: "/pendaftaran", label: "Pendaftaran cabang", icon: "mapPin" },
          { href: "/pasien-baru", label: "Pasien baru", icon: "userPlus" },
          { href: "/antrean", label: "Antrean", icon: "clipboard" },
        ]),
    ...(me.role === "clinic_admin"
      ? [
          { href: "/pengaturan/brand", label: "Pengaturan", icon: "palette" },
          { href: "/pengaturan/staf", label: "Staf", icon: "users" },
        ]
      : []),
  ];
  return (
    <div className="min-h-screen md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="relative overflow-hidden bg-[linear-gradient(180deg,#0B1F3A_0%,#071426_100%)] text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        {/* monogram besar samar sebagai tekstur brand */}
        <AeviaMark size={260} tone="light" decorative className="pointer-events-none absolute -bottom-16 -right-20 hidden opacity-[0.05] md:block" />
        <div className="flex items-center justify-between gap-4 px-4 pt-4 md:block md:px-6 md:pt-7">
          <div>
            {clinic && (
              <div className="mb-4 flex items-center gap-3">
                {clinic.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={publicFileUrl(clinic.logo_url)} alt={`Logo ${clinic.name}`} className="size-10 shrink-0 rounded-pill bg-white object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-pill bg-copper text-lg font-bold text-deep">{clinic.name.charAt(0).toUpperCase()}</span>
                )}
                <p className="min-w-0 truncate text-[15px] font-semibold text-white">{clinic.name}</p>
              </div>
            )}
            <AeviaLogo size={34} tone="light" />
            <p className="mt-3 hidden text-[12px] font-medium tracking-wide text-white/55 md:block">Console klinik &amp; profesional</p>
          </div>
          <form action={staffLogout} className="md:hidden">
            <button type="submit" aria-label={`Keluar (${me.name})`} className="flex min-h-11 items-center gap-2 rounded-md border border-white/20 px-4 text-[13px] font-semibold text-white">
              <LogOut aria-hidden="true" size={16} strokeWidth={1.75} /> Keluar
            </button>
          </form>
        </div>
        <SidebarNav items={nav} />
        <div className="relative mt-auto hidden p-4 md:block">
          <div className="rounded-lg border border-white/10 bg-white/5 p-4">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-copper font-semibold text-deep">
                {me.name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-white">{me.name}</p>
                <p className="truncate text-[12px] font-medium text-white/60">
                  {roleLabel[me.role]}
                  {me.clinic_slug ? ` · ${me.clinic_slug}` : ""}
                </p>
              </div>
            </div>
            <form action={staffLogout} className="mt-3">
              <button type="submit" className="flex min-h-9 items-center gap-2 text-[14px] font-medium text-white/80 hover:text-white">
                <LogOut aria-hidden="true" size={16} strokeWidth={1.75} /> Keluar
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="min-w-0 bg-ivory">{children}</div>
    </div>
  );
}
