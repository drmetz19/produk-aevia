import { eq } from "drizzle-orm";
import { DEFAULT_SKIN_PARAMETERS } from "@aevia/core";
import { clinicBranches, clinics, clinicSettings, platformAdmins, programs, staff, vouchers } from "./schema";
import { tenant, type D1Db } from "./tenant";

/** Data demo (padanan packages/db/src/seed.ts). Idempoten. Jangan dijalankan di produksi. */
export async function seed(db: D1Db) {
  await db
    .insert(clinics)
    .values([
      { slug: "drmetz", name: "DrMetz", tagline: "Aesthetic & Wellness Clinic", brandMode: "cobrand", colors: {}, assistantName: "Sovia", assistantNameStatus: "approved" },
      {
        slug: "demo-partner",
        name: "Lumina Skin Studio",
        tagline: "Klinik kulit & kebugaran",
        brandMode: "whitelabel",
        colors: { primary: "#1F4D3F", accent: "#B5542F", background: "#F5F7F3", surface: "#FFFFFF" },
        assistantName: "Sovia",
        assistantNameStatus: "pending",
        pendingAssistantName: "Luna",
        assistantSubmittedAt: new Date("2026-09-01T09:00:00Z"),
      },
    ])
    .onConflictDoNothing({ target: clinics.slug });
  const rows = await db.select().from(clinics);
  const id = (slug: string) => rows.find((c) => c.slug === slug)!.id;
  await db.insert(platformAdmins).values({ email: "admin@aevia.test", name: "Admin Platform" }).onConflictDoNothing();
  const programRows = [
      {
        clinicId: id("drmetz"),
        slug: "konsultasi-healthy-aging",
        name: "Konsultasi Healthy Aging",
        summary: "Sesi konsultasi dengan profesional untuk memahami kondisi Anda dan menyusun arah langkah berikutnya.",
        durationWeeks: null,
        priceIdr: 450000,
        includes: ["Telaah hasil assessment", "Konsultasi 1 sesi bersama profesional", "Ringkasan dan rencana personal"],
        sortOrder: 1,
      },
      {
        clinicId: id("drmetz"),
        slug: "pendampingan-kulit-8-minggu",
        name: "Program Pendampingan Kulit 8 Minggu",
        summary: "Pendampingan bertahap untuk kesehatan kulit, dengan tinjauan berkala bersama profesional.",
        durationWeeks: 8,
        priceIdr: 1850000,
        priceMode: "coming_soon" as const,
        access: "voucher" as const,
        includes: ["Analisis kulit awal", "Rencana perawatan personal", "Check-in dan tinjauan berkala"],
        sortOrder: 2,
      },
      {
        clinicId: id("drmetz"),
        slug: "komposisi-tubuh-12-minggu",
        name: "Program Komposisi Tubuh 12 Minggu",
        summary: "Pendampingan bertahap untuk pola makan, aktivitas, dan komposisi tubuh yang lebih seimbang.",
        durationWeeks: 12,
        priceIdr: 2950000,
        includes: ["Pemeriksaan komposisi tubuh awal", "Rencana nutrisi dan aktivitas", "Tinjauan progres berkala"],
        sortOrder: 3,
      },
      {
        clinicId: id("demo-partner"),
        slug: "konsultasi-awal",
        name: "Konsultasi Awal",
        summary: "Sesi pengenalan bersama profesional Lumina Skin Studio.",
        durationWeeks: null,
        priceIdr: 300000,
        includes: ["Telaah kondisi kulit", "Rencana langkah awal"],
        sortOrder: 1,
      },
  ];
  const staffRows = [
    { clinic: "drmetz", email: "dr.metz@drmetz.test", name: "dr. Metz", role: "professional" as const },
    { clinic: "drmetz", email: "admin@drmetz.test", name: "Admin DrMetz", role: "clinic_admin" as const },
    { clinic: "demo-partner", email: "admin@demo-partner.test", name: "Admin Lumina", role: "clinic_admin" as const },
  ];
  const branchRows: Record<string, { slug: string; name: string; kind: "offline" | "online"; address: string; sort: number }[]> = {
    drmetz: [
      { slug: "bhayangkara", name: "DrMetz Bhayangkara", kind: "offline", address: "Bhayangkara", sort: 1 },
      { slug: "cibadak", name: "DrMetz Cibadak", kind: "offline", address: "Cibadak", sort: 2 },
      { slug: "drmetz-and-go", name: "DrMetz & Go (Online)", kind: "online", address: "DrMetz & Go", sort: 3 },
    ],
    "demo-partner": [{ slug: "studio-utama", name: "Lumina Studio Utama", kind: "offline", address: "Lumina Studio Utama", sort: 1 }],
  };
  for (const c of rows) {
    const t = tenant(db, c.id);
    const writes = [
      ...staffRows.filter((s) => s.clinic === c.slug).map(({ clinic: _c, ...s }) => t.insert(staff, s).onConflictDoNothing()),
      ...programRows.filter((p) => p.clinicId === c.id).map(({ clinicId: _c, ...p }) => t.insert(programs, p).onConflictDoNothing()),
      ...(branchRows[c.slug] ?? []).map((b) => t.insert(clinicBranches, b).onConflictDoNothing()),
      t.insert(clinicSettings, { key: "welcome", value: { note: `Pengaturan ${c.slug}` } }).onConflictDoNothing(),
      t.insert(clinicSettings, { key: "skin_parameters", value: DEFAULT_SKIN_PARAMETERS }).onConflictDoNothing(),
      ...(c.slug === "drmetz" ? [t.insert(vouchers, { code: "COBA-AEVIA", maxUses: 50 }).onConflictDoNothing()] : []),
    ];
    if (writes.length) await t.batch(writes as [typeof writes[0], ...typeof writes]);
  }
  return { clinics: rows.length, drmetz: (await db.select().from(clinics).where(eq(clinics.slug, "drmetz")))[0]!.id };
}
