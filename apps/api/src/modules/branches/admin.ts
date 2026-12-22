import { and, asc, eq } from "drizzle-orm";
import type { BranchInput, StaffBranch } from "@aevia/core";
import { clinicBranches, writeAudit, type Db, type Tx } from "@aevia/db";
import { AuthError } from "../auth/otp";

// Admin klinik mengelola cabangnya sendiri. clinic_id selalu dari token; setiap pernyataan menyaring clinic_id.
// Tidak ada hapus (riwayat Form Cepat menunjuk ke cabang): cabang dinonaktifkan saja.
type Ctx = { db: Db; clinicId: string; actorId: string; now: Date };
type Row = typeof clinicBranches.$inferSelect;

export const staffBranch = (b: Row): StaffBranch => ({
  id: b.id,
  slug: b.slug,
  name: b.name,
  kind: b.kind,
  address: b.address,
  whatsapp: b.whatsapp,
  maps_url: b.mapsUrl,
  hours: b.hours,
  active: b.active,
  sort: b.sort,
  created_at: b.createdAt.toISOString(),
});
const snap = (b: Row) => ({ slug: b.slug, name: b.name, kind: b.kind, address: b.address, whatsapp: b.whatsapp, maps_url: b.mapsUrl, hours: b.hours, active: b.active, sort: b.sort });
const audit = (tx: Tx, c: Ctx, id: string, action: string, before: unknown, after: unknown) =>
  writeAudit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.actorId, entity: "branch", entityId: id, action, before, after, at: c.now });
const notFound = () => new AuthError(404, "branch_not_found", "Cabang ini belum ditemukan di klinik Anda.");
const slugTaken = () => new AuthError(409, "branch_slug_taken", "Alamat cabang ini baru saja dipakai cabang lain. Silakan coba simpan lagi.");

/** Slug dari nama: huruf kecil, angka, tanda hubung; 2–48 karakter (batas isian `cabang` di Form Cepat). */
export const branchSlug = (name: string) => {
  const s = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 44)
    .replace(/-$/, "");
  return s.length >= 2 ? s : "cabang";
};

const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed|unique/i.test(String((e as { message?: string })?.message ?? e) + String((e as { cause?: { message?: string } })?.cause?.message ?? ""));

export async function listBranches(c: Ctx): Promise<StaffBranch[]> {
  return c.db.withTenant(c.clinicId, async (tx) =>
    (await tx.select().from(clinicBranches).where(eq(clinicBranches.clinicId, c.clinicId)).orderBy(asc(clinicBranches.sort), asc(clinicBranches.name))).map(staffBranch),
  );
}

export async function createBranch(c: Ctx, body: BranchInput): Promise<StaffBranch> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const all = await tx.select({ slug: clinicBranches.slug, sort: clinicBranches.sort }).from(clinicBranches).where(eq(clinicBranches.clinicId, c.clinicId));
    const taken = new Set(all.map((x) => x.slug));
    const base = branchSlug(body.name);
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    let row: Row | undefined;
    try {
      [row] = await tx
        .insert(clinicBranches)
        .values({
          clinicId: c.clinicId,
          slug,
          name: body.name,
          kind: body.kind,
          address: body.address,
          whatsapp: body.whatsapp,
          mapsUrl: body.maps_url,
          hours: body.hours,
          active: body.active,
          sort: body.sort ?? Math.max(0, ...all.map((x) => x.sort)) + 1,
          createdAt: c.now,
        })
        .returning();
    } catch (e) {
      // Dua admin menambah cabang bernama sama pada saat bersamaan: indeks unik (clinic_id, slug) menolak salah satunya.
      if (isUniqueViolation(e)) throw slugTaken();
      throw e;
    }
    await audit(tx, c, row!.id, "branch.create", null, snap(row!));
    return staffBranch(row!);
  });
}

async function mine(tx: Tx, c: Ctx, id: string) {
  const [b] = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, id)));
  if (!b) throw notFound();
  return b;
}

/** Ubah isian cabang. Slug sengaja tidak ikut berubah walau nama diganti. */
export async function updateBranch(c: Ctx, id: string, body: BranchInput): Promise<StaffBranch> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const before = await mine(tx, c, id);
    const [row] = await tx
      .update(clinicBranches)
      .set({ name: body.name, kind: body.kind, address: body.address, whatsapp: body.whatsapp, mapsUrl: body.maps_url, hours: body.hours, active: body.active, sort: body.sort ?? before.sort })
      .where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, id)))
      .returning();
    await audit(tx, c, id, "branch.update", snap(before), snap(row!));
    return staffBranch(row!);
  });
}

export async function setBranchActive(c: Ctx, id: string, active: boolean): Promise<StaffBranch> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const before = await mine(tx, c, id);
    if (before.active === active) return staffBranch(before);
    const [row] = await tx.update(clinicBranches).set({ active }).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, id))).returning();
    await audit(tx, c, id, active ? "branch.activate" : "branch.deactivate", { active: before.active }, { active });
    return staffBranch(row!);
  });
}
