import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./client";
import { clinicSettings, clinics } from "./schema";

/**
 * clinic_settings key untuk klinik hasil pendaftaran mandiri yang emailnya belum dibuktikan (value {email, created_at}).
 * Selama penanda ini ada, klinik diperlakukan sebagai tidak ada di semua jalur publik. Dihapus saat admin pendaftar
 * membuat password lewat link email atau berhasil masuk dengan kode OTP email.
 */
export const SIGNUP_PENDING_KEY = "signup_pending";

/** Syarat SQL: klinik (tabel clinics di kueri luar) tidak sedang menunggu bukti email pendaftar. */
export const clinicNotSignupPending = sql`NOT EXISTS (SELECT 1 FROM "clinic_settings" WHERE "clinic_settings"."clinic_id" = "clinics"."id" AND "clinic_settings"."key" = ${SIGNUP_PENDING_KEY})`;

/**
 * Direktori brand publik (tanpa RLS): dipakai sebelum konteks tenant diketahui. Semua pemakainya jalur publik/pasien,
 * jadi klinik `signup_pending` dianggap tidak ada (404) sampai admin pendaftar membuktikan emailnya.
 */
export async function findClinicBySlug({ db }: Pick<Db, "db">, slug: string) {
  const [c] = await db.select().from(clinics).where(and(eq(clinics.slug, slug), clinicNotSignupPending)).limit(1);
  return c ?? null;
}

/** Pernyataan penghapus penanda signup_pending klinik ini bila milik email tersebut (untuk db.batch atau dijalankan langsung). */
export function clearSignupPending({ db }: Pick<Db, "db">, clinicId: string, email: string) {
  return db
    .delete(clinicSettings)
    .where(and(eq(clinicSettings.clinicId, clinicId), eq(clinicSettings.key, SIGNUP_PENDING_KEY), sql`json_extract(${clinicSettings.value}, '$.email') = ${email}`));
}
