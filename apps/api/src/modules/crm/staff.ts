import { and, desc, eq, isNotNull, like, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { LEAD_STAGE_INFO, contactIntakeSchema, sourceLabel, type NewPatientIntake, type StaffContact, type staffContactListQuerySchema, type staffStageBodySchema } from "@aevia/core";
import { auditLogs, contactStageHistory, contacts, events, staff, type Db } from "@aevia/db";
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


/**
 * Simpan isi Form Pasien Baru. Nomor WA/email yang sudah tercatat tidak membuat data ganda:
 * 409 contact_exists + id kontak yang ada, supaya form bisa membukanya.
 */
export async function createFromIntake(c: StaffCtx, b: NewPatientIntake) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [dupe] = await tx
      .select({ id: contacts.id, name: contacts.name })
      .from(contacts)
      .where(and(eq(contacts.clinicId, c.clinicId), or(eq(contacts.phone, b.phone), b.email ? eq(contacts.email, b.email) : undefined)));
    if (dupe) throw new AuthError(409, "contact_exists", `Pasien dengan nomor atau email ini sudah tercatat${dupe.name ? ` atas nama ${dupe.name}` : ""}.`, { contact_id: dupe.id });

    const [me] = await tx.select({ name: staff.name }).from(staff).where(and(eq(staff.clinicId, c.clinicId), eq(staff.id, c.staffId)));

    const intake = contactIntakeSchema.parse({
      form: b.form,
      complaint: b.complaint,
      medical_record: b.medical_record,
      links: b.links,
      recorded_by: me?.name ?? null,
      recorded_at: c.now.toISOString(),
      consent_recorded: true,
    });

    // D1 tidak punya transaksi interaktif: semua penulisan dikirim sekaligus dalam satu batch (atomik).
    const id = crypto.randomUUID();
    const [inserted] = await tx.batch([
      tx
        .insert(contacts)
        .values({
          id,
          clinicId: c.clinicId,
          name: b.name,
          phone: b.phone,
          email: b.email ?? null,
          source: b.source,
          sourceDetail: "Form pasien baru (simple)",
          tags: ["form-admin"],
          notes: b.notes || null,
          intake,
          createdByStaffId: c.staffId,
          stage: "new",
          stageChangedAt: c.now,
          createdAt: c.now,
          updatedAt: c.now,
        })
        .returning(),
      tx.insert(contactStageHistory).values({ clinicId: c.clinicId, contactId: id, fromStage: null, toStage: "new", mode: "manual", trigger: "console", actorType: "staff", actorId: c.staffId, at: c.now }),
      tx.insert(auditLogs).values({ clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "contact", entityId: id, action: "staff.contact.create", before: null, after: { via: "console", form: intake.form, links: intake.links.length }, at: c.now }),
      tx.insert(events).values({ clinicId: c.clinicId, type: "contact.created", payload: { contact_id: id, stage: "new" }, createdAt: c.now }),
    ]);
    const row = inserted[0];
    return { contact: staffView(row!) };
  });
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Daftar Pasien baru: terbaru di atas; cari nama atau nomor. */
export async function listRecent(c: StaffCtx, q: z.infer<typeof staffContactListQuerySchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    let where;
    // Kontak yang terbentuk otomatis saat pasien login OTP belum punya nama/telepon/intake: tidak ada yang bisa dilihat dokter.
    const terisi = q.terisi ? or(isNotNull(contacts.name), isNotNull(contacts.phone), isNotNull(contacts.intake)) : undefined;
    if (q.q && q.q.length >= 2) {
      const digits = q.q.replace(/\D/g, "").replace(/^0/, "");
      // LIKE di SQLite tidak membedakan huruf besar/kecil untuk huruf latin.
      where = or(sql`${contacts.name} like ${`%${likeEscape(q.q)}%`} escape '\\'`, digits.length >= 4 ? like(contacts.phone, `%${digits}%`) : undefined);
    }
    const rows = await tx.select().from(contacts).where(and(eq(contacts.clinicId, c.clinicId), where, terisi)).orderBy(desc(contacts.createdAt), desc(contacts.id)).limit(q.limit);
    return { contacts: rows.map(staffView) };
  });
}

export async function getOne(c: StaffCtx, id: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [row] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.id, id)));
    if (!row) throw new AuthError(404, "contact_not_found", NOT_FOUND);
    return { contact: staffView(row) };
  });
}

/** Intake admin untuk pasien yang sudah punya akun (kontak tertaut lewat email yang sama). */
export async function forPatient(c: StaffCtx, patientId: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [row] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.patientId, patientId)));
    return { contact: row ? staffView(row) : null };
  });
}

/** Admin menandai sudah dihubungi, tidak lanjut (dengan alasan), atau kembali ke baru. */
export async function setStage(c: StaffCtx, id: string, b: z.infer<typeof staffStageBodySchema>) {
  await changeStage(asCrm(c), id, b.stage === "lost" ? { stage: "lost", lost_reason: b.lost_reason } : { stage: b.stage });
  return getOne(c, id);
}
