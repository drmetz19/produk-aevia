import { and, desc, eq, ilike, or } from "drizzle-orm";
import type { z } from "zod";
import { LEAD_STAGE_INFO, contactIntakeSchema, sourceLabel, type NewPatientIntake, type StaffContact, type staffContactListQuerySchema, type staffStageBodySchema } from "@aevia/core";
import { contactStageHistory, contacts, events, programs, staff, writeAudit, type Db, type Tx } from "@aevia/db";
import { AuthError } from "../auth/otp";
import { changeStage, type Ctx } from "./service";

/** Konteks staf console: klinik dari token, pelaku = staf yang masuk. */
export type StaffCtx = { db: Db; clinicId: string; staffId: string; now: Date };
type Row = typeof contacts.$inferSelect;

const NOT_FOUND = "Data pasien ini belum ditemukan di klinik Anda.";
const asCrm = (c: StaffCtx): Ctx => ({ db: c.db, now: c.now, who: { clinicId: c.clinicId, id: c.staffId, actor: "staff", label: "console" } });

export function staffView(r: Row): StaffContact {
  const parsed = r.intake ? contactIntakeSchema.safeParse(r.intake) : null;
  return {
    id: r.id,
    patient_id: r.patientId,
    name: r.name,
    phone: r.phone,
    email: r.email,
    source: r.source,
    source_label: sourceLabel(r.source),
    stage: r.stage,
    stage_label: LEAD_STAGE_INFO[r.stage].label,
    notes: r.notes,
    intake: parsed?.success ? parsed.data : null,
    created_at: r.createdAt.toISOString(),
  };
}

const audit = (tx: Tx, c: StaffCtx, entityId: string, action: string, after: Record<string, unknown> = {}) =>
  writeAudit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "contact", entityId, action, before: null, after: { via: "console", ...after }, at: c.now });

/**
 * Simpan isi Form Pasien Baru. Nomor WA/email yang sudah tercatat tidak membuat data ganda:
 * 409 contact_exists + id kontak yang ada, supaya form bisa membukanya.
 */
export async function createFromIntake(c: StaffCtx, b: NewPatientIntake) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [dupe] = await tx
      .select({ id: contacts.id, name: contacts.name })
      .from(contacts)
      .where(or(eq(contacts.phone, b.phone), b.email ? eq(contacts.email, b.email) : undefined));
    if (dupe) throw new AuthError(409, "contact_exists", `Pasien dengan nomor atau email ini sudah tercatat${dupe.name ? ` atas nama ${dupe.name}` : ""}.`, { contact_id: dupe.id });

    let programName: string | null = null;
    if (b.program_id) {
      const [p] = await tx.select({ name: programs.name }).from(programs).where(eq(programs.id, b.program_id));
      if (!p) throw new AuthError(400, "program_not_found", "Program ini belum ditemukan di klinik Anda.");
      programName = p.name;
    }
    const [me] = await tx.select({ name: staff.name }).from(staff).where(eq(staff.id, c.staffId));

    const intake = contactIntakeSchema.parse({
      concerns: b.concerns,
      duration: b.duration,
      severity: b.severity,
      treatments: b.treatments,
      goals: b.goals,
      program_id: b.program_id,
      program_name: programName,
      recorded_by: me?.name ?? null,
      recorded_at: c.now.toISOString(),
      consent_recorded: true,
    });

    const [row] = await tx
      .insert(contacts)
      .values({
        clinicId: c.clinicId,
        name: b.name,
        phone: b.phone,
        email: b.email ?? null,
        source: b.source,
        sourceDetail: "Form Pasien Baru",
        tags: ["form-admin"],
        notes: b.notes || null,
        intake,
        createdByStaffId: c.staffId,
        stage: "new",
        stageChangedAt: c.now,
        createdAt: c.now,
        updatedAt: c.now,
      })
      .returning();
    await tx.insert(contactStageHistory).values({ clinicId: c.clinicId, contactId: row!.id, fromStage: null, toStage: "new", mode: "manual", trigger: "console", actorType: "staff", actorId: c.staffId, at: c.now });
    await audit(tx, c, row!.id, "staff.contact.create", { source: b.source, concerns: intake.concerns.length });
    await tx.insert(events).values({ clinicId: c.clinicId, type: "contact.created", payload: { contact_id: row!.id, stage: "new" }, createdAt: c.now });
    return { contact: staffView(row!) };
  });
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Daftar Pasien baru: terbaru di atas; cari nama atau nomor. */
export async function listRecent(c: StaffCtx, q: z.infer<typeof staffContactListQuerySchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    let where;
    if (q.q && q.q.length >= 2) {
      const digits = q.q.replace(/\D/g, "").replace(/^0/, "");
      where = or(ilike(contacts.name, `%${likeEscape(q.q)}%`), digits.length >= 4 ? ilike(contacts.phone, `%${digits}%`) : undefined);
    }
    const rows = await tx.select().from(contacts).where(where).orderBy(desc(contacts.createdAt), desc(contacts.id)).limit(q.limit);
    return { contacts: rows.map(staffView) };
  });
}

export async function getOne(c: StaffCtx, id: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [row] = await tx.select().from(contacts).where(eq(contacts.id, id));
    if (!row) throw new AuthError(404, "contact_not_found", NOT_FOUND);
    return { contact: staffView(row) };
  });
}

/** Intake admin untuk pasien yang sudah punya akun (kontak tertaut lewat email yang sama). */
export async function forPatient(c: StaffCtx, patientId: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [row] = await tx.select().from(contacts).where(and(eq(contacts.patientId, patientId)));
    return { contact: row ? staffView(row) : null };
  });
}

/** Admin menandai sudah dihubungi, tidak lanjut (dengan alasan), atau kembali ke baru. */
export async function setStage(c: StaffCtx, id: string, b: z.infer<typeof staffStageBodySchema>) {
  await changeStage(asCrm(c), id, b.stage === "lost" ? { stage: "lost", lost_reason: b.lost_reason } : { stage: b.stage });
  return getOne(c, id);
}
