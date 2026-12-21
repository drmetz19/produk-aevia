import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { z } from "zod";
import { DEFAULT_SKIN_PARAMETERS } from "@aevia/core";
import { SIGNUP_PENDING_KEY, auditLogs, clinicNotSignupPending, clinicSettings, clinics, staff, writeAudit, type Db } from "@aevia/db";
import type { createClinicSchema } from "@aevia/core";
import { AuthError } from "../auth/otp";
import type { StorageProvider } from "../../storage";
import { assetPath } from "./brand";
import { assertStaffEmailFree } from "./team";

type Ctx = { db: Db; adminId: string; now: Date };
const clinicView = (c: typeof clinics.$inferSelect) => ({
  id: c.id,
  slug: c.slug,
  name: c.name,
  brand_mode: c.brandMode,
  custom_domain: c.customDomain,
  domain_verified: c.customDomainVerified,
  assistant_status: c.assistantNameStatus,
  created_at: c.createdAt.toISOString(),
});

export async function listClinics(db: Db) {
  return (await db.db.select().from(clinics).orderBy(asc(clinics.createdAt))).map(clinicView);
}

/** Siapa yang membuat klinik: admin platform (Admin → Klinik) atau sistem atas pendaftaran mandiri. */
/** Pendaftaran mandiri selalu menandai klinik `signup_pending` (tersembunyi dari publik sampai email dibuktikan). */
export type ClinicCreator = { type: "staff"; id: string } | { type: "system"; via: "self_signup"; releasedPending?: { slug: string; created_at: string }[] };
export interface NewClinic {
  slug: string;
  name: string;
  brandMode: "cobrand" | "whitelabel";
  adminEmail: string;
  adminName: string;
}

/**
 * Buat klinik + admin pertama + parameter kulit default + audit `clinic.create`. Dipakai admin platform dan pendaftaran
 * mandiri. Slug langsung dapat dibuka di web (halaman membaca langsung dari API). Email unik di seluruh platform.
 */
export async function insertClinicWithAdmin(db: Db, now: Date, n: NewClinic, by: ClinicCreator) {
  const [slugTaken] = await db.db.select({ id: clinics.id }).from(clinics).where(eq(clinics.slug, n.slug));
  if (slugTaken) throw new AuthError(409, "slug_taken", "Alamat klinik ini sudah dipakai. Pilih yang lain.");
  await assertStaffEmailFree(db, n.adminEmail, "Email admin ini sudah terdaftar sebagai staf. Gunakan email lain.");
  // klinik baru + admin pertama + parameter kulit + audit ditulis sekaligus dalam satu batch D1 (atomik); id dibuat lebih dulu.
  const d = db.db;
  const clinicId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const base = [
    d.insert(clinics).values({ id: clinicId, slug: n.slug, name: n.name, brandMode: n.brandMode, createdAt: now }).returning(),
    d.insert(staff).values({ id: adminId, clinicId, email: n.adminEmail, name: n.adminName, role: "clinic_admin", createdAt: now }),
    d.insert(clinicSettings).values({ clinicId, key: "skin_parameters", value: DEFAULT_SKIN_PARAMETERS }),
    d.insert(auditLogs).values({
      clinicId,
      actorType: by.type,
      actorId: by.type === "staff" ? by.id : null,
      entity: "clinic",
      entityId: clinicId,
      action: "clinic.create",
      before: null,
      after: {
        slug: n.slug,
        name: n.name,
        brand_mode: n.brandMode,
        first_admin: { id: adminId, email: n.adminEmail },
        ...(by.type === "system" ? { via: by.via, signup_pending: true, ...(by.releasedPending?.length ? { released_pending: by.releasedPending } : {}) } : {}),
      },
      at: now,
    }),
  ] as const;
  const [inserted] =
    by.type === "system"
      ? await d.batch([...base, d.insert(clinicSettings).values({ clinicId, key: SIGNUP_PENDING_KEY, value: { email: n.adminEmail, created_at: now.toISOString() }, createdAt: now })])
      : await d.batch(base);
  return clinicView(inserted[0]!);
}

/** Admin platform membuat klinik + admin pertama. */
export async function createClinic(c: Ctx, body: z.infer<typeof createClinicSchema>) {
  return insertClinicWithAdmin(
    c.db,
    c.now,
    { slug: body.slug, name: body.name, brandMode: body.brand_mode, adminEmail: body.admin_email, adminName: body.admin_name ?? `Admin ${body.name}` },
    { type: "staff", id: c.adminId },
  );
}

export async function verifyDomain(c: Ctx, clinicId: string, verified: boolean) {
  return c.db.ownerTx(clinicId, async (tx) => {
    const [before] = await tx.select().from(clinics).where(eq(clinics.id, clinicId));
    if (!before) throw new AuthError(404, "clinic_not_found", "Klinik ini belum ditemukan.");
    if (!before.customDomain) throw new AuthError(409, "no_domain", "Klinik ini belum mengisi domain khusus.");
    const [row] = await tx.update(clinics).set({ customDomainVerified: verified }).where(eq(clinics.id, clinicId)).returning();
    await writeAudit(tx, { clinicId, actorType: "staff", actorId: c.adminId, entity: "clinic", entityId: clinicId, action: verified ? "domain.verify" : "domain.unverify", before: { domain_verified: before.customDomainVerified, custom_domain: before.customDomain }, after: { domain_verified: verified }, at: c.now });
    return clinicView(row!);
  });
}

export async function assistantQueue(db: Db) {
  const rows = await db.db.select().from(clinics).where(and(eq(clinics.assistantNameStatus, "pending"), isNotNull(clinics.assistantSubmittedAt))).orderBy(desc(clinics.assistantSubmittedAt));
  return rows.map((r) => ({
    clinic_id: r.id,
    slug: r.slug,
    clinic_name: r.name,
    current_name: r.assistantName,
    pending_name: r.pendingAssistantName,
    has_pending_avatar: Boolean(r.pendingAvatarKey),
    submitted_at: r.assistantSubmittedAt?.toISOString() ?? null,
  }));
}

export async function reviewAssistant(c: Ctx & { storage: StorageProvider }, clinicId: string, decision: "approve" | "reject", note: string) {
  const removals: string[] = [];
  const out = await c.db.ownerTx(clinicId, async (tx) => {
    const [before] = await tx.select().from(clinics).where(eq(clinics.id, clinicId));
    if (!before) throw new AuthError(404, "clinic_not_found", "Klinik ini belum ditemukan.");
    if (before.assistantNameStatus !== "pending") throw new AuthError(409, "not_pending", "Usulan ini sudah ditanggapi atau tidak ada yang menunggu.");
    let set: Partial<typeof clinics.$inferInsert>;
    if (decision === "approve") {
      if (before.pendingAvatarKey && before.avatarKey) removals.push(before.avatarKey);
      set = {
        assistantName: before.pendingAssistantName ?? before.assistantName,
        ...(before.pendingAvatarKey ? { avatarKey: before.pendingAvatarKey, avatarUrl: assetPath(before.slug, "avatar", c.now) } : {}),
        pendingAssistantName: null,
        pendingAvatarKey: null,
        assistantNameStatus: "approved",
        assistantReviewNote: note || null,
      };
    } else {
      if (before.pendingAvatarKey) removals.push(before.pendingAvatarKey);
      set = { pendingAvatarKey: null, assistantNameStatus: "rejected", assistantReviewNote: note };
    }
    const [row] = await tx.update(clinics).set(set).where(eq(clinics.id, clinicId)).returning();
    await writeAudit(tx, {
      clinicId,
      actorType: "staff",
      actorId: c.adminId,
      entity: "clinic",
      entityId: clinicId,
      action: decision === "approve" ? "assistant.approve" : "assistant.reject",
      before: { name: before.assistantName, pending_name: before.pendingAssistantName, has_pending_avatar: Boolean(before.pendingAvatarKey), status: before.assistantNameStatus },
      after: { name: row!.assistantName, status: row!.assistantNameStatus, note },
      at: c.now,
    });
    return clinicView(row!);
  });
  for (const k of removals) await c.storage.remove(k);
  return out;
}

export async function resolveDomain(db: Db, host: string) {
  const [c] = await db.db.select({ slug: clinics.slug }).from(clinics).where(and(eq(clinics.customDomain, host), eq(clinics.customDomainVerified, true), clinicNotSignupPending));
  return c ?? null;
}
