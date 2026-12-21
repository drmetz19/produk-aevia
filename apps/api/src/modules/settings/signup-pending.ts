import { and, eq, inArray, sql } from "drizzle-orm";
import { SIGNUP_PENDING_KEY, auditLogs, clinicSettings, clinics, passwordTokens, staff, type Db } from "@aevia/db";
import { LINK_TTL } from "../auth/password";

/**
 * Klinik pendaftaran mandiri yang emailnya belum dibuktikan (`clinic_settings.signup_pending`) tidak boleh mengunci
 * slug dan email selamanya. Setelah masa berlaku link atur password (72 jam) lewat tanpa password dibuat dan tanpa
 * login OTP (keduanya menghapus penanda), slug dan email klinik itu boleh dibebaskan oleh pendaftaran/undangan baru.
 */
export const PENDING_RELEASE_MS = LINK_TTL.set * 60_000;

/** Rujukan eksplisit ke baris klinik di kueri luar (UPDATE/DELETE drizzle bisa menulis kolom tanpa nama tabel). */
const OUTER_ID = sql.raw(`"clinics"."id"`);

const mask = (email: string) => email.replace(/(^.).*(@.*$)/, "$1***$2");

export interface ReleasedPending {
  slug: string;
  created_at: string;
}

/** Slug pengganti untuk klinik yang dibebaskan: "~" tidak lolos skema slug mana pun, jadi tidak bisa bentrok dengan pendaftaran. */
export const releasedSlug = (clinicId: string) => `~r-${clinicId}`;
export const releasedEmail = (staffId: string) => `released+${staffId}@released.invalid`;

/**
 * Bebaskan slug dan email yang diduduki klinik `signup_pending` bila lebih tua dari 72 jam dan belum ada staf kliniknya
 * yang punya password. Klinik tertunda yang masih baru dibiarkan (pemanggil lalu menjawab 409 biasa).
 *
 * Klinik TIDAK dihapus: audit_logs bersifat append-only (trigger audit_logs_no_delete), jadi DELETE cascade klinik yang
 * punya audit `clinic.create` selalu ditolak, dan skema tidak diubah. Sebagai gantinya, dalam SATU batch D1 (transaksi):
 * slug diganti `~r-<id>` (syarat penanda + umur + tanpa password diperiksa di pernyataan itu), email staf diganti
 * alamat `.invalid` dan dinonaktifkan, penanda diberi `released_at` (klinik tetap tersembunyi dari publik), link password
 * lama dihapus, dan audit `clinic.signup_released` ditulis di klinik itu sendiri. Pernyataan setelah yang pertama hanya
 * berlaku bila slug pengganti benar-benar terpasang, jadi pembuatan password yang bersamaan tidak bisa terselip.
 */
export async function releaseStalePending(db: Db, now: Date, by: { slug?: string; email?: string }): Promise<ReleasedPending[]> {
  const ids = new Set<string>();
  if (by.slug) for (const c of await db.db.select({ id: clinics.id }).from(clinics).where(eq(clinics.slug, by.slug))) ids.add(c.id);
  if (by.email) for (const s of await db.db.select({ clinicId: staff.clinicId }).from(staff).where(eq(staff.email, by.email))) ids.add(s.clinicId);
  if (ids.size === 0) return [];
  const cutoff = new Date(now.getTime() - PENDING_RELEASE_MS).toISOString();
  const pending = await db.db
    .select({ clinicId: clinicSettings.clinicId, value: clinicSettings.value })
    .from(clinicSettings)
    .where(and(inArray(clinicSettings.clinicId, [...ids]), eq(clinicSettings.key, SIGNUP_PENDING_KEY)));
  const released: ReleasedPending[] = [];
  for (const p of pending) {
    const v = p.value as { email?: string; created_at?: string; released_at?: string };
    if (!v.created_at || v.created_at > cutoff || v.released_at) continue; // masih baru: biarkan
    const [clinic] = await db.db.select({ slug: clinics.slug }).from(clinics).where(eq(clinics.id, p.clinicId));
    const members = await db.db.select({ id: staff.id, email: staff.email }).from(staff).where(eq(staff.clinicId, p.clinicId));
    if (!clinic) continue;
    const tomb = releasedSlug(p.clinicId);
    const d = db.db;
    const done = sql`EXISTS (SELECT 1 FROM "clinics" WHERE "clinics"."id" = ${p.clinicId} AND "clinics"."slug" = ${tomb})`;
    const emails = members.map((m) => m.email);
    const [claimed] = await d.batch([
      d
        .update(clinics)
        .set({ slug: tomb })
        .where(
          and(
            eq(clinics.id, p.clinicId),
            sql`EXISTS (SELECT 1 FROM "clinic_settings" WHERE "clinic_settings"."clinic_id" = ${OUTER_ID} AND "clinic_settings"."key" = ${SIGNUP_PENDING_KEY} AND json_extract("clinic_settings"."value", '$.created_at') <= ${cutoff})`,
            sql`NOT EXISTS (SELECT 1 FROM "staff" JOIN "staff_credentials" ON "staff_credentials"."email" = "staff"."email" WHERE "staff"."clinic_id" = ${OUTER_ID})`,
          ),
        )
        .returning({ id: clinics.id }),
      d
        .update(staff)
        .set({ email: sql`'released+' || "id" || '@released.invalid'`, active: false })
        .where(and(eq(staff.clinicId, p.clinicId), done)),
      d
        .update(clinicSettings)
        .set({ value: sql`json_set("value", '$.released_at', ${now.toISOString()})` })
        .where(and(eq(clinicSettings.clinicId, p.clinicId), eq(clinicSettings.key, SIGNUP_PENDING_KEY), done)),
      d.delete(passwordTokens).where(and(inArray(passwordTokens.email, emails.length ? emails : [""]), done)),
      // audit hanya bila slug pengganti terpasang: INSERT … SELECT dari baris klinik yang slug-nya sudah diganti
      d.insert(auditLogs).select(
        d
          .select({
            id: sql<string>`${crypto.randomUUID()}`.as("id"),
            clinicId: clinics.id,
            actorType: sql<"system">`'system'`.as("actor_type"),
            actorId: sql<null>`NULL`.as("actor_id"),
            entity: sql<string>`'clinic'`.as("entity"),
            entityId: clinics.id,
            action: sql<string>`'clinic.signup_released'`.as("action"),
            before: sql<string>`${JSON.stringify({ slug: clinic.slug, staff_emails: emails, signup_created_at: v.created_at })}`.as("before"),
            after: sql<string>`${JSON.stringify({ slug: tomb, staff_emails: members.map((m) => releasedEmail(m.id)), reason: "email pendaftar tidak dibuktikan dalam 72 jam" })}`.as("after"),
            at: sql<number>`${now.getTime()}`.as("at"),
          })
          .from(clinics)
          .where(and(eq(clinics.id, p.clinicId), eq(clinics.slug, tomb))),
      ),
    ]);
    if (!claimed[0]) continue;
    released.push({ slug: clinic.slug, created_at: v.created_at });
    console.warn(`[signup] klinik tertunda dibebaskan: slug=${clinic.slug} email=${v.email ? mask(v.email) : "-"} dibuat=${v.created_at} (lebih dari 72 jam tanpa password)`);
  }
  return released;
}
