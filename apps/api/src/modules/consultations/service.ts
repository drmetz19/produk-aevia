import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { VOUCHER_ERRORS, beautyContextLine, draftPrep, prepSchema, resultSchema, type ConsultationRequestView, type Prep, type StoredAnswer } from "@aevia/core";
import { assessmentAnswers, assessments, auditLogs, consultationRequests, consultations, emitEvent, programs, voucherRedemptions, vouchers, type Db, type Tx } from "@aevia/db";
import { AuthError } from "../auth/otp";
import { beautySnapshotFor } from "../connectors/context";

type Ctx = { db: Db; clinicId: string; patientId: string; now: Date };

export async function buildDraft(c: Ctx): Promise<{ prep: Prep; status: "draft"; from_assessment: boolean }> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const ext = await beautySnapshotFor(tx, c.clinicId, c.patientId);
    const extra = ext.beautycode ? beautyContextLine(ext.beautycode) : "";
    const [a] = await tx
      .select()
      .from(assessments)
      .where(and(eq(assessments.clinicId, c.clinicId), eq(assessments.patientId, c.patientId), eq(assessments.status, "completed")))
      .orderBy(desc(assessments.completedAt))
      .limit(1);
    if (!a?.result) return { prep: draftPrep(null, [], extra), status: "draft" as const, from_assessment: false };
    const rows = await tx.select().from(assessmentAnswers).where(and(eq(assessmentAnswers.clinicId, c.clinicId), eq(assessmentAnswers.assessmentId, a.id)));
    const answers: StoredAnswer[] = rows.map((r) => ({ question_id: r.questionId, value: r.value, text: r.text }));
    return { prep: draftPrep(resultSchema.parse(a.result), answers, extra), status: "draft" as const, from_assessment: true };
  });
}

export function toView(
  r: typeof consultationRequests.$inferSelect,
  programName: string,
  k: typeof consultations.$inferSelect | null,
): ConsultationRequestView {
  return {
    id: r.id,
    status: r.status,
    program_id: r.programId,
    program_name: programName,
    created_at: r.createdAt.toISOString(),
    prep: prepSchema.parse(r.prep),
    consultation: k
      ? { id: k.id, scheduled_at: k.scheduledAt.toISOString(), meeting_url: k.meetingUrl, status: k.status }
      : null,
  };
}

const isUniqueViolation = (e: unknown): boolean => {
  for (let x = e as { message?: string; cause?: unknown } | undefined, i = 0; x && i < 4; x = x.cause as typeof x, i++) {
    if (/UNIQUE constraint failed/i.test(String(x.message ?? ""))) return true;
  }
  return false;
};

const voucherError = (code: keyof typeof VOUCHER_ERRORS) => new AuthError(VOUCHER_ERRORS[code][0], code, VOUCHER_ERRORS[code][1]);

/**
 * `audit` (opsional) dijalankan di transaksi yang sama, mis. untuk permintaan lewat API integrasi.
 * Voucher: bila program ber-akses voucher kode wajib (kecuali `enforceVoucher: false`, mis. permintaan dari sistem klinik);
 * kode yang diisi ditukar atomik di transaksi yang sama — galat apa pun membatalkan pembuatan permintaan.
 */
export async function createRequest(
  c: Ctx,
  programId: string,
  prep: Prep,
  audit?: (tx: Tx, row: typeof consultationRequests.$inferSelect) => Promise<void>,
  voucher: { code?: string; enforce?: boolean } = {},
) {
  const code = voucher.code?.trim().toUpperCase() || null;
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [p] = await tx.select().from(programs).where(and(eq(programs.clinicId, c.clinicId), eq(programs.id, programId), eq(programs.active, true)));
    if (!p) throw new AuthError(404, "program_not_found", "Program yang Anda pilih belum ditemukan di klinik ini.");
    const [dupe] = await tx
      .select({ id: consultationRequests.id })
      .from(consultationRequests)
      .where(
        and(
          eq(consultationRequests.clinicId, c.clinicId),
          eq(consultationRequests.patientId, c.patientId),
          eq(consultationRequests.programId, programId),
          eq(consultationRequests.status, "submitted"),
        ),
      );
    if (dupe) {
      throw new AuthError(409, "request_exists", "Permintaan untuk program ini sudah kami terima dan sedang ditinjau tim klinik.");
    }
    if (!code && p.access === "voucher" && voucher.enforce !== false) throw voucherError("voucher_required");
    const [v] = code ? await tx.select().from(vouchers).where(and(eq(vouchers.clinicId, c.clinicId), eq(vouchers.code, code))) : [];
    if (code) {
      if (!v || !v.active) throw voucherError("voucher_invalid");
      if (v.expiresAt && v.expiresAt.getTime() <= c.now.getTime()) throw voucherError("voucher_expired");
      if (v.programId && v.programId !== programId) throw voucherError("voucher_not_for_program");
      const [used] = await tx
        .select({ id: voucherRedemptions.id })
        .from(voucherRedemptions)
        .where(and(eq(voucherRedemptions.clinicId, c.clinicId), eq(voucherRedemptions.voucherId, v.id), eq(voucherRedemptions.patientId, c.patientId)));
      if (used) throw voucherError("voucher_already_used");
      if (v.maxUses !== null && v.usedCount >= v.maxUses) throw voucherError("voucher_exhausted");
    }
    const [a] = await tx
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.clinicId, c.clinicId), eq(assessments.patientId, c.patientId), eq(assessments.status, "completed")))
      .orderBy(desc(assessments.completedAt))
      .limit(1);
    // D1 tanpa transaksi interaktif: kuota voucher diklaim dengan satu UPDATE bersyarat (pengganti SELECT … FOR UPDATE),
    // lalu permintaan + redemption + audit ditulis dalam satu batch atomik. Bila batch gagal, klaim kuota dikembalikan.
    let usedBefore = 0;
    if (v) {
      const [claimed] = await tx
        .update(vouchers)
        .set({ usedCount: sql`${vouchers.usedCount} + 1` })
        .where(
          and(
            eq(vouchers.clinicId, c.clinicId),
            eq(vouchers.id, v.id),
            eq(vouchers.active, true),
            or(isNull(vouchers.maxUses), lt(vouchers.usedCount, vouchers.maxUses)),
          ),
        )
        .returning({ usedCount: vouchers.usedCount });
      if (!claimed) throw voucherError("voucher_exhausted");
      usedBefore = claimed.usedCount - 1;
    }
    const requestId = crypto.randomUUID();
    const insertRequest = tx
      .insert(consultationRequests)
      .values({ id: requestId, clinicId: c.clinicId, patientId: c.patientId, programId, assessmentId: a?.id ?? null, prep, createdAt: c.now })
      .returning();
    let row: typeof consultationRequests.$inferSelect | undefined;
    try {
      if (v) {
        const [inserted] = await tx.batch([
          insertRequest,
          tx.insert(voucherRedemptions).values({ clinicId: c.clinicId, voucherId: v.id, patientId: c.patientId, requestId, at: c.now }),
          tx.insert(auditLogs).values({
            clinicId: c.clinicId,
            actorType: "patient",
            actorId: c.patientId,
            entity: "voucher",
            entityId: v.id,
            action: "voucher.redeem",
            before: { used_count: usedBefore },
            after: { used_count: usedBefore + 1, request_id: requestId, program_id: programId },
            at: c.now,
          }),
        ]);
        row = inserted[0];
      } else {
        [row] = await insertRequest;
      }
    } catch (e) {
      if (v) {
        await tx
          .update(vouchers)
          .set({ usedCount: sql`${vouchers.usedCount} - 1` })
          .where(and(eq(vouchers.clinicId, c.clinicId), eq(vouchers.id, v.id)));
        if (isUniqueViolation(e)) throw voucherError("voucher_already_used");
      }
      throw e;
    }
    await emitEvent(tx, {
      clinicId: c.clinicId,
      type: "consultation.requested",
      payload: { request_id: requestId, patient_id: c.patientId, program_id: programId },
      createdAt: c.now,
    });
    if (audit) await audit(tx, row!);
    return toView(row!, p.name, null);
  });
}

export async function myRequests(c: Ctx): Promise<ConsultationRequestView[]> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const rows = await tx
      .select({ r: consultationRequests, p: programs.name, k: consultations })
      .from(consultationRequests)
      .innerJoin(programs, and(eq(programs.id, consultationRequests.programId), eq(programs.clinicId, c.clinicId)))
      .leftJoin(consultations, and(eq(consultations.requestId, consultationRequests.id), eq(consultations.clinicId, c.clinicId)))
      .where(and(eq(consultationRequests.clinicId, c.clinicId), eq(consultationRequests.patientId, c.patientId)))
      .orderBy(desc(consultationRequests.createdAt));
    return rows.map((x) => toView(x.r, x.p, x.k));
  });
}

export type { Tx };
