import { z } from "zod";
import { contactEmailSchema, contactPhoneSchema } from "./crm";

/**
 * Form Pasien Baru (admin klinik, dari HP): hampir semua isian berupa pilihan tap.
 * Disimpan di contacts.intake (data kontak klinik, bukan rekam medis).
 */

/** Sumber yang ditawarkan di form → nilai CONTACT_SOURCES. */
export const INTAKE_SOURCES = [
  { value: "walk_in", label: "Datang langsung" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "social", label: "Instagram/TikTok" },
  { value: "ads", label: "Iklan" },
  { value: "referral", label: "Rujukan" },
  { value: "event", label: "Event" },
  { value: "other", label: "Lainnya" },
] as const;

export const INTAKE_CONCERNS = [
  { value: "wrinkles", label: "Kerutan & garis halus" },
  { value: "pigmentation", label: "Flek & melasma" },
  { value: "acne", label: "Jerawat & bekasnya" },
  { value: "sagging", label: "Kulit kendur" },
  { value: "texture", label: "Pori & tekstur" },
  { value: "dull", label: "Kulit kusam" },
  { value: "body", label: "Berat badan & bentuk tubuh" },
  { value: "sleep_energy", label: "Tidur & energi" },
  { value: "other", label: "Lainnya" },
] as const;

export const INTAKE_DURATIONS = [
  { value: "lt_1m", label: "Kurang dari 1 bulan" },
  { value: "1_6m", label: "1–6 bulan" },
  { value: "6_12m", label: "6–12 bulan" },
  { value: "gt_1y", label: "Lebih dari 1 tahun" },
] as const;

export const INTAKE_TREATMENTS = [
  { value: "none", label: "Belum pernah" },
  { value: "actives", label: "Skincare bahan aktif" },
  { value: "peeling", label: "Peeling" },
  { value: "laser", label: "Laser" },
  { value: "injectables", label: "Filler atau botox" },
  { value: "skin_booster", label: "Skin booster" },
  { value: "other", label: "Lainnya" },
] as const;

export const INTAKE_GOALS = [
  { value: "fresher", label: "Wajah lebih segar" },
  { value: "even_bright", label: "Kulit lebih rata & cerah" },
  { value: "firmer", label: "Lebih kencang" },
  { value: "ideal_weight", label: "Berat badan ideal" },
  { value: "sleep_energy", label: "Tidur & energi lebih baik" },
] as const;

type Opt = readonly { value: string; label: string }[];
const vals = <T extends Opt>(o: T) => o.map((x) => x.value) as unknown as [T[number]["value"], ...T[number]["value"][]];
const labelOf = (o: Opt, v: string) => o.find((x) => x.value === v)?.label ?? v;

const multi = <T extends Opt>(o: T, msg: string) => z.array(z.enum(vals(o), { error: msg })).max(o.length).transform((a) => [...new Set(a)]);

export const contactIntakeSchema = z.object({
  concerns: multi(INTAKE_CONCERNS, "Pilihan keluhan belum dikenal.").refine((a) => a.length > 0, { message: "Pilih setidaknya satu keluhan utama." }),
  duration: z.enum(vals(INTAKE_DURATIONS), { error: "Pilihan lama keluhan belum dikenal." }).nullable().default(null),
  severity: z.number().int().min(1).max(10).nullable().default(null),
  treatments: multi(INTAKE_TREATMENTS, "Pilihan perawatan belum dikenal.").default([]),
  goals: multi(INTAKE_GOALS, "Pilihan target belum dikenal.").default([]),
  program_id: z.uuid().nullable().default(null),
  program_name: z.string().max(200).nullable().default(null),
  recorded_by: z.string().max(120).nullable().default(null),
  recorded_at: z.string().nullable().default(null),
  consent_recorded: z.literal(true),
});
export type ContactIntake = z.infer<typeof contactIntakeSchema>;

/** Bentuk keluaran (respons API): tanpa transform/default supaya serializer respons bisa memakainya. */
export const contactIntakeViewSchema = z.object({
  concerns: z.array(z.string()),
  duration: z.string().nullable(),
  severity: z.number().nullable(),
  treatments: z.array(z.string()),
  goals: z.array(z.string()),
  program_id: z.string().nullable(),
  program_name: z.string().nullable(),
  recorded_by: z.string().nullable(),
  recorded_at: z.string().nullable(),
  consent_recorded: z.boolean(),
});

/** POST /v1/staff/contacts — isi Form Pasien Baru. */
export const newPatientIntakeSchema = z.object({
  name: z.string().trim().min(2, { message: "Isi nama pasien." }).max(120),
  phone: contactPhoneSchema,
  email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), contactEmailSchema.optional()),
  source: z.enum(vals(INTAKE_SOURCES), { error: "Pilih dari mana pasien datang." }),
  concerns: contactIntakeSchema.shape.concerns,
  duration: contactIntakeSchema.shape.duration,
  severity: contactIntakeSchema.shape.severity,
  treatments: contactIntakeSchema.shape.treatments,
  goals: contactIntakeSchema.shape.goals,
  program_id: z.uuid().nullable().default(null),
  notes: z.string().trim().max(2000).optional(),
  consent: z.literal(true, { error: "Centang persetujuan pasien sebelum menyimpan." }),
});
export type NewPatientIntake = z.infer<typeof newPatientIntakeSchema>;

export const staffContactSchema = z.object({
  id: z.string(),
  patient_id: z.string().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  source: z.string(),
  source_label: z.string(),
  stage: z.string(),
  stage_label: z.string(),
  notes: z.string().nullable(),
  intake: contactIntakeViewSchema.nullable(),
  created_at: z.string(),
});
export type StaffContact = z.infer<typeof staffContactSchema>;
export const staffContactListSchema = z.object({ contacts: z.array(staffContactSchema) });
export const staffContactCreatedSchema = z.object({ contact: staffContactSchema });
export const staffContactListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const staffStageBodySchema = z
  .object({ stage: z.enum(["contacted", "lost", "new"]), lost_reason: z.string().trim().min(2).max(500).optional() })
  .refine((v) => v.stage !== "lost" || v.lost_reason, { message: "Tulis alasan singkat kenapa pasien tidak lanjut.", path: ["lost_reason"] });

/** Ringkasan intake yang dibaca manusia (kartu dokter & daftar admin). */
export function intakeLines(i: z.infer<typeof contactIntakeViewSchema>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [{ label: "Keluhan utama", value: i.concerns.map((c) => labelOf(INTAKE_CONCERNS, c)).join(", ") }];
  if (i.duration) out.push({ label: "Sejak", value: labelOf(INTAKE_DURATIONS, i.duration) });
  if (i.severity) out.push({ label: "Seberapa mengganggu", value: `${i.severity} dari 10` });
  if (i.treatments.length) out.push({ label: "Perawatan sebelumnya", value: i.treatments.map((t) => labelOf(INTAKE_TREATMENTS, t)).join(", ") });
  if (i.goals.length) out.push({ label: "Target", value: i.goals.map((g) => labelOf(INTAKE_GOALS, g)).join(", ") });
  if (i.program_name) out.push({ label: "Minat program", value: i.program_name });
  return out;
}

const OTHER_SOURCES: Record<string, string> = { website: "Situs", phone: "Telepon", email: "Email", aevia: "Daftar sendiri di Aevia" };
export const sourceLabel = (s: string) => INTAKE_SOURCES.find((x) => x.value === s)?.label ?? OTHER_SOURCES[s] ?? s;

/** Pesan WhatsApp untuk mengundang pasien ke halaman klinik di Aevia. Dikirim admin sendiri lewat aplikasi WhatsApp. */
export function waInviteUrl(phone: string, name: string | null, clinicName: string, link: string): string {
  const hi = name ? `Halo ${name.split(" ")[0]},` : "Halo,";
  const text = `${hi} terima kasih sudah menghubungi ${clinicName}. Silakan isi assessment singkat sebelum konsultasi di sini: ${link}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

