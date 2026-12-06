import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  QUICK_SERVICE_LABELS,
  quickTicket,
  type PublicBranch,
  type QuickRegistrationInput,
  type StaffQuickRegistration,
  type quickRegistrationListQuerySchema,
  type quickRegistrationUpdateSchema,
} from "@aevia/core";
import { clinicBranches, contactStageHistory, contacts, events, findClinicBySlug, quickRegistrations, writeAudit, type Db, type Tx } from "@aevia/db";
import { AuthError } from "../auth/otp";

type Branch = typeof clinicBranches.$inferSelect;
type Reg = typeof quickRegistrations.$inferSelect;

const CLINIC_NOT_FOUND = () => new AuthError(404, "clinic_not_found", "Klinik yang Anda cari belum kami temukan. Periksa kembali tautan dari klinik Anda.");
const BRANCH_NOT_FOUND = () => new AuthError(404, "branch_not_found", "Cabang ini belum tersedia. Silakan pilih cabang lain.");

export const publicBranch = (b: Branch): PublicBranch => ({
  slug: b.slug,
  name: b.name,
  kind: b.kind,
  address: b.address,
  whatsapp: b.whatsapp,
  maps_url: b.mapsUrl,
  hours: b.hours,
});

async function clinicId(db: Db, slug: string) {
  const c = await findClinicBySlug(db, slug);
  if (!c) throw CLINIC_NOT_FOUND();
  return c.id;
}

export async function listPublicBranches(db: Db, slug: string): Promise<PublicBranch[]> {
  const cid = await clinicId(db, slug);
  return db.withTenant(cid, async (tx) => {
    const rows = await tx.select().from(clinicBranches).where(eq(clinicBranches.active, true)).orderBy(asc(clinicBranches.sort), asc(clinicBranches.name));
    return rows.map(publicBranch);
  });
}

/**
 * Tautkan pendaftaran ke kontak CRM (dicocokkan lewat nomor WhatsApp, lalu email).
 * Kontak baru mulai di fase `new` dengan sumber website/walk_in; kontak lama hanya ditambah tag cabang (fase tidak diubah).
 */
async function linkContact(tx: Tx, cid: string, b: Branch, body: QuickRegistrationInput, now: Date): Promise<string> {
  const tags = ["form-cepat", `cabang:${b.slug}`];
  const [byPhone] = await tx.select().from(contacts).where(eq(contacts.phone, body.phone));
  const byEmail = !byPhone && body.email ? (await tx.select().from(contacts).where(eq(contacts.email, body.email)))[0] : undefined;
  const existing = byPhone ?? byEmail;
  if (existing) {
    const merged = Array.from(new Set([...existing.tags, ...tags]));
    await tx
      .update(contacts)
      .set({
        tags: merged,
        name: existing.name ?? body.name,
        phone: existing.phone ?? body.phone,
        updatedAt: now,
      })
      .where(eq(contacts.id, existing.id));
    await tx.insert(events).values({ clinicId: cid, type: "contact.updated", payload: { contact_id: existing.id, patient_id: existing.patientId }, createdAt: now });
    return existing.id;
  }
  // email unik per klinik: jangan isi bila sudah dipakai kontak lain
  const emailTaken = body.email ? (await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, body.email)))[0] : undefined;
  const [row] = await tx
    .insert(contacts)
    .values({
      clinicId: cid,
      name: body.name,
      phone: body.phone,
      email: emailTaken ? null : (body.email ?? null),
      source: b.kind === "online" ? "website" : body.source === "qr" ? "walk_in" : "website",
      sourceDetail: `Form Cepat · ${b.name}`,
      utm: body.utm ?? {},
      tags,
      stage: "new",
      stageChangedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  await tx.insert(contactStageHistory).values({ clinicId: cid, contactId: row!.id, fromStage: null, toStage: "new", mode: "auto", trigger: "quick_registration", actorType: "system", at: now });
  await tx.insert(events).values({ clinicId: cid, type: "contact.created", payload: { contact_id: row!.id, stage: "new" }, createdAt: now });
  return row!.id;
}

export async function submitQuickRegistration(db: Db, slug: string, body: QuickRegistrationInput, now: Date, simulation = false) {
  if (body.website) throw new AuthError(400, "bad_request", "Ada bagian yang belum terisi atau belum sesuai. Mohon periksa kembali.");
  const cid = await clinicId(db, slug);
  return db.withTenant(cid, async (tx) => {
    const [b] = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.slug, body.branch), eq(clinicBranches.active, true)));
    if (!b) throw BRANCH_NOT_FOUND();
    const contactId = await linkContact(tx, cid, b, body, now);
    const [row] = await tx
      .insert(quickRegistrations)
      .values({
        clinicId: cid,
        branchId: b.id,
        contactId,
        name: body.name,
        phone: body.phone,
        email: body.email ?? null,
        service: body.service,
        complaint: body.complaint || null,
        preferredDate: body.preferred_date ?? null,
        preferredTime: body.preferred_time ?? null,
        source: simulation ? "simulation" : body.source,
        utm: body.utm ?? {},
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    // Audit tanpa PII (nama/nomor tidak dicatat).
    await writeAudit(tx, { clinicId: cid, actorType: "system", actorId: null, entity: "quick_registration", entityId: row!.id, action: "quick_registration.create", after: { branch: b.slug, service: body.service, source: row!.source }, at: now });
    return { id: row!.id, ticket: quickTicket(row!.id), branch: publicBranch(b) };
  });
}

type StaffCtx = { db: Db; clinicId: string; staffId: string; now: Date };

const view = (r: Reg, b: Pick<Branch, "slug" | "name">): StaffQuickRegistration => ({
  id: r.id,
  ticket: quickTicket(r.id),
  branch_slug: b.slug,
  branch_name: b.name,
  contact_id: r.contactId,
  name: r.name,
  phone: r.phone,
  email: r.email,
  service: r.service as StaffQuickRegistration["service"],
  complaint: r.complaint,
  preferred_date: r.preferredDate,
  preferred_time: r.preferredTime,
  status: r.status,
  staff_note: r.staffNote,
  source: r.source,
  created_at: r.createdAt.toISOString(),
});

export async function listQuickRegistrations(c: StaffCtx, q: z.infer<typeof quickRegistrationListQuerySchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const branches = await tx.select().from(clinicBranches).orderBy(asc(clinicBranches.sort), asc(clinicBranches.name));
    const counts = await tx
      .select({ branchId: quickRegistrations.branchId, total: sql<number>`count(*)::int`, fresh: sql<number>`count(*) filter (where ${quickRegistrations.status} = 'new')::int` })
      .from(quickRegistrations)
      .groupBy(quickRegistrations.branchId);
    const branch = q.branch ? branches.find((b) => b.slug === q.branch) : undefined;
    if (q.branch && !branch) throw BRANCH_NOT_FOUND();
    const rows = await tx
      .select({ r: quickRegistrations, slug: clinicBranches.slug, name: clinicBranches.name })
      .from(quickRegistrations)
      .innerJoin(clinicBranches, eq(clinicBranches.id, quickRegistrations.branchId))
      .where(and(branch ? eq(quickRegistrations.branchId, branch.id) : undefined, q.status ? eq(quickRegistrations.status, q.status) : undefined))
      .orderBy(desc(quickRegistrations.createdAt), desc(quickRegistrations.id))
      .limit(q.limit);
    return {
      items: rows.map((x) => view(x.r, x)),
      summary: branches.map((b) => {
        const n = counts.find((k) => k.branchId === b.id);
        return { branch_slug: b.slug, branch_name: b.name, kind: b.kind, total: n?.total ?? 0, new: n?.fresh ?? 0 };
      }),
    };
  });
}

export async function updateQuickRegistration(c: StaffCtx, id: string, body: z.infer<typeof quickRegistrationUpdateSchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [before] = await tx.select().from(quickRegistrations).where(eq(quickRegistrations.id, id));
    if (!before) throw new AuthError(404, "registration_not_found", "Pendaftaran ini belum ditemukan di klinik Anda.");
    const [row] = await tx
      .update(quickRegistrations)
      .set({ ...(body.status ? { status: body.status } : {}), ...(body.staff_note !== undefined ? { staffNote: body.staff_note } : {}), updatedAt: c.now })
      .where(eq(quickRegistrations.id, id))
      .returning();
    // Majukan fase lead CRM: sudah dihubungi → contacted (hanya maju dari `new`).
    if (body.status && body.status !== "new" && body.status !== "cancelled" && before.contactId) {
      const [ct] = await tx.select().from(contacts).where(eq(contacts.id, before.contactId));
      if (ct && ct.stage === "new") {
        await tx.update(contacts).set({ stage: "contacted", stageChangedAt: c.now, updatedAt: c.now }).where(eq(contacts.id, ct.id));
        await tx.insert(contactStageHistory).values({ clinicId: c.clinicId, contactId: ct.id, fromStage: "new", toStage: "contacted", mode: "manual", trigger: "quick_registration", actorType: "staff", actorId: c.staffId, at: c.now });
        await tx.insert(events).values({ clinicId: c.clinicId, type: "contact.stage_changed", payload: { contact_id: ct.id, patient_id: ct.patientId, stage: "contacted", previous_stage: "new", mode: "manual" }, createdAt: c.now });
      }
    }
    await writeAudit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: "quick_registration.update", before: { status: before.status }, after: { status: row!.status, note_changed: body.staff_note !== undefined }, at: c.now });
    const [b] = await tx.select({ slug: clinicBranches.slug, name: clinicBranches.name }).from(clinicBranches).where(eq(clinicBranches.id, row!.branchId));
    return view(row!, b!);
  });
}

export const serviceLabel = (s: keyof typeof QUICK_SERVICE_LABELS) => QUICK_SERVICE_LABELS[s];
