import { createHmac, randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, formatJoinCode, type ClinicSignupInput, type JoinCodeStatus, type StaffJoinInput } from "@aevia/core";
import { clinicSettings, clinics, writeAudit, type Db } from "@aevia/db";
import { AuthError } from "../auth/otp";
import { insertClinicWithAdmin } from "./admin";
import { addStaffMember, assertStaffEmailFree } from "./team";

/** Jawaban untuk honeypot terisi: sama dengan galat validasi umum agar bot tidak belajar apa-apa. */
const BOT = () => new AuthError(400, "bad_request", "Ada bagian yang belum terisi atau belum sesuai. Mohon periksa kembali.");

/** Pendaftaran mandiri: klinik baru (mode co-brand) + pendaftar sebagai admin klinik pertama. Langsung aktif. */
export async function selfSignupClinic(db: Db, now: Date, body: ClinicSignupInput) {
  if (body.website) throw BOT();
  return insertClinicWithAdmin(db, now, { slug: body.slug, name: body.clinic_name, brandMode: "cobrand", adminEmail: body.email, adminName: body.name }, { type: "system", via: "self_signup" });
}

// ---- Kode undangan staf ----

export const JOIN_CODE_KEY = "staff_join_code";
/** Isi clinic_settings[staff_join_code]. Kode asli tidak pernah disimpan, hanya HMAC-nya. */
interface StoredJoinCode {
  hash: string;
  role: "professional" | "clinic_admin";
  expires_at: string;
  max_uses: number;
  uses: number;
  created_at: string;
  created_by: string | null;
}
type Ctx = { db: Db; clinicId: string; actorId: string; now: Date; secret: Uint8Array };

export const JOIN_INVALID = "Kode undangan tidak berlaku. Periksa kembali kodenya, atau minta kode baru ke admin klinik Anda.";
const joinInvalid = () => new AuthError(400, "join_code_invalid", JOIN_INVALID);

const codeHash = (secret: Uint8Array, code: string) => createHmac("sha256", secret).update(`joincode:${code}`).digest("hex");
export const joinCodeKey = codeHash;

/** 10 karakter acak dari alfabet 31 huruf/angka (±49 bit); rejection sampling agar tiap karakter sama peluangnya. */
function newCode(): string {
  const n = JOIN_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let out = "";
  while (out.length < JOIN_CODE_LENGTH) {
    for (const b of randomBytes(16)) {
      if (b < limit && out.length < JOIN_CODE_LENGTH) out += JOIN_CODE_ALPHABET[b % n];
    }
  }
  return out;
}

function statusOf(v: StoredJoinCode, now: Date): JoinCodeStatus {
  const status = Date.parse(v.expires_at) <= now.getTime() ? "expired" : v.uses >= v.max_uses ? "exhausted" : "active";
  return { role: v.role, expires_at: v.expires_at, max_uses: v.max_uses, uses: v.uses, created_at: v.created_at, status };
}

export async function getJoinCode(c: Ctx) {
  const rows = await c.db.withTenant(c.clinicId, (tx) =>
    tx.select({ value: clinicSettings.value }).from(clinicSettings).where(and(eq(clinicSettings.clinicId, c.clinicId), eq(clinicSettings.key, JOIN_CODE_KEY))),
  );
  return { join_code: rows[0] ? statusOf(rows[0].value as StoredJoinCode, c.now) : null };
}

/** Buat kode baru (menggantikan kode lama klinik ini). Kode asli dikembalikan sekali saja. */
export async function createJoinCode(c: Ctx, body: { role: "professional" | "clinic_admin"; days: number; max_uses: number }) {
  const code = newCode();
  const value: StoredJoinCode = {
    hash: codeHash(c.secret, code),
    role: body.role,
    expires_at: new Date(c.now.getTime() + body.days * 86_400_000).toISOString(),
    max_uses: body.max_uses,
    uses: 0,
    created_at: c.now.toISOString(),
    created_by: c.actorId,
  };
  await c.db.withTenant(c.clinicId, async (tx) => {
    await tx
      .insert(clinicSettings)
      .values({ clinicId: c.clinicId, key: JOIN_CODE_KEY, value, createdAt: c.now })
      .onConflictDoUpdate({ target: [clinicSettings.clinicId, clinicSettings.key], set: { value, createdAt: c.now } });
    await writeAudit(tx, {
      clinicId: c.clinicId,
      actorType: "staff",
      actorId: c.actorId,
      entity: "clinic",
      entityId: c.clinicId,
      action: "staff.join_code.create",
      before: null,
      after: { role: value.role, expires_at: value.expires_at, max_uses: value.max_uses },
      at: c.now,
    });
  });
  return { join_code: statusOf(value, c.now), code: formatJoinCode(code) };
}

export async function revokeJoinCode(c: Ctx) {
  await c.db.withTenant(c.clinicId, async (tx) => {
    const gone = await tx
      .delete(clinicSettings)
      .where(and(eq(clinicSettings.clinicId, c.clinicId), eq(clinicSettings.key, JOIN_CODE_KEY)))
      .returning({ value: clinicSettings.value });
    if (gone[0]) {
      const v = gone[0].value as StoredJoinCode;
      await writeAudit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.actorId, entity: "clinic", entityId: c.clinicId, action: "staff.join_code.revoke", before: { role: v.role, expires_at: v.expires_at, max_uses: v.max_uses, uses: v.uses }, after: null, at: c.now });
    }
  });
  return { join_code: null };
}

const usesOf = sql`json_extract(${clinicSettings.value}, '$.uses')`;

/**
 * Staf bergabung dengan kode undangan. Kode menentukan klinik dan peran; tidak ada slug klinik di permintaan.
 * Urutan: kode dulu (jawaban generik), baru email, supaya endpoint publik ini tidak bisa dipakai menebak email tanpa kode sah.
 */
export async function joinWithCode(db: Db, secret: Uint8Array, now: Date, body: StaffJoinInput) {
  if (body.website) throw BOT();
  const hash = codeHash(secret, body.code);
  const [row] = await db.db
    .select({ id: clinicSettings.id, clinicId: clinicSettings.clinicId, value: clinicSettings.value })
    .from(clinicSettings)
    .where(and(eq(clinicSettings.key, JOIN_CODE_KEY), sql`json_extract(${clinicSettings.value}, '$.hash') = ${hash}`));
  if (!row) throw joinInvalid();
  const v = row.value as StoredJoinCode;
  if (statusOf(v, now).status !== "active") throw joinInvalid();
  await assertStaffEmailFree(db, body.email);

  // Klaim satu pemakaian secara atomik: UPDATE bersyarat (kode sama, belum kedaluwarsa, kuota tersisa).
  const claimed = await db.withTenant(row.clinicId, (tx) =>
    tx
      .update(clinicSettings)
      .set({ value: sql`json_set(${clinicSettings.value}, '$.uses', ${usesOf} + 1)` })
      .where(
        and(
          eq(clinicSettings.clinicId, row.clinicId),
          eq(clinicSettings.id, row.id),
          sql`json_extract(${clinicSettings.value}, '$.hash') = ${hash}`,
          sql`${usesOf} < json_extract(${clinicSettings.value}, '$.max_uses')`,
          sql`json_extract(${clinicSettings.value}, '$.expires_at') > ${now.toISOString()}`,
        ),
      )
      .returning({ id: clinicSettings.id }),
  );
  if (claimed.length === 0) throw joinInvalid();

  let member;
  try {
    member = await addStaffMember(db, row.clinicId, now, { email: body.email, name: body.name, role: v.role }, { type: "system", via: "join_code", codeCreatedBy: v.created_by });
  } catch (e) {
    // gagal setelah klaim (mis. email yang sama didaftarkan bersamaan): kembalikan kuota yang terpakai
    await db.withTenant(row.clinicId, (tx) =>
      tx
        .update(clinicSettings)
        .set({ value: sql`json_set(${clinicSettings.value}, '$.uses', max(${usesOf} - 1, 0))` })
        .where(and(eq(clinicSettings.clinicId, row.clinicId), eq(clinicSettings.id, row.id), sql`json_extract(${clinicSettings.value}, '$.hash') = ${hash}`)),
    );
    if (/unique|constraint/i.test(String((e as Error).message))) throw new AuthError(409, "email_taken", "Email ini sudah terdaftar sebagai staf. Gunakan email lain.");
    throw e;
  }
  const [clinic] = await db.db.select({ name: clinics.name, slug: clinics.slug }).from(clinics).where(eq(clinics.id, row.clinicId));
  return { clinic_name: clinic!.name, clinic_slug: clinic!.slug, role: member.role, email: member.email };
}
