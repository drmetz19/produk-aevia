import { z } from "zod";
import { normalizePhone } from "./crm";
import { annotationSchema } from "./clinical";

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

/**
 * Form Cepat versi admin (console): admin mengisi langsung saat pasien datang/menelepon.
 * Hanya nama, nomor WhatsApp, keluhan, cabang. Izin dihubungi dikonfirmasi lisan oleh admin.
 */
export const staffQuickIntakeSchema = z.object({
  branch: z.string().min(2).max(48),
  name: z.string().trim().min(2, "Mohon isi nama pasien.").max(120),
  phone: waSchema,
  complaint: z.string().trim().max(1000).optional(),
});
export type StaffQuickIntake = z.infer<typeof staffQuickIntakeSchema>;

/** Berkas hasil analisa kulit (gambar/PDF dari alat analisa) yang ditempel ke pendaftaran. */
export const QUICK_FILE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as const;
export type QuickFileType = keyof typeof QUICK_FILE_TYPES;
export const MAX_QUICK_FILE_BYTES = 10 * 1024 * 1024;
/** Satu seri hasil analisa per pendaftaran (kunjungan): maksimal 10 berkas. */
export const MAX_QUICK_FILES = 30;
/** Tautan laporan per pendaftaran (mis. laporan alat skin analyzer dari QR). */
export const MAX_QUICK_LINKS = 20;
export const quickLinkSchema = z.object({
  label: z.string().trim().min(1).max(60),
  url: z.string().trim().max(2000).regex(/^https?:\/\/[^\s<>"']+$/i, "Tautan harus diawali http:// atau https://"),
});
export type QuickLink = z.infer<typeof quickLinkSchema>;
export const quickLinkInputSchema = z.object({ label: z.string().trim().max(60).optional(), url: quickLinkSchema.shape.url });
export const quickFileSchema = z.object({
  id: z.uuid(),
  content_type: z.enum(Object.keys(QUICK_FILE_TYPES) as [QuickFileType, ...QuickFileType[]]),
  bytes: z.number().int(),
  created_at: z.string(),
  /** Keterangan foto, mis. "Depan · UV · sesi 1". */
  caption: z.string().nullable().default(null),
  /** Tanda titik/area di foto (koordinat 0–1 relatif ke foto). */
  annotations: z.array(annotationSchema).default([]),
  /** Kapan berkas dibagikan ke pasien; null = belum (pasien tidak melihat berkas ini). */
  shared_at: z.string().nullable().default(null),
});
export const quickFileUpdateSchema = z
  .object({ caption: z.string().trim().max(200).nullable().optional(), annotations: z.array(annotationSchema).max(50).optional() })
  .refine((v) => v.caption !== undefined || v.annotations !== undefined, { message: "Tidak ada perubahan." });

/** Template rekomendasi bawaan; klinik bisa menggantinya di Pengaturan → Rekomendasi. */
export const DEFAULT_RECOMMENDATIONS = [
  "Gunakan sunscreen SPF 50 setiap pagi, ulangi tiap 3–4 jam",
  "Pembersih wajah lembut 2× sehari",
  "Pelembap sesuai jenis kulit pagi & malam",
  "Serum vitamin C di pagi hari",
  "Retinoid malam hari (mulai 2–3× seminggu)",
  "Hindari memencet jerawat/komedo",
  "Cukup tidur & minum air putih",
  "Kontrol ulang 4 minggu lagi",
] as const;
const recItem = z.string().trim().min(2, "Rekomendasi terlalu pendek.").max(200);
export const recommendationTemplatesSchema = z.object({ items: z.array(recItem).max(50) });
export const recommendationTemplatesViewSchema = z.object({ items: z.array(z.string()), is_default: z.boolean() });
export type QuickFile = z.infer<typeof quickFileSchema>;

/** Kenali jenis berkas dari magic bytes (jangan percaya header content-type). */
export function sniffQuickFile(b: Uint8Array): QuickFileType | null {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 12 && String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === "RIFF" && String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === "WEBP") return "image/webp";
  return null;
}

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
  /** Hasil analisa kulit terlampir (urut unggah). */
  files: z.array(quickFileSchema).default([]),
  /** Catatan dokter/staf atas hasil analisa. */
  analysis_note: z.string().nullable().default(null),
  /** Rekomendasi terpilih (dari template klinik atau ketik sendiri). */
  recommendations: z.array(z.string()).default([]),
  /** Tautan laporan yang bisa diklik (bisa banyak). */
  links: z.array(quickLinkSchema).default([]),
  /** Kapan hasil dibagikan ke pasien; null = belum (pasien tidak melihat). */
  shared_at: z.string().nullable().default(null),
  shared_by_name: z.string().nullable().default(null),
  /** Akun pasien yang akan menerima hasil bila dibagikan (kontak tertaut akun); null = belum tertaut akun, pasien belum bisa melihat. */
  patient_account: z.object({ name: z.string(), email: z.string() }).nullable().default(null),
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
  .object({
    status: z.enum(QUICK_STATUSES).optional(),
    staff_note: z.string().trim().max(1000).nullable().optional(),
    analysis_note: z.string().trim().max(3000).nullable().optional(),
    recommendations: z.array(recItem).max(30).optional(),
    links: z.array(quickLinkSchema).max(MAX_QUICK_LINKS).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Tidak ada perubahan." });

/** Nomor tiket pendek yang mudah disebut di telepon/WA (dari id). */
export const quickTicket = (id: string) => `FC-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** Tautan/QR unggah hasil analisa dari HP (tanpa login), terikat ke satu pendaftaran, berlaku singkat. */
export const UPLOAD_LINK_TTL_MINUTES = 120;
export const uploadLinkSchema = z.object({ token: z.string(), expires_at: z.string() });
export type UploadLink = z.infer<typeof uploadLinkSchema>;
export const publicUploadInfoSchema = z.object({
  clinic_name: z.string(),
  branch_name: z.string(),
  patient: z.string(),
  ticket: z.string(),
  files_count: z.number().int(),
  max_files: z.number().int(),
  expires_at: z.string(),
});
export type PublicUploadInfo = z.infer<typeof publicUploadInfoSchema>;
export const publicUploadReceiptSchema = z.object({ files_count: z.number().int(), max_files: z.number().int() });

/**
 * Hasil analisa kulit untuk PASIEN (hanya-baca): satu kunjungan Form Cepat milik pasien itu sendiri.
 * Tidak memuat data internal (catatan staf, nomor telepon, status CRM). Berkas dibuka lewat id, tanpa kunci penyimpanan.
 */
export const patientAnalysisFileSchema = quickFileSchema;
export const patientAnalysisSchema = z.object({
  id: z.uuid(),
  ticket: z.string(),
  branch_name: z.string(),
  created_at: z.string(),
  /** Catatan dokter atas hasil analisa. */
  analysis_note: z.string().nullable(),
  /** Rekomendasi dokter. */
  recommendations: z.array(z.string()),
  links: z.array(quickLinkSchema),
  files: z.array(patientAnalysisFileSchema),
});
export type PatientAnalysis = z.infer<typeof patientAnalysisSchema>;
export const patientAnalysisListSchema = z.object({ results: z.array(patientAnalysisSchema) });

/** Staf menautkan kunjungan ke akun pasien klinik yang sama (mencari lewat email akun). */
export const patientAccountSearchQuerySchema = z.object({ q: z.string().trim().min(3, "Ketik minimal 3 huruf email.").max(120) });
export const patientAccountListSchema = z.object({ items: z.array(z.object({ id: z.uuid(), name: z.string(), email: z.string() })) });
export const quickAccountLinkSchema = z.object({ patient_id: z.uuid() });
