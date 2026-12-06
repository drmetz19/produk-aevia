import { z } from "zod";
import { normalizePhone } from "./crm";

/** Cabang klinik (lokasi layanan). `online` = layanan jarak jauh (mis. DrMetz & Go). */
export const BRANCH_KINDS = ["offline", "online"] as const;
export const publicBranchSchema = z.object({
  slug: z.string(),
  name: z.string(),
  kind: z.enum(BRANCH_KINDS),
  address: z.string().nullable(),
  whatsapp: z.string().nullable(),
  maps_url: z.string().nullable(),
  hours: z.string().nullable(),
});
export type PublicBranch = z.infer<typeof publicBranchSchema>;
export const publicBranchListSchema = z.object({ branches: z.array(publicBranchSchema) });

/** Layanan yang bisa dipilih di Form Cepat (umum, tanpa klaim hasil). */
export const QUICK_SERVICES = ["konsultasi-kulit", "konsultasi-healthy-aging", "komposisi-tubuh", "perawatan-wajah", "lainnya"] as const;
export type QuickService = (typeof QUICK_SERVICES)[number];
export const QUICK_SERVICE_LABELS: Record<QuickService, string> = {
  "konsultasi-kulit": "Konsultasi kulit",
  "konsultasi-healthy-aging": "Konsultasi healthy aging",
  "komposisi-tubuh": "Komposisi tubuh & berat badan",
  "perawatan-wajah": "Perawatan wajah",
  lainnya: "Lainnya / belum yakin",
};
export const PREFERRED_TIMES = ["pagi", "siang", "sore", "malam"] as const;
export const PREFERRED_TIME_LABELS: Record<(typeof PREFERRED_TIMES)[number], string> = {
  pagi: "Pagi (08.00–11.00)",
  siang: "Siang (11.00–14.00)",
  sore: "Sore (14.00–17.00)",
  malam: "Malam (17.00–20.00)",
};
export const QUICK_STATUSES = ["new", "contacted", "booked", "done", "cancelled"] as const;
export type QuickStatus = (typeof QUICK_STATUSES)[number];
export const QUICK_STATUS_LABELS: Record<QuickStatus, string> = {
  new: "Baru",
  contacted: "Sudah dihubungi",
  booked: "Terjadwal",
  done: "Selesai",
  cancelled: "Batal",
};

const waSchema = z
  .string()
  .max(32)
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "Nomor WhatsApp belum sesuai. Contoh: 0812 3456 7890." });
      return z.NEVER;
    }
    return n;
  });

/** Isian Form Cepat (publik, tanpa login). `website` = honeypot anti-bot: harus kosong. */
export const quickRegistrationInputSchema = z.object({
  branch: z.string().min(2).max(48),
  name: z.string().trim().min(2, "Mohon isi nama Anda.").max(120),
  phone: waSchema,
  email: z.string().trim().toLowerCase().max(254).pipe(z.email({ error: "Alamat email belum sesuai." })).optional(),
  service: z.enum(QUICK_SERVICES),
  complaint: z.string().trim().max(1000).optional(),
  preferred_date: z.iso.date().optional(),
  preferred_time: z.enum(PREFERRED_TIMES).optional(),
  consent_contact: z.literal(true, { error: "Mohon setujui agar tim klinik boleh menghubungi Anda." }),
  source: z.enum(["form", "qr"]).default("form"),
  utm: z.record(z.string().max(40), z.string().max(200)).optional(),
  website: z.string().max(0).optional(),
});
export type QuickRegistrationInput = z.infer<typeof quickRegistrationInputSchema>;

export const quickRegistrationReceiptSchema = z.object({
  id: z.uuid(),
  ticket: z.string(),
  branch: publicBranchSchema,
});

export const staffQuickRegistrationSchema = z.object({
  id: z.uuid(),
  ticket: z.string(),
  branch_slug: z.string(),
  branch_name: z.string(),
  contact_id: z.uuid().nullable(),
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  service: z.enum(QUICK_SERVICES),
  complaint: z.string().nullable(),
  preferred_date: z.string().nullable(),
  preferred_time: z.enum(PREFERRED_TIMES).nullable(),
  status: z.enum(QUICK_STATUSES),
  staff_note: z.string().nullable(),
  source: z.enum(["form", "qr", "staff", "simulation"]),
  created_at: z.string(),
});
export type StaffQuickRegistration = z.infer<typeof staffQuickRegistrationSchema>;
export const staffQuickRegistrationListSchema = z.object({
  items: z.array(staffQuickRegistrationSchema),
  /** Ringkasan per cabang (semua status) untuk tab filter di console. */
  summary: z.array(z.object({ branch_slug: z.string(), branch_name: z.string(), kind: z.enum(BRANCH_KINDS), total: z.number().int(), new: z.number().int() })),
});
export const quickRegistrationListQuerySchema = z.object({
  branch: z.string().max(48).optional(),
  status: z.enum(QUICK_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export const quickRegistrationUpdateSchema = z
  .object({ status: z.enum(QUICK_STATUSES).optional(), staff_note: z.string().trim().max(1000).nullable().optional() })
  .refine((v) => v.status !== undefined || v.staff_note !== undefined, { message: "Tidak ada perubahan." });

/** Nomor tiket pendek yang mudah disebut di telepon/WA (dari id). */
export const quickTicket = (id: string) => `FC-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
