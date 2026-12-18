import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { assessments, carePlans, consultationRequests, consultations, contactStageHistory, contacts, events, patients, quickRegistrations } from "./schema";

/**
 * Sinkron CRM otomatis (dijalankan aplikasi dalam transaksi yang sama; D1/SQLite tidak punya trigger prosedural).
 * - onPatientCreated: pasien baru → kontak dibuat/ditautkan (email sama) dengan fase yang dibuktikan datanya.
 * - emitEvent: catat event outbox, lalu naikkan fase kontak bila event-nya penanda fase.
 * Semua kueri menyaring clinic_id supaya lolos penjaga tenant.
 */

const RANK: Record<string, number> = {
  lost: 0,
  new: 1,
  contacted: 2,
  registered: 3,
  assessed: 4,
  consultation_requested: 5,
  consultation_scheduled: 6,
  consulted: 7,
  won: 8,
};
const rank = (s: string) => RANK[s] ?? -1;
type Stage = (typeof contacts.$inferSelect)["stage"];

async function exists(tx: Tx, q: Promise<unknown[]>) {
  return (await q).length > 0;
}

/** Fase tertinggi yang dibuktikan data pasien. */
export async function patientLeadStage(tx: Tx, clinicId: string, patientId: string): Promise<Stage> {
  const lim = <T>(q: { limit(n: number): Promise<T[]> }) => q.limit(1);
  if (await exists(tx, lim(tx.select({ x: carePlans.id }).from(carePlans).where(and(eq(carePlans.clinicId, clinicId), eq(carePlans.patientId, patientId), inArray(carePlans.status, ["signed", "superseded"]))))))
    return "won";
  if (await exists(tx, lim(tx.select({ x: consultations.id }).from(consultations).where(and(eq(consultations.clinicId, clinicId), eq(consultations.patientId, patientId), eq(consultations.status, "completed"))))))
    return "consulted";
  if (await exists(tx, lim(tx.select({ x: consultations.id }).from(consultations).where(and(eq(consultations.clinicId, clinicId), eq(consultations.patientId, patientId)))))) return "consultation_scheduled";
  if (await exists(tx, lim(tx.select({ x: consultationRequests.id }).from(consultationRequests).where(and(eq(consultationRequests.clinicId, clinicId), eq(consultationRequests.patientId, patientId))))))
    return "consultation_requested";
  if (await exists(tx, lim(tx.select({ x: assessments.id }).from(assessments).where(and(eq(assessments.clinicId, clinicId), eq(assessments.patientId, patientId), eq(assessments.status, "completed"))))))
    return "assessed";
  return "registered";
}

async function autoAdvance(tx: Tx, clinicId: string, contactId: string, target: Stage, trigger: string, at: Date) {
  const [c] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, clinicId), eq(contacts.id, contactId)));
  if (!c) return;
  if (c.stage !== "lost" && rank(target) <= rank(c.stage)) return;
  // dibuka kembali dari lost: kembali ke fase tertinggi yang dibuktikan data pasien
  if (c.stage === "lost" && c.patientId) {
    const proven = await patientLeadStage(tx, clinicId, c.patientId);
    if (rank(proven) > rank(target)) target = proven;
  }
  // Bersyarat pada fase lama: bila permintaan lain sudah mengubahnya, tidak menimpa.
  const upd = await tx
    .update(contacts)
    .set({ stage: target, stageChangedAt: at, lostReason: null, updatedAt: at })
    .where(and(eq(contacts.clinicId, clinicId), eq(contacts.id, contactId), eq(contacts.stage, c.stage)))
    .returning({ id: contacts.id });
  if (!upd.length) return;
  await tx.batch([
    tx.insert(contactStageHistory).values({ clinicId, contactId, fromStage: c.stage, toStage: target, mode: "auto", trigger, at }),
    tx.insert(events).values({ clinicId, type: "contact.stage_changed", payload: { contact_id: contactId, patient_id: c.patientId, stage: target, previous_stage: c.stage, mode: "auto" }, createdAt: at }),
  ]);
}

/** Kontak untuk pasien ini: yang sudah tertaut, kontak lama dengan email sama, atau kontak baru. */
export async function contactForPatient(tx: Tx, clinicId: string, patientId: string, at: Date, trigger: string, emit: boolean): Promise<string | null> {
  const [linked] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.clinicId, clinicId), eq(contacts.patientId, patientId)));
  if (linked) return linked.id;
  const [p] = await tx.select().from(patients).where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)));
  if (!p) return null;
  const st = await patientLeadStage(tx, clinicId, patientId);
  const email = p.email.toLowerCase();
  const [cand] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.clinicId, clinicId), eq(contacts.email, email), isNull(contacts.patientId)));
  // Email di kontak belum tentu terverifikasi (bisa dari form/CRM). Kontak yang sudah punya kunjungan Form Cepat
  // (berisi hasil analisa) TIDAK diadopsi lewat email; tautkan manual oleh staf bila memang orang yang sama.
  const [visit] = cand ? await tx.select({ id: quickRegistrations.id }).from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, clinicId), eq(quickRegistrations.contactId, cand.id))).limit(1) : [];
  const byEmail = visit ? undefined : cand;
  if (byEmail) {
    await tx
      .update(contacts)
      .set({ patientId, name: sql`coalesce(${contacts.name}, ${p.name})`, updatedAt: at })
      .where(and(eq(contacts.clinicId, clinicId), eq(contacts.id, byEmail.id)));
    await autoAdvance(tx, clinicId, byEmail.id, st, trigger, at);
    return byEmail.id;
  }
  const [taken] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.clinicId, clinicId), eq(contacts.email, email))).limit(1);
  const id = crypto.randomUUID();
  const ins = tx.insert(contacts).values({ id, clinicId, patientId, name: p.name, email: taken ? null : email, source: "aevia", stage: st, stageChangedAt: at, createdAt: at, updatedAt: at });
  const hist = tx.insert(contactStageHistory).values({ clinicId, contactId: id, fromStage: null, toStage: st, mode: "auto", trigger, at });
  try {
    if (emit) await tx.batch([ins, hist, tx.insert(events).values({ clinicId, type: "contact.created", payload: { contact_id: id, patient_id: patientId, stage: st }, createdAt: at })]);
    else await tx.batch([ins, hist]);
  } catch (e) {
    // Dua permintaan serentak untuk pasien yang sama: indeks unik contacts.patient_id menolak yang kedua (batch atomik, tanpa sisa).
    const [won] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.clinicId, clinicId), eq(contacts.patientId, patientId)));
    if (!won) throw e;
    return won.id;
  }
  return id;
}

/** Panggil setelah baris pasien baru tersimpan (pengganti trigger patients_contact). */
export function onPatientCreated(tx: Tx, clinicId: string, patientId: string, at: Date) {
  return contactForPatient(tx, clinicId, patientId, at, "patient.registered", true);
}

function stageForEvent(type: string, payload: Record<string, unknown>): Stage | null {
  switch (type) {
    case "assessment.completed":
      return "assessed";
    case "consultation.requested":
      return "consultation_requested";
    case "consultation.accepted":
      return "consultation_scheduled";
    case "plan.approved":
      return "won";
    case "consultation.status_changed":
      return payload.status === "completed" ? "consulted" : null;
    default:
      return null;
  }
}

/** Catat event outbox + sinkron fase CRM (pengganti trigger events_contact_stage). Pakai ini, bukan insert(events) langsung. */
export async function emitEvent(tx: Tx, e: { clinicId: string; type: string; payload: Record<string, unknown>; createdAt?: Date }) {
  const at = e.createdAt ?? new Date();
  await tx.insert(events).values({ clinicId: e.clinicId, type: e.type, payload: e.payload, createdAt: at });
  const target = stageForEvent(e.type, e.payload);
  const patientId = typeof e.payload.patient_id === "string" ? e.payload.patient_id : null;
  if (!target || !patientId) return;
  const cid = await contactForPatient(tx, e.clinicId, patientId, at, e.type, true);
  if (cid) await autoAdvance(tx, e.clinicId, cid, target, e.type, at);
}
