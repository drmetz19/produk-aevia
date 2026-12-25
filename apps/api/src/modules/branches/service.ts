import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
// D1: tidak ada RLS dan tidak ada transaksi interaktif. Setiap pernyataan menyaring clinic_id (penjaga withTenant
// menolak yang tidak), dan penulisan yang harus atomik dikirim dalam satu tx.batch([...]).
import type { z } from "zod";
import {
  DEFAULT_RECOMMENDATIONS,
  EMERGENCY_MESSAGE,
  buildGuestAssessment,
  guestAssessmentSchema,
  UPLOAD_LINK_TTL_MINUTES,
  type PublicUploadInfo,
  type UploadLink,
  MAX_QUICK_FILES,
  MAX_QUICK_LINKS,
  quickLinkInputSchema,
  MAX_QUICK_FILE_BYTES,
  QUICK_FILE_TYPES,
  QUICK_SERVICE_LABELS,
  quickTicket,
  checkQuickFile,
  type QuickFile,
  type StaffQuickIntake,
  type PublicBranch,
  type QuickRegistrationInput,
  type StaffQuickRegistration,
  type PatientAnalysis,
  type quickRegistrationListQuerySchema,
  type quickFileUpdateSchema,
  type quickRegistrationUpdateSchema,
  type Annotation,
} from "@aevia/core";
import { staff, patients, contactForPatient, clinicBranches, clinicRecommendationTemplates, clinics, quickUploadLinks, contactStageHistory, contacts, events, findClinicBySlug, quickRegistrationFiles, quickRegistrations, auditLogs, type Db, type Tx } from "@aevia/db";
import type { StorageProvider } from "../../storage";
import { AuthError } from "../auth/otp";

type AuditEntry = { clinicId: string; actorType: "staff" | "system"; actorId: string | null; entity: string; entityId: string; action: string; before?: unknown; after?: unknown; at: Date };
const audit = (tx: Tx, e: AuditEntry) => tx.insert(auditLogs).values({ ...e, before: e.before ?? null, after: e.after ?? null });
type Branch = typeof clinicBranches.$inferSelect;
type Reg = typeof quickRegistrations.$inferSelect;
type RegFile = typeof quickRegistrationFiles.$inferSelect;
const fileView = (f: RegFile): QuickFile => ({
  id: f.id,
  content_type: f.contentType as QuickFile["content_type"],
  bytes: f.bytes,
  created_at: f.createdAt.toISOString(),
  caption: f.caption,
  annotations: f.annotations as Annotation[],
  shared_at: f.sharedAt ? f.sharedAt.toISOString() : null,
});
const REG_NOT_FOUND = () => new AuthError(404, "registration_not_found", "Pendaftaran ini belum ditemukan di klinik Anda.");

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
    const rows = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.clinicId, cid), eq(clinicBranches.active, true))).orderBy(asc(clinicBranches.sort), asc(clinicBranches.name));
    return rows.map(publicBranch);
  });
}

/**
 * Tautkan pendaftaran ke kontak CRM. Aturan keamanan (nomor/email di form publik tidak terverifikasi):
 * - Pendaftar login sebagai pasien (token sah, klinik sama): pakai kontak akun itu sendiri (dibuat bila belum ada).
 *   Nomor di form TIDAK ditulis ke kontak akun, supaya akun tak bisa "mengklaim" nomor orang lain.
 * - Tanpa login: cocokkan HANYA lewat nomor, dan HANYA dengan kontak yang belum tertaut akun pasien. Email di form
 *   tidak pernah dipakai mencocokkan atau disimpan di kontak (tinggal di pendaftaran), jadi tak bisa dipakai menaruh
 *   email penyerang pada kontak yang nanti diadopsi akunnya. Nomor milik kontak yang sudah tertaut akun → pendaftaran
 *   tidak ditautkan ke kontak mana pun (null) sampai dikonfirmasi; tidak pernah masuk ke akun lain.
 * Kontak baru mulai di fase `new`; kontak lama hanya ditambah tag cabang (fase tidak diubah).
 */
type ContactInput = Pick<QuickRegistrationInput, "name" | "phone"> & { utm?: Record<string, string>; source: "form" | "qr" | "staff" };
async function linkContact(tx: Tx, cid: string, b: Branch, body: ContactInput, now: Date, patientId: string | null = null): Promise<string | null> {
  const tags = ["form-cepat", `cabang:${b.slug}`];
  let existing: typeof contacts.$inferSelect | undefined;
  if (patientId) {
    const id = await contactForPatient(tx, cid, patientId, now, "quick_registration", true);
    if (!id) return null;
    [existing] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, cid), eq(contacts.id, id)));
  } else {
    [existing] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, cid), eq(contacts.phone, body.phone)));
    if (existing?.patientId) return null; // nomor milik kontak yang tertaut akun: butuh konfirmasi, jangan ditautkan
  }
  if (existing) {
    const merged = Array.from(new Set([...existing.tags, ...tags]));
    await tx.batch([
      tx
        .update(contacts)
        .set({ tags: merged, ...(patientId ? {} : { name: existing.name ?? body.name, phone: existing.phone ?? body.phone }), updatedAt: now })
        .where(and(eq(contacts.clinicId, cid), eq(contacts.id, existing.id))),
      tx.insert(events).values({ clinicId: cid, type: "contact.updated", payload: { contact_id: existing.id, patient_id: existing.patientId }, createdAt: now }),
    ]);
    return existing.id;
  }
  const id = randomUUID();
  try {
    await tx.batch([
      tx.insert(contacts).values({
        id,
        clinicId: cid,
        name: body.name,
        phone: body.phone,
        email: null,
        source: b.kind === "online" ? "website" : body.source === "form" ? "website" : "walk_in",
        sourceDetail: `Form Cepat · ${b.name}`,
        utm: body.utm ?? {},
        tags,
        stage: "new",
        stageChangedAt: now,
        createdAt: now,
        updatedAt: now,
      }),
      tx.insert(contactStageHistory).values({ clinicId: cid, contactId: id, fromStage: null, toStage: "new", mode: "auto", trigger: "quick_registration", actorType: "system", at: now }),
      tx.insert(events).values({ clinicId: cid, type: "contact.created", payload: { contact_id: id, stage: "new" }, createdAt: now }),
    ]);
  } catch (e) {
    // Dua kiriman bersamaan dengan nomor sama: indeks unik contacts_phone menolak yang kedua. Batch D1 atomik (tidak ada sisa),
    // jadi pakai kontak pemenang. Bila bukan karena itu, lempar ulang.
    const [won] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, cid), eq(contacts.phone, body.phone)));
    if (!won) throw e;
    return won.patientId ? null : won.id;
  }
  return id;
}

/** patient: pasien yang login (token sudah diverifikasi rute); hanya dipakai bila klinik token = klinik form. */
export async function submitQuickRegistration(db: Db, slug: string, body: QuickRegistrationInput, now: Date, simulation = false, patient: { id: string; clinicId: string } | null = null) {
  if (body.website) throw new AuthError(400, "bad_request", "Ada bagian yang belum terisi atau belum sesuai. Mohon periksa kembali.");
  const cid = await clinicId(db, slug);
  return db.withTenant(cid, async (tx) => {
    const [b] = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.clinicId, cid), eq(clinicBranches.slug, body.branch), eq(clinicBranches.active, true)));
    if (!b) throw BRANCH_NOT_FOUND();
    const contactId = await linkContact(tx, cid, b, body, now, patient && patient.clinicId === cid ? patient.id : null);
    const assessment = body.assessment ? buildGuestAssessment(body.assessment, body.complaint, now) : null;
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
        assessment,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    // Audit tanpa PII (nama/nomor tidak dicatat).
    await audit(tx, { clinicId: cid, actorType: "system", actorId: null, entity: "quick_registration", entityId: row!.id, action: "quick_registration.create", after: { branch: b.slug, service: body.service, source: row!.source, assessment: Boolean(assessment) }, at: now });
    return {
      id: row!.id,
      ticket: quickTicket(row!.id),
      branch: publicBranch(b),
      result: assessment?.result ?? null,
      emergency_message: assessment?.flagged ? EMERGENCY_MESSAGE : null,
    };
  });
}

type StaffCtx = { db: Db; clinicId: string; staffId: string; now: Date };

const view = (r: Reg, b: Pick<Branch, "slug" | "name">, files: RegFile[] = []): StaffQuickRegistration => ({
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
  assessment: r.assessment ? guestAssessmentSchema.parse(r.assessment) : null,
  files: files.filter((f) => f.registrationId === r.id).map(fileView),
  analysis_note: r.analysisNote,
  recommendations: r.recommendations,
  links: r.links ?? [],
  shared_at: r.sharedAt ? r.sharedAt.toISOString() : null,
  shared_by_name: null,
  patient_account: null,
});

/** Lengkapi tampilan staf dengan akun pasien penerima hasil (kontak → pasien tertaut); null = belum tertaut akun. */
async function decorate(tx: Tx, clinicId: string, items: StaffQuickRegistration[]) {
  const cids = Array.from(new Set(items.map((x) => x.contact_id).filter((x): x is string => !!x)));
  const rows = cids.length
    ? await tx
        .select({ cid: contacts.id, name: patients.name, email: patients.email })
        .from(contacts)
        .innerJoin(patients, eq(patients.id, contacts.patientId))
        .where(and(eq(contacts.clinicId, clinicId), eq(patients.clinicId, clinicId), inArray(contacts.id, cids)))
    : [];
  for (const it of items) {
    const a = rows.find((r) => r.cid === it.contact_id);
    it.patient_account = a ? { name: a.name ?? "", email: a.email } : null;
  }
  return items;
}

export async function listQuickRegistrations(c: StaffCtx, q: z.infer<typeof quickRegistrationListQuerySchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const branches = await tx.select().from(clinicBranches).where(eq(clinicBranches.clinicId, c.clinicId)).orderBy(asc(clinicBranches.sort), asc(clinicBranches.name));
    const counts = await tx
      .select({ branchId: quickRegistrations.branchId, total: sql<number>`count(*)`, fresh: sql<number>`coalesce(sum(case when ${quickRegistrations.status} = 'new' then 1 else 0 end), 0)` })
      .from(quickRegistrations)
      .where(eq(quickRegistrations.clinicId, c.clinicId))
      .groupBy(quickRegistrations.branchId);
    const branch = q.branch ? branches.find((b) => b.slug === q.branch) : undefined;
    if (q.branch && !branch) throw BRANCH_NOT_FOUND();
    const rows = await tx
      .select({ r: quickRegistrations, slug: clinicBranches.slug, name: clinicBranches.name })
      .from(quickRegistrations)
      .innerJoin(clinicBranches, eq(clinicBranches.id, quickRegistrations.branchId))
      .where(and(eq(quickRegistrations.clinicId, c.clinicId), branch ? eq(quickRegistrations.branchId, branch.id) : undefined, q.status ? eq(quickRegistrations.status, q.status) : undefined))
      .orderBy(desc(quickRegistrations.createdAt), desc(quickRegistrations.id))
      .limit(q.limit);
    const ids = rows.map((x) => x.r.id);
    const files = ids.length ? await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), inArray(quickRegistrationFiles.registrationId, ids))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id)) : [];
    const sharers = Array.from(new Set(rows.map((x) => x.r.sharedBy).filter((x): x is string => !!x)));
    const names = sharers.length ? await tx.select({ id: staff.id, name: staff.name }).from(staff).where(and(eq(staff.clinicId, c.clinicId), inArray(staff.id, sharers))) : [];
    return {
      items: await decorate(tx, c.clinicId, rows.map((x) => ({ ...view(x.r, x, files), shared_by_name: names.find((n) => n.id === x.r.sharedBy)?.name ?? null }))),
      summary: branches.map((b) => {
        const n = counts.find((k) => k.branchId === b.id);
        return { branch_slug: b.slug, branch_name: b.name, kind: b.kind, active: b.active, total: n?.total ?? 0, new: n?.fresh ?? 0 };
      }),
    };
  });
}

export async function updateQuickRegistration(c: StaffCtx, id: string, body: z.infer<typeof quickRegistrationUpdateSchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [before] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!before) throw REG_NOT_FOUND();
    const [row] = await tx
      .update(quickRegistrations)
      .set({
        ...(body.status ? { status: body.status } : {}),
        ...(body.staff_note !== undefined ? { staffNote: body.staff_note } : {}),
        ...(body.analysis_note !== undefined ? { analysisNote: body.analysis_note || null } : {}),
        ...(body.recommendations !== undefined ? { recommendations: Array.from(new Set(body.recommendations)) } : {}),
        ...(body.links !== undefined ? { links: body.links.filter((l, i, a) => a.findIndex((x) => x.url === l.url) === i) } : {}),
        updatedAt: c.now,
      })
      .where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)))
      .returning();
    // Majukan fase lead CRM: sudah dihubungi → contacted (hanya maju dari `new`).
    if (body.status && body.status !== "new" && body.status !== "cancelled" && before.contactId) {
      const [ct] = await tx.select().from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.id, before.contactId)));
      if (ct && ct.stage === "new") {
        await tx.update(contacts).set({ stage: "contacted", stageChangedAt: c.now, updatedAt: c.now }).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.id, ct.id), eq(contacts.stage, "new")));
        await tx.insert(contactStageHistory).values({ clinicId: c.clinicId, contactId: ct.id, fromStage: "new", toStage: "contacted", mode: "manual", trigger: "quick_registration", actorType: "staff", actorId: c.staffId, at: c.now });
        await tx.insert(events).values({ clinicId: c.clinicId, type: "contact.stage_changed", payload: { contact_id: ct.id, patient_id: ct.patientId, stage: "contacted", previous_stage: "new", mode: "manual" }, createdAt: c.now });
      }
    }
    await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: "quick_registration.update", before: { status: before.status }, after: { status: row!.status, note_changed: body.staff_note !== undefined, analysis_changed: body.analysis_note !== undefined || body.recommendations !== undefined, links_changed: body.links !== undefined }, at: c.now });
    const [b] = await tx.select({ slug: clinicBranches.slug, name: clinicBranches.name }).from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, row!.branchId)));
    const files = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id));
    return (await decorate(tx, c.clinicId, [view(row!, b!, files)]))[0]!;
  });
}

/** Tambah satu tautan laporan ke pendaftaran (mis. tautan yang terbaca dari QR alat). Tautan yang sama tidak digandakan. */
export async function addQuickLink(c: StaffCtx, id: string, body: z.infer<typeof quickLinkInputSchema>) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [before] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!before) throw REG_NOT_FOUND();
    const cur = before.links ?? [];
    let links = cur;
    if (!cur.some((l) => l.url === body.url)) {
      if (cur.length >= MAX_QUICK_LINKS) throw new AuthError(409, "too_many_links", `Satu pendaftaran maksimal ${MAX_QUICK_LINKS} tautan.`);
      let label = body.label?.trim();
      if (!label) {
        try {
          label = new URL(body.url).hostname.replace(/^www\./, "").slice(0, 60);
        } catch {
          label = "Tautan";
        }
      }
      links = [...cur, { label, url: body.url }];
    }
    const [row] = links === cur ? [before] : await tx.update(quickRegistrations).set({ links, updatedAt: c.now }).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id))).returning();
    if (links !== cur) await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: "quick_registration.link_add", before: { links: cur.length }, after: { links: links.length }, at: c.now });
    const [b] = await tx.select({ slug: clinicBranches.slug, name: clinicBranches.name }).from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, row!.branchId)));
    const files = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id));
    return (await decorate(tx, c.clinicId, [view(row!, b!, files)]))[0]!;
  });
}

/**
 * Form Cepat versi admin: admin mengisi nama, nomor, keluhan, cabang. Sumber `staff`, langsung berstatus
 * "Sudah dihubungi" (pasien sedang berhadapan/menelepon admin), kontak CRM ditautkan seperti form publik.
 */
export async function staffQuickIntake(c: StaffCtx, body: StaffQuickIntake) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [b] = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.slug, body.branch), eq(clinicBranches.active, true)));
    if (!b) throw BRANCH_NOT_FOUND();
    const contactId = await linkContact(tx, c.clinicId, b, { name: body.name, phone: body.phone, source: "staff" }, c.now);
    const [row] = await tx
      .insert(quickRegistrations)
      .values({
        clinicId: c.clinicId,
        branchId: b.id,
        contactId,
        name: body.name,
        phone: body.phone,
        service: "konsultasi-kulit",
        complaint: body.complaint || null,
        status: "contacted",
        source: "staff",
        createdAt: c.now,
        updatedAt: c.now,
      })
      .returning();
    await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: row!.id, action: "quick_registration.create", after: { branch: b.slug, source: "staff" }, at: c.now });
    return view(row!, b);
  });
}

/** Tempel hasil analisa kulit (JPG/PNG/WebP/PDF ≤ 10 MB) ke pendaftaran. Jenis berkas dikenali dari isinya. */
export async function attachQuickFile(c: StaffCtx & { storage: StorageProvider }, id: string, data: Uint8Array): Promise<QuickFile> {
  if (!data.length) throw new AuthError(400, "empty_file", "Berkas kosong. Silakan pilih berkas lain.");
  if (data.length > MAX_QUICK_FILE_BYTES) throw new AuthError(413, "file_too_large", "Ukuran berkas melebihi 10 MB. Silakan pilih berkas yang lebih kecil.");
  const check = checkQuickFile(data);
  if (!check.ok) {
    if (check.reason === "empty") throw new AuthError(400, "empty_file", "Berkas kosong. Silakan pilih berkas lain.");
    if (check.reason === "unsupported") throw new AuthError(415, "unsupported_type", "Format berkas belum didukung. Gunakan JPG, PNG, WebP, atau PDF.");
    throw new AuthError(422, "corrupt_file", "Berkas tampak rusak atau tidak lengkap. Coba simpan ulang atau ambil ulang fotonya, lalu unggah lagi.");
  }
  const mime = check.type;
  const fileId = randomUUID();
  const key = `${c.clinicId}/form-cepat/${id}/${fileId}.${QUICK_FILE_TYPES[mime]}`;
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [reg] = await tx.select({ id: quickRegistrations.id }).from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!reg) throw REG_NOT_FOUND();
    const [n] = await tx.select({ n: sql<number>`count(*)` }).from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id)));
    if ((n?.n ?? 0) >= MAX_QUICK_FILES) throw new AuthError(409, "too_many_files", `Satu pendaftaran maksimal ${MAX_QUICK_FILES} foto/berkas. Hapus salah satu dulu bila ingin menambah.`);
    await c.storage.put(key, data, mime);
    try {
      const [row] = await tx
        .insert(quickRegistrationFiles)
        .values({ id: fileId, clinicId: c.clinicId, registrationId: id, storageKey: key, contentType: mime, bytes: data.length, createdBy: c.staffId, createdAt: c.now })
        .returning();
      await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: "quick_registration.file_attach", after: { file_id: fileId, content_type: mime, bytes: data.length }, at: c.now });
      return fileView(row!);
    } catch (e) {
      await c.storage.remove(key);
      throw e;
    }
  });
}

/** Isi berkas untuk staf klinik yang sama (dibuka lewat console, bukan tautan publik). */
export async function readQuickFile(c: StaffCtx & { storage: StorageProvider }, fileId: string) {
  const f = await c.db.withTenant(c.clinicId, async (tx) => (await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId))))[0]);
  const data = f ? await c.storage.read?.(f.storageKey) : null;
  if (!f || !data) throw new AuthError(404, "file_not_found", "Berkas ini belum ditemukan.");
  return { data, contentType: f.contentType };
}

export async function removeQuickFile(c: StaffCtx & { storage: StorageProvider }, fileId: string) {
  const key = await c.db.withTenant(c.clinicId, async (tx) => {
    const [f] = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId)));
    if (!f) throw new AuthError(404, "file_not_found", "Berkas ini belum ditemukan.");
    await tx.delete(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId)));
    await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: f.registrationId, action: "quick_registration.file_remove", before: { file_id: fileId }, at: c.now });
    return f.storageKey;
  });
  await c.storage.remove(key);
}

/** Ubah keterangan / anotasi satu foto hasil analisa. */
export async function updateQuickFile(c: StaffCtx, fileId: string, body: z.infer<typeof quickFileUpdateSchema>): Promise<QuickFile> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [f] = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId)));
    if (!f) throw new AuthError(404, "file_not_found", "Berkas ini belum ditemukan.");
    const [row] = await tx
      .update(quickRegistrationFiles)
      .set({ ...(body.caption !== undefined ? { caption: body.caption || null } : {}), ...(body.annotations !== undefined ? { annotations: body.annotations } : {}) })
      .where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId)))
      .returning();
    await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: f.registrationId, action: "quick_registration.file_update", after: { file_id: fileId, annotations: body.annotations?.length, caption_changed: body.caption !== undefined }, at: c.now });
    return fileView(row!);
  });
}

/** Template rekomendasi klinik; bila belum diatur → bawaan AEVIA. */
export async function getRecommendationTemplates(c: StaffCtx) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [t] = await tx.select().from(clinicRecommendationTemplates).where(eq(clinicRecommendationTemplates.clinicId, c.clinicId));
    return t ? { items: t.items, is_default: false } : { items: [...DEFAULT_RECOMMENDATIONS], is_default: true };
  });
}

export async function saveRecommendationTemplates(c: StaffCtx, items: string[]) {
  const clean = Array.from(new Set(items.map((x) => x.trim()).filter(Boolean)));
  return c.db.withTenant(c.clinicId, async (tx) => {
    await tx
      .insert(clinicRecommendationTemplates)
      .values({ clinicId: c.clinicId, items: clean, updatedBy: c.staffId, updatedAt: c.now })
      .onConflictDoUpdate({ target: clinicRecommendationTemplates.clinicId, set: { items: clean, updatedBy: c.staffId, updatedAt: c.now } });
    return { items: clean, is_default: false };
  });
}

export const serviceLabel = (s: keyof typeof QUICK_SERVICE_LABELS) => QUICK_SERVICE_LABELS[s];

// ---- Tautan/QR unggah dari HP (tanpa login) ----
const linkHash = (secret: Uint8Array, token: string) => createHmac("sha256", secret).update(`uplink:${token}`).digest("hex");
const LINK_INVALID = () => new AuthError(404, "upload_link_invalid", "Tautan unggah ini tidak dikenal. Minta QR baru ke admin klinik.");
const LINK_EXPIRED = () => new AuthError(410, "upload_link_expired", "Tautan unggah ini sudah kedaluwarsa. Minta QR baru ke admin klinik.");

/** Buat tautan unggah untuk satu pendaftaran (berlaku UPLOAD_LINK_TTL_MINUTES menit). Token mentah hanya dikembalikan sekali. */
export async function createUploadLink(c: StaffCtx & { secret: Uint8Array }, id: string): Promise<UploadLink> {
  await c.db.withTenant(c.clinicId, async (tx) => {
    const [reg] = await tx.select({ id: quickRegistrations.id }).from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!reg) throw REG_NOT_FOUND();
    await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: "quick_registration.upload_link", after: { ttl_minutes: UPLOAD_LINK_TTL_MINUTES }, at: c.now });
  });
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(c.now.getTime() + UPLOAD_LINK_TTL_MINUTES * 60_000);
  await c.db.db.insert(quickUploadLinks).values({ clinicId: c.clinicId, registrationId: id, tokenHash: linkHash(c.secret, token), createdBy: c.staffId, expiresAt, createdAt: c.now });
  return { token, expires_at: expiresAt.toISOString() };
}

async function resolveLink(db: Db, secret: Uint8Array, token: string, now: Date) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw LINK_INVALID();
  const [l] = await db.db.select().from(quickUploadLinks).where(eq(quickUploadLinks.tokenHash, linkHash(secret, token)));
  if (!l) throw LINK_INVALID();
  if (l.expiresAt.getTime() <= now.getTime()) throw LINK_EXPIRED();
  return l;
}

/** Info singkat untuk halaman unggah publik: nama pasien disingkat (privasi), cabang, jumlah berkas. */
export async function uploadLinkInfo(db: Db, secret: Uint8Array, token: string, now: Date): Promise<PublicUploadInfo> {
  const l = await resolveLink(db, secret, token, now);
  const [clinic] = await db.db.select({ name: clinics.name }).from(clinics).where(eq(clinics.id, l.clinicId));
  return db.withTenant(l.clinicId, async (tx) => {
    const [reg] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, l.clinicId), eq(quickRegistrations.id, l.registrationId)));
    if (!reg) throw LINK_INVALID();
    const [b] = await tx.select({ name: clinicBranches.name }).from(clinicBranches).where(and(eq(clinicBranches.clinicId, l.clinicId), eq(clinicBranches.id, reg.branchId)));
    const [n] = await tx.select({ n: sql<number>`count(*)` }).from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, l.clinicId), eq(quickRegistrationFiles.registrationId, reg.id)));
    const parts = reg.name.trim().split(/\s+/);
    const patient = parts.length > 1 ? `${parts[0]} ${parts.slice(1).map((p) => `${p[0]}.`).join(" ")}` : parts[0]!;
    return { clinic_name: clinic?.name ?? "Klinik", branch_name: b?.name ?? "", patient, ticket: quickTicket(reg.id), files_count: n?.n ?? 0, max_files: MAX_QUICK_FILES, expires_at: l.expiresAt.toISOString() };
  });
}

/** Unggah satu berkas lewat tautan: dicatat atas nama staf pembuat tautan. */
export async function uploadViaLink(db: Db, secret: Uint8Array, storage: StorageProvider, token: string, data: Uint8Array, now: Date) {
  const l = await resolveLink(db, secret, token, now);
  await attachQuickFile({ db, clinicId: l.clinicId, staffId: l.createdBy, now, storage }, l.registrationId, data);
  const [n] = await db.withTenant(l.clinicId, (tx) => tx.select({ n: sql<number>`count(*)` }).from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, l.clinicId), eq(quickRegistrationFiles.registrationId, l.registrationId))));
  return { files_count: n?.n ?? 0, max_files: MAX_QUICK_FILES };
}

/** Dokter membagikan hasil ke pasien (atau menariknya kembali). Dicatat: siapa dan kapan; idempoten. */
export async function setQuickShared(c: StaffCtx, id: string, share: boolean) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [before] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!before) throw REG_NOT_FOUND();
    const already = share ? before.sharedAt !== null : before.sharedAt === null;
    const [row] = already
      ? [before]
      : await tx
          .update(quickRegistrations)
          .set(share ? { sharedAt: c.now, sharedBy: c.staffId, updatedAt: c.now } : { sharedAt: null, sharedBy: null, updatedAt: c.now })
          .where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)))
          .returning();
    // Gerbang per berkas: membagikan = membuka semua berkas yang belum dibuka (termasuk yang masuk lewat tautan QR setelah
    // pembagian pertama); menarik kembali = menutup semuanya lagi.
    const opened = share
      ? await tx.update(quickRegistrationFiles).set({ sharedAt: c.now }).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id), isNull(quickRegistrationFiles.sharedAt))).returning({ id: quickRegistrationFiles.id })
      : await tx.update(quickRegistrationFiles).set({ sharedAt: null }).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id), isNotNull(quickRegistrationFiles.sharedAt))).returning({ id: quickRegistrationFiles.id });
    if (!already || opened.length) await audit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.staffId, entity: "quick_registration", entityId: id, action: share ? "quick_registration.share" : "quick_registration.unshare", before: { shared: !share }, after: { shared: share, files: opened.length }, at: c.now });
    const [b] = await tx.select({ slug: clinicBranches.slug, name: clinicBranches.name }).from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, row!.branchId)));
    const files = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, id))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id));
    const out = (await decorate(tx, c.clinicId, [view(row!, b!, files)]))[0]!;
    if (row!.sharedBy) {
      const [s] = await tx.select({ name: staff.name }).from(staff).where(and(eq(staff.clinicId, c.clinicId), eq(staff.id, row!.sharedBy)));
      out.shared_by_name = s?.name ?? null;
    }
    return out;
  });
}

/** Pasien mencabut persetujuan: hapus jawaban + hasil assessment tamu. Pendaftarannya tetap ada. Audit tanpa isi jawaban. */
export async function removeGuestAssessment(c: StaffCtx, id: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const has = sql`clinic_id = ${c.clinicId} AND id = ${id} AND assessment IS NOT NULL`;
    // Satu batch: audit hanya tertulis bila memang ada yang dihapus (diulang/serentak tidak menggandakan audit).
    await tx.batch([
      tx.insert(auditLogs).select(sql`SELECT ${randomUUID()}, ${c.clinicId}, 'staff', ${c.staffId}, 'quick_registration', ${id}, 'quick_registration.assessment_delete', ${JSON.stringify({ assessment: true })}, ${JSON.stringify({ assessment: false })}, ${c.now.getTime()} WHERE EXISTS (SELECT 1 FROM quick_registrations WHERE ${has})`),
      tx.update(quickRegistrations).set({ assessment: null, updatedAt: c.now }).where(has),
    ]);
    return loadStaffView(tx, c.clinicId, id);
  });
}

// ---- Staf menautkan kunjungan ke akun pasien ----
const ACCOUNT_NOT_FOUND = () => new AuthError(404, "patient_not_found", "Akun pasien ini belum ditemukan di klinik Anda.");

/** Cari akun pasien klinik ini lewat email (sebagian). Hanya klinik staf yang mencari. */
export async function searchPatientAccounts(c: StaffCtx, q: string) {
  const esc = q.toLowerCase().replace(/[\\%_]/g, (m) => "\\" + m);
  return c.db.withTenant(c.clinicId, async (tx) => {
    const rows = await tx
      .select({ id: patients.id, name: patients.name, email: patients.email })
      .from(patients)
      .where(and(eq(patients.clinicId, c.clinicId), sql`lower(${patients.email}) like ${"%" + esc + "%"} escape '\\'`))
      .orderBy(asc(patients.email))
      .limit(8);
    return { items: rows.map((r) => ({ id: r.id, name: r.name ?? "", email: r.email })) };
  });
}

/** Tampilan staf lengkap satu kunjungan (dipakai setelah tautan berubah). */
async function loadStaffView(tx: Tx, clinicId: string, id: string) {
  const [row] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, clinicId), eq(quickRegistrations.id, id)));
  if (!row) throw REG_NOT_FOUND();
  const [b] = await tx.select({ slug: clinicBranches.slug, name: clinicBranches.name }).from(clinicBranches).where(and(eq(clinicBranches.clinicId, clinicId), eq(clinicBranches.id, row.branchId)));
  const files = await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, clinicId), eq(quickRegistrationFiles.registrationId, id))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id));
  const out = (await decorate(tx, clinicId, [view(row, b!, files)]))[0]!;
  if (row.sharedBy) {
    const [s] = await tx.select({ name: staff.name }).from(staff).where(and(eq(staff.clinicId, clinicId), eq(staff.id, row.sharedBy)));
    out.shared_by_name = s?.name ?? null;
  }
  return out;
}

/** Ubah tautan = ubah siapa penerima: tutup lagi hasil yang sudah dibagikan (bagikan tetap langkah terpisah). */
/**
 * Ganti kontak kunjungan, tutup hasil, dan tulis audit dalam SATU batch D1 (semua berhasil atau semua gagal).
 * UPDATE membandingkan contact_id dengan yang dibaca tadi; bila berubah di antaranya (permintaan serentak) → 409 dan audit dibatalkan.
 */
async function swapContact(tx: Tx, c: StaffCtx, reg: Reg, newContactId: string | null, action: string, before: unknown, after: unknown) {
  const same = reg.contactId ? eq(quickRegistrations.contactId, reg.contactId) : isNull(quickRegistrations.contactId);
  // Audit bersyarat (INSERT…SELECT): hanya tertulis bila kunjungan MASIH berkontak seperti yang dibaca; audit_logs append-only
  // jadi tidak bisa dibatalkan setelahnya. Syarat yang sama dipakai UPDATE di batch yang sama.
  const stillSame = reg.contactId ? sql`contact_id = ${reg.contactId}` : sql`contact_id IS NULL`;
  const [, upd] = await tx.batch([
    tx.insert(auditLogs).select(sql`SELECT ${randomUUID()}, ${c.clinicId}, 'staff', ${c.staffId}, 'quick_registration', ${reg.id}, ${action}, ${JSON.stringify(before)}, ${JSON.stringify(after)}, ${c.now.getTime()} WHERE EXISTS (SELECT 1 FROM quick_registrations WHERE clinic_id = ${c.clinicId} AND id = ${reg.id} AND ${stillSame})`),
    tx.update(quickRegistrations).set({ contactId: newContactId, sharedAt: null, sharedBy: null, updatedAt: c.now }).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, reg.id), same)).returning({ id: quickRegistrations.id }),
    tx.update(quickRegistrationFiles).set({ sharedAt: null }).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, reg.id))),
  ]);
  if (!upd.length) throw new AuthError(409, "link_conflict", "Tautan kunjungan ini baru saja diubah oleh staf lain. Muat ulang lalu coba lagi.");
}

export async function linkQuickAccount(c: StaffCtx, id: string, patientId: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [reg] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!reg) throw REG_NOT_FOUND();
    const [p] = await tx.select({ id: patients.id }).from(patients).where(and(eq(patients.clinicId, c.clinicId), eq(patients.id, patientId)));
    if (!p) throw ACCOUNT_NOT_FOUND();
    if (reg.contactId) {
      const [cur] = await tx.select({ patientId: contacts.patientId }).from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.id, reg.contactId)));
      if (cur?.patientId === patientId) return loadStaffView(tx, c.clinicId, id); // sudah tertaut ke akun ini
      if (cur?.patientId) throw new AuthError(409, "account_already_linked", "Kunjungan ini sudah tertaut ke akun pasien lain. Lepas tautan lama dulu bila memang perlu dipindahkan.");
    }
    const contactId = await contactForPatient(tx, c.clinicId, patientId, c.now, "staff_link", true);
    if (!contactId) throw ACCOUNT_NOT_FOUND();
    await swapContact(tx, c, reg, contactId, "quick_registration.link_account", { contact_id: reg.contactId, shared: reg.sharedAt !== null }, { contact_id: contactId, patient_id: patientId, shared: false });
    return loadStaffView(tx, c.clinicId, id);
  });
}

export async function unlinkQuickAccount(c: StaffCtx, id: string) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [reg] = await tx.select().from(quickRegistrations).where(and(eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.id, id)));
    if (!reg) throw REG_NOT_FOUND();
    const [cur] = reg.contactId ? await tx.select({ patientId: contacts.patientId }).from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.id, reg.contactId))) : [];
    if (!cur?.patientId) return loadStaffView(tx, c.clinicId, id); // memang tidak tertaut ke akun
    const [b] = await tx.select().from(clinicBranches).where(and(eq(clinicBranches.clinicId, c.clinicId), eq(clinicBranches.id, reg.branchId)));
    // Kunjungan kembali ke kontak CRM biasa (cocok lewat nomor, aman); null bila nomornya milik kontak yang tertaut akun.
    const contactId = await linkContact(tx, c.clinicId, b!, { name: reg.name, phone: reg.phone, source: "staff" }, c.now);
    await swapContact(tx, c, reg, contactId, "quick_registration.unlink_account", { contact_id: reg.contactId, patient_id: cur.patientId, shared: reg.sharedAt !== null }, { contact_id: contactId, shared: false });
    return loadStaffView(tx, c.clinicId, id);
  });
}

// ---- Pasien melihat hasil analisanya sendiri (hanya-baca) ----
type PatientCtx = { db: Db; clinicId: string; patientId: string };
const ANALYSIS_NOT_FOUND = () => new AuthError(404, "file_not_found", "Berkas ini belum ditemukan.");

/**
 * Kontak CRM milik pasien ini di klinik ini. Satu-satunya jembatan pasien → pendaftaran Form Cepat adalah
 * contacts.patient_id. Tautan itu hanya terbentuk lewat bukti kuat (pasien login saat mendaftar, atau staf menautkan);
 * email yang diketik di form publik tidak pernah menautkan. Tanpa tautan itu pasien tidak melihat apa pun.
 */
async function patientContactId(tx: Tx, c: PatientCtx): Promise<string | null> {
  const [ct] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.clinicId, c.clinicId), eq(contacts.patientId, c.patientId)));
  return ct?.id ?? null;
}

/**
 * Hasil analisa pasien, terbaru dulu. Hanya kunjungan yang (a) milik kontak pasien ini di kliniknya,
 * (b) tidak dibatalkan, dan (c) sudah berisi hasil yang dicatat staf (foto, catatan, rekomendasi, atau tautan laporan).
 * Pendaftaran publik kosong tidak muncul, jadi orang lain tak bisa menyelipkan isi lewat form dengan nomor/email pasien.
 */
export async function listPatientAnalyses(c: PatientCtx): Promise<PatientAnalysis[]> {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const contactId = await patientContactId(tx, c);
    if (!contactId) return [];
    const rows = await tx
      .select({ r: quickRegistrations, branchName: clinicBranches.name })
      .from(quickRegistrations)
      .innerJoin(clinicBranches, eq(clinicBranches.id, quickRegistrations.branchId))
      .where(
        and(
          eq(quickRegistrations.clinicId, c.clinicId),
          eq(quickRegistrations.contactId, contactId),
          ne(quickRegistrations.status, "cancelled"),
          isNotNull(quickRegistrations.sharedAt),
          // hanya kunjungan yang sudah berisi hasil catatan staf; disaring di SQL supaya limit tidak terpotong oleh baris kosong
          or(
            and(isNotNull(quickRegistrations.analysisNote), ne(quickRegistrations.analysisNote, "")),
            ne(quickRegistrations.recommendations, sql`'[]'`),
            ne(quickRegistrations.links, sql`'[]'`),
            exists(tx.select({ x: sql`1` }).from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.registrationId, quickRegistrations.id), isNotNull(quickRegistrationFiles.sharedAt)))),
          ),
        ),
      )
      .orderBy(desc(quickRegistrations.createdAt), desc(quickRegistrations.id))
      .limit(100);
    const ids = rows.map((x) => x.r.id);
    const files = ids.length
      ? await tx.select().from(quickRegistrationFiles).where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), inArray(quickRegistrationFiles.registrationId, ids), isNotNull(quickRegistrationFiles.sharedAt))).orderBy(asc(quickRegistrationFiles.createdAt), asc(quickRegistrationFiles.id))
      : [];
    return rows
      .map((x) => ({
        id: x.r.id,
        ticket: quickTicket(x.r.id),
        branch_name: x.branchName,
        created_at: x.r.createdAt.toISOString(),
        analysis_note: x.r.analysisNote,
        recommendations: x.r.recommendations,
        links: x.r.links ?? [],
        files: files.filter((f) => f.registrationId === x.r.id).map(fileView),
      }))
      .filter((x) => x.files.length > 0 || x.analysis_note || x.recommendations.length > 0 || x.links.length > 0); // jaring pengaman; penyaring utama di SQL
  });
}

/** Isi satu berkas hasil analisa, hanya bila berkas itu milik kunjungan pasien ini. Selain itu 404 (tidak membedakan "bukan milikmu" dari "tidak ada"). */
export async function readPatientAnalysisFile(c: PatientCtx & { storage: StorageProvider }, fileId: string) {
  const f = await c.db.withTenant(c.clinicId, async (tx) => {
    const contactId = await patientContactId(tx, c);
    if (!contactId) return undefined;
    const [row] = await tx
      .select({ f: quickRegistrationFiles, status: quickRegistrations.status })
      .from(quickRegistrationFiles)
      .innerJoin(quickRegistrations, eq(quickRegistrations.id, quickRegistrationFiles.registrationId))
      .where(and(eq(quickRegistrationFiles.clinicId, c.clinicId), eq(quickRegistrationFiles.id, fileId), eq(quickRegistrations.clinicId, c.clinicId), eq(quickRegistrations.contactId, contactId), isNotNull(quickRegistrations.sharedAt), isNotNull(quickRegistrationFiles.sharedAt)));
    return row && row.status !== "cancelled" ? row.f : undefined;
  });
  const data = f ? await c.storage.read?.(f.storageKey) : null;
  if (!f || !data) throw ANALYSIS_NOT_FOUND();
  return { data, contentType: f.contentType };
}
