import { z } from "zod";
import { contactEmailSchema, contactPhoneSchema } from "./crm";

type Opt = readonly { value: string; label: string }[];
const vals = <T extends Opt>(o: T) => o.map((x) => x.value) as unknown as [T[number]["value"], ...T[number]["value"][]];


/**
 * Form pasien baru (admin klinik, dari HP). Ada dua jenis:
 * - Simple form: nama, telepon, keluhan, rekam medis sebelumnya, link hasil pemeriksaan (bisa dari QR).
 * - Comprehensive form: template per jenis konsultasi (slimming, body type mapping, …) — struktur disiapkan,
 *   isinya menyusul dari template klinik.
 * Disimpan di contacts.intake (data kontak klinik, bukan rekam medis resmi).
 */

/** Sumber kontak → nilai CONTACT_SOURCES. Form simple tidak menanyakannya (default datang langsung). */
export const INTAKE_SOURCES = [
  { value: "walk_in", label: "Datang langsung" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "social", label: "Instagram/TikTok" },
  { value: "ads", label: "Iklan" },
  { value: "referral", label: "Rujukan" },
  { value: "event", label: "Event" },
  { value: "other", label: "Lainnya" },
] as const;

/**
 * Jenis form yang bisa dipilih admin. `ready: false` = template comprehensive yang strukturnya
 * sudah ada tapi isian standarnya belum dimasukkan; tampil di pemilih sebagai "segera".
 */
export const INTAKE_FORM_TYPES = [
  { key: "simple", kind: "simple", label: "Simple form", hint: "Nama, telepon, keluhan, dan link hasil pemeriksaan.", ready: true },
  { key: "slimming", kind: "comprehensive", label: "Slimming", hint: "Template konsultasi slimming klinik.", ready: false },
  { key: "body_type_mapping", kind: "comprehensive", label: "Body Type Mapping", hint: "Template pemetaan body type.", ready: false },
] as const;
export type IntakeFormKey = (typeof INTAKE_FORM_TYPES)[number]["key"];
export const formTypeLabel = (k: string) => INTAKE_FORM_TYPES.find((f) => f.key === k)?.label ?? k;

/**
 * Bentuk template comprehensive (diisi per klinik per jenis konsultasi).
 * Belum dipakai untuk menyimpan; disiapkan supaya template bisa dimasukkan tanpa ubah struktur data.
 */
export const intakeTemplateFieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().min(1).max(200),
  type: z.enum(["text", "long_text", "number", "single", "multi", "scale", "date", "link"]),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  required: z.boolean().default(false),
  hint: z.string().max(300).optional(),
});
export const intakeTemplateSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().min(1).max(120),
  version: z.number().int().min(1),
  sections: z.array(z.object({ title: z.string().min(1).max(120), fields: z.array(intakeTemplateFieldSchema).min(1) })).min(1),
});
export type IntakeTemplate = z.infer<typeof intakeTemplateSchema>;

export const MAX_INTAKE_LINKS = 10;

/** "www.x.com/abc" → "https://www.x.com/abc". Hanya http/https yang diterima. */
export function normalizeLink(raw: string): string {
  const t = raw.trim();
  if (!t) return t;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$|\?|:)/i.test(t)) return `https://${t}`;
  return t;
}
export function isHttpLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname;
  } catch {
    return false;
  }
}

const linkUrl = z.preprocess(
  (v) => (typeof v === "string" ? normalizeLink(v) : v),
  z.string().max(2000, { message: "Link terlalu panjang." }).refine(isHttpLink, { message: "Link harus berupa alamat web (diawali http:// atau https://)." }),
);
export const intakeLinkSchema = z.object({
  url: linkUrl,
  /** manual = diketik/ditempel admin; qr = hasil baca QR dari gambar. */
  source: z.enum(["manual", "qr"]).default("manual"),
});
export type IntakeLink = z.infer<typeof intakeLinkSchema>;

const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().default(null));

const dedupeLinks = (a: IntakeLink[]) => a.filter((l, i) => a.findIndex((x) => x.url === l.url) === i);

export const contactIntakeSchema = z.object({
  form: z.enum(["simple"]).default("simple"),
  complaint: optText(2000),
  medical_record: optText(2000),
  links: z.array(intakeLinkSchema).max(MAX_INTAKE_LINKS).default([]).transform(dedupeLinks),
  recorded_by: z.string().max(120).nullable().default(null),
  recorded_at: z.string().nullable().default(null),
  consent_recorded: z.literal(true),
});
export type ContactIntake = z.infer<typeof contactIntakeSchema>;

/** Bentuk keluaran (respons API): tanpa transform/default supaya serializer respons bisa memakainya. */
export const contactIntakeViewSchema = z.object({
  form: z.string(),
  complaint: z.string().nullable(),
  medical_record: z.string().nullable(),
  links: z.array(z.object({ url: z.string(), source: z.string() })),
  recorded_by: z.string().nullable(),
  recorded_at: z.string().nullable(),
  consent_recorded: z.boolean(),
});

/** POST /v1/staff/contacts — isi Simple form. Wajib: nama lengkap + nomor telepon (untuk mencocokkan). */
export const newPatientIntakeSchema = z.object({
  form: z.literal("simple", { error: "Jenis form ini belum bisa dipakai." }).default("simple"),
  name: z.string().trim().min(2, { message: "Isi nama lengkap pasien." }).max(120),
  phone: contactPhoneSchema,
  email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), contactEmailSchema.optional()),
  source: z.enum(vals(INTAKE_SOURCES), { error: "Sumber pasien belum dikenal." }).default("walk_in"),
  complaint: optText(2000),
  medical_record: optText(2000),
  links: z.array(intakeLinkSchema).max(MAX_INTAKE_LINKS, { message: `Maksimal ${MAX_INTAKE_LINKS} link.` }).default([]),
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
  /** "1" = sembunyikan kontak kosong (tanpa nama, telepon, maupun intake), mis. yang terbentuk otomatis saat pasien login OTP. */
  terisi: z.enum(["1"]).optional(),
});
export const staffStageBodySchema = z
  .object({ stage: z.enum(["contacted", "lost", "new"]), lost_reason: z.string().trim().min(2).max(500).optional() })
  .refine((v) => v.stage !== "lost" || v.lost_reason, { message: "Tulis alasan singkat kenapa pasien tidak lanjut.", path: ["lost_reason"] });

/** Ringkasan intake yang dibaca manusia (kartu dokter & daftar admin). Link ditampilkan terpisah (bisa diklik). */
export function intakeLines(i: z.infer<typeof contactIntakeViewSchema>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (i.complaint) out.push({ label: "Keluhan", value: i.complaint });
  if (i.medical_record) out.push({ label: "Rekam medis sebelumnya", value: i.medical_record });
  return out;
}

/** Link hasil pemeriksaan yang aman ditampilkan sebagai tautan (http/https saja). */
export const intakeLinks = (i: z.infer<typeof contactIntakeViewSchema>) => i.links.filter((l) => isHttpLink(l.url));

const OTHER_SOURCES: Record<string, string> = { website: "Situs", phone: "Telepon", email: "Email", aevia: "Daftar sendiri di Aevia" };
export const sourceLabel = (s: string) => INTAKE_SOURCES.find((x) => x.value === s)?.label ?? OTHER_SOURCES[s] ?? s;

/** Pesan WhatsApp untuk mengundang pasien ke halaman klinik di Aevia. Dikirim admin sendiri lewat aplikasi WhatsApp. */
export function waInviteUrl(phone: string, name: string | null, clinicName: string, link: string): string {
  const hi = name ? `Halo ${name.split(" ")[0]},` : "Halo,";
  const text = `${hi} terima kasih sudah menghubungi ${clinicName}. Silakan isi assessment singkat sebelum konsultasi di sini: ${link}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

