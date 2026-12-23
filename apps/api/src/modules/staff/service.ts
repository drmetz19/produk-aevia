import { and, asc, desc, eq, notInArray, sql } from "drizzle-orm";
import { HIDDEN_REASON, prepSchema, type ConsultationUpdateBody, type Prep } from "@aevia/core";
import {
  assessments,
  consents,
  consultationRequests,
  consultations,
  patients,
  programs,
  staff,
  voucherRedemptions,
  vouchers,
  emitEvent,
  writeAudit,
  type Db,
  type Tx,
} from "@aevia/db";
import { AuthError } from "../auth/otp";
import { toView } from "../consultations/service";
import { beautySnapshotFor } from "../connectors/context";

type Ctx = { db: Db; clinicId: string; staffId: string; now: Date; role?: string };
type ConsultationRow = typeof consultations.$inferSelect;

const hasConsent = (clinicId: string) =>
  sql<boolean>`exists (select 1 from ${consents} c where c."clinic_id" = ${clinicId} and c.patient_id = ${consultationRequests.patientId} and c.scope = 'assessment' and c.granted_at is not null and c.revoked_at is null)`;

export async function queue(c: Ctx) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const rows = await tx
      .select({
        r: consultationRequests,
        email: patients.email,
        program: programs.name,
        visible: hasConsent(c.clinicId),
        flagged: assessments.flagged,
        scheduled: consultations.scheduledAt,
        voucher: vouchers.code,
      })
      .from(consultationRequests)
      .innerJoin(patients, and(eq(patients.id, consultationRequests.patientId), eq(patients.clinicId, c.clinicId)))
      .innerJoin(programs, and(eq(programs.id, consultationRequests.programId), eq(programs.clinicId, c.clinicId)))
      .leftJoin(assessments, and(eq(assessments.id, consultationRequests.assessmentId), eq(assessments.clinicId, c.clinicId)))
      .leftJoin(consultations, and(eq(consultations.requestId, consultationRequests.id), eq(consultations.clinicId, c.clinicId)))
      .leftJoin(voucherRedemptions, and(eq(voucherRedemptions.requestId, consultationRequests.id), eq(voucherRedemptions.clinicId, c.clinicId)))
      .leftJoin(vouchers, and(eq(vouchers.id, voucherRedemptions.voucherId), eq(vouchers.clinicId, c.clinicId)))
      .where(eq(consultationRequests.clinicId, c.clinicId))
      .orderBy(
        sql`case ${consultationRequests.status} when 'submitted' then 0 else 1 end`,
        asc(consultationRequests.createdAt),
      );
    return rows.map((x) => ({
      id: x.r.id,
      status: x.r.status,
      created_at: x.r.createdAt.toISOString(),
      patient_id: x.r.patientId,
      patient_email: x.email,
      program_name: x.program,
      assessment_visible: Boolean(x.visible),
      flagged: x.visible ? (x.flagged ?? false) : null,
      scheduled_at: x.scheduled ? x.scheduled.toISOString() : null,
      voucher_code: x.voucher ?? null,
    }));
  });
}

export async function patientDetail(c: Ctx, patientId: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [p] = await tx.select().from(patients).where(and(eq(patients.clinicId, c.clinicId), eq(patients.id, patientId)));
    if (!p) throw new AuthError(404, "patient_not_found", "Pasien yang Anda cari belum ditemukan di klinik ini.");
    const [consent] = await tx
      .select()
      .from(consents)
      .where(and(eq(consents.clinicId, c.clinicId), eq(consents.patientId, p.id), eq(consents.scope, "assessment")));
    const visible = Boolean(consent?.grantedAt && !consent.revokedAt);
    const [a] = visible
      ? await tx
          .select()
          .from(assessments)
          .where(and(eq(assessments.clinicId, c.clinicId), eq(assessments.patientId, p.id), eq(assessments.status, "completed")))
          .orderBy(desc(assessments.completedAt))
          .limit(1)
      : [];
    const reqs = await tx
      .select({ r: consultationRequests, p: programs.name, k: consultations, voucher: vouchers.code, pro: { id: staff.id, name: staff.name } })
      .from(consultationRequests)
      .innerJoin(programs, and(eq(programs.id, consultationRequests.programId), eq(programs.clinicId, c.clinicId)))
      .leftJoin(consultations, and(eq(consultations.requestId, consultationRequests.id), eq(consultations.clinicId, c.clinicId)))
      .leftJoin(staff, and(eq(staff.id, consultations.professionalId), eq(staff.clinicId, c.clinicId)))
      .leftJoin(voucherRedemptions, and(eq(voucherRedemptions.requestId, consultationRequests.id), eq(voucherRedemptions.clinicId, c.clinicId)))
      .leftJoin(vouchers, and(eq(vouchers.id, voucherRedemptions.voucherId), eq(vouchers.clinicId, c.clinicId)))
      .where(and(eq(consultationRequests.clinicId, c.clinicId), eq(consultationRequests.patientId, p.id)))
      .orderBy(desc(consultationRequests.createdAt));
    const external = await beautySnapshotFor(tx, c.clinicId, p.id);
    return {
      patient: { id: p.id, email: p.email, created_at: p.createdAt.toISOString() },
      external_context: external,
      assessment_visible: visible,
      hidden_reason: visible ? null : HIDDEN_REASON,
      assessment: a
        ? { id: a.id, flagged: a.flagged, completed_at: a.completedAt?.toISOString() ?? null, result: a.result }
        : null,
      requests: reqs.map((x) => {
        const v = toView(x.r, x.p, x.k);
        return {
          id: v.id,
          status: v.status,
          program_name: v.program_name,
          created_at: v.created_at,
          prep: visible ? (v.prep as Prep) : null,
          consultation: v.consultation ? { ...v.consultation, professional: x.pro?.id ? { id: x.pro.id, name: x.pro.name } : null } : null,
          voucher_code: x.voucher ?? null,
        };
      }),
    };
  });
}

const badProfessional = () =>
  new AuthError(400, "bad_professional", "Staf yang dipilih tidak dapat ditugaskan. Pilih profesional yang masih aktif di klinik ini.");

/**
 * Hanya profesional aktif di klinik yang sama yang dapat ditugaskan: halaman konsultasi (SOAP, foto, resep, rencana)
 * memang khusus peran profesional, jadi admin klinik tidak dapat menjalankan konsultasi.
 */
async function assignableProfessional(tx: Tx, clinicId: string, id: string) {
  const [s] = await tx.select().from(staff).where(and(eq(staff.clinicId, clinicId), eq(staff.id, id)));
  if (!s || !s.active || s.role !== "professional") throw badProfessional();
  return s;
}

/** Pilihan "Staf yang ditugaskan": profesional aktif klinik ini (tanpa email). */
export async function assignableStaff(c: Ctx) {
  return c.db.withTenant(c.clinicId, async (tx) =>
    (
      await tx
        .select({ id: staff.id, name: staff.name, role: staff.role })
        .from(staff)
        .where(and(eq(staff.clinicId, c.clinicId), eq(staff.active, true), eq(staff.role, "professional")))
        .orderBy(asc(staff.name))
    ).map((s) => ({ id: s.id, name: s.name, role: s.role })),
  );
}

export async function acceptRequest(c: Ctx, requestId: string, body: { scheduled_at: string; meeting_url: string; professional_id?: string }) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [row] = await tx
      .select({ r: consultationRequests, p: programs.name })
      .from(consultationRequests)
      .innerJoin(programs, and(eq(programs.id, consultationRequests.programId), eq(programs.clinicId, c.clinicId)))
      .where(and(eq(consultationRequests.clinicId, c.clinicId), eq(consultationRequests.id, requestId)));
    if (!row) throw new AuthError(404, "request_not_found", "Permintaan konsultasi ini belum ditemukan.");
    if (row.r.status !== "submitted") {
      throw new AuthError(409, "request_decided", "Permintaan ini sudah ditanggapi sebelumnya.");
    }
    const when = new Date(body.scheduled_at);
    if (when.getTime() <= c.now.getTime()) throw badSchedule();
    const professionalId = body.professional_id ? (await assignableProfessional(tx, c.clinicId, body.professional_id)).id : c.staffId;
    // Klaim bersyarat (status masih submitted): dua penerimaan bersamaan tidak bisa sama-sama lolos.
    const [updated] = await tx
      .update(consultationRequests)
      .set({ status: "accepted", decidedAt: c.now })
      .where(and(eq(consultationRequests.clinicId, c.clinicId), eq(consultationRequests.id, requestId), eq(consultationRequests.status, "submitted")))
      .returning();
    if (!updated) throw new AuthError(409, "request_decided", "Permintaan ini sudah ditanggapi sebelumnya.");
    const [k] = await tx
      .insert(consultations)
      .values({
        clinicId: c.clinicId,
        requestId,
        patientId: row.r.patientId,
        professionalId,
        scheduledAt: when,
        meetingUrl: body.meeting_url,
        createdAt: c.now,
      })
      .returning();
    await emitEvent(tx, {
      clinicId: c.clinicId,
      type: "consultation.accepted",
      payload: { request_id: requestId, consultation_id: k!.id, patient_id: row.r.patientId },
      createdAt: c.now,
    });
    return toView(updated, row.p, k!);
  });
}

const badSchedule = () => new AuthError(400, "bad_schedule", "Jadwal konsultasi sebaiknya di waktu yang akan datang.");

const snap = (k: ConsultationRow, proName: string | null) => ({
  professional_id: k.professionalId,
  professional_name: proName,
  scheduled_at: k.scheduledAt.toISOString(),
  meeting_url: k.meetingUrl,
});

/**
 * Ubah staf yang ditugaskan, jadwal, atau tautan pertemuan. Hanya isian yang dikirim (dan memang berbeda) yang berubah.
 * Boleh: admin klinik, atau profesional yang sedang ditugaskan (mis. menyerahkan ke rekan). Profesional lain ditolak.
 * Konsultasi yang sudah selesai atau dibatalkan tidak dapat diubah.
 */
export async function updateConsultation(c: Ctx, id: string, body: ConsultationUpdateBody) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [k] = await tx.select().from(consultations).where(and(eq(consultations.clinicId, c.clinicId), eq(consultations.id, id)));
    if (!k) throw new AuthError(404, "consultation_not_found", "Konsultasi ini belum ditemukan di klinik Anda.");
    if (c.role !== "clinic_admin" && k.professionalId !== c.staffId) {
      throw new AuthError(403, "not_assigned", "Hanya staf yang ditugaskan atau admin klinik yang dapat mengubah konsultasi ini.");
    }
    if (k.status === "completed" || k.status === "cancelled") {
      throw new AuthError(409, "consultation_closed", "Konsultasi ini sudah selesai atau dibatalkan, jadi tidak dapat diubah lagi.");
    }
    const nameOf = async (sid: string) =>
      (await tx.select({ name: staff.name }).from(staff).where(and(eq(staff.clinicId, c.clinicId), eq(staff.id, sid))))[0]?.name ?? null;
    const patch: Partial<Pick<ConsultationRow, "professionalId" | "scheduledAt" | "meetingUrl">> = {};
    let newName: string | null = null;
    if (body.professional_id !== undefined && body.professional_id !== k.professionalId) {
      const p = await assignableProfessional(tx, c.clinicId, body.professional_id);
      patch.professionalId = p.id;
      newName = p.name;
    }
    if (body.scheduled_at !== undefined) {
      const when = new Date(body.scheduled_at);
      if (when.getTime() !== k.scheduledAt.getTime()) {
        if (when.getTime() <= c.now.getTime()) throw badSchedule();
        patch.scheduledAt = when;
      }
    }
    if (body.meeting_url !== undefined && body.meeting_url !== k.meetingUrl) patch.meetingUrl = body.meeting_url;

    const oldName = await nameOf(k.professionalId);
    if (!Object.keys(patch).length) return staffConsultation(k, oldName);
    const [row] = await tx
      .update(consultations)
      .set(patch)
      // Syarat diulang saat menulis: kalau status atau penugasan berubah sejak dibaca, perubahan ini tidak ikut tertulis.
      .where(
        and(
          eq(consultations.clinicId, c.clinicId),
          eq(consultations.id, id),
          notInArray(consultations.status, ["completed", "cancelled"]),
          ...(c.role === "clinic_admin" ? [] : [eq(consultations.professionalId, c.staffId)]),
        ),
      )
      .returning();
    if (!row) throw new AuthError(409, "consultation_changed", "Konsultasi ini baru saja diubah orang lain. Muat ulang halaman, lalu coba lagi.");
    const before = snap(k, oldName);
    const after = snap(row!, patch.professionalId ? newName : oldName);
    const keys = (Object.keys(before) as (keyof typeof before)[]).filter((x) => before[x] !== after[x]);
    await writeAudit(tx, {
      clinicId: c.clinicId,
      actorType: "staff",
      actorId: c.staffId,
      entity: "consultation",
      entityId: id,
      action: "consultation.update",
      before: Object.fromEntries(keys.map((x) => [x, before[x]])),
      after: Object.fromEntries(keys.map((x) => [x, after[x]])),
      at: c.now,
    });
    await emitEvent(tx, {
      clinicId: c.clinicId,
      type: "consultation.updated",
      payload: { consultation_id: id, request_id: k.requestId, patient_id: k.patientId, changed: keys.filter((x) => x !== "professional_name").join(",") },
      createdAt: c.now,
    });
    return staffConsultation(row!, after.professional_name);
  });
}

const staffConsultation = (k: ConsultationRow, proName: string | null) => ({
  id: k.id,
  scheduled_at: k.scheduledAt.toISOString(),
  meeting_url: k.meetingUrl,
  status: k.status,
  professional: proName !== null ? { id: k.professionalId, name: proName } : null,
});

export { prepSchema };
