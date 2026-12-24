import { z } from "zod";
import { normalizePhone } from "./crm";
import { annotationSchema } from "./clinical";
import { detectEmergency } from "./guardrail";
import { questions, resultSchema, scoreAssessment } from "./assessment";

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

/** Cabang versi admin klinik (termasuk yang nonaktif). Slug tetap sejak dibuat agar QR yang sudah dicetak tetap berlaku. */
export const staffBranchSchema = publicBranchSchema.extend({
  id: z.string(),
  active: z.boolean(),
  sort: z.number().int(),
  created_at: z.string(),
});
export type StaffBranch = z.infer<typeof staffBranchSchema>;
export const staffBranchListSchema = z.object({ branches: z.array(staffBranchSchema) });

/** Teks opsional: kosong/spasi saja → null. */
const optText = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .nullish()
    .transform((v) => (v ? v : null));

/**
 * Isian cabang oleh admin klinik. Slug TIDAK termasuk: dibuat dari nama saat cabang dibuat, lalu tetap.
 * WhatsApp dinormalkan ke 62…; tautan peta hanya http(s); jam buka teks bebas pendek.
 */
export const branchInputSchema = z.object({
  name: z.string().trim().min(2, "Nama cabang minimal 2 karakter.").max(80, "Nama cabang maksimal 80 karakter."),
  kind: z.enum(BRANCH_KINDS, { error: "Jenis cabang belum dikenal." }).default("offline"),
  address: optText(300, "Alamat maksimal 300 karakter."),
  whatsapp: z
    .string()
    .trim()
    .max(32, "Nomor WhatsApp belum sesuai. Contoh: 0812 3456 7890.")
    .nullish()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = normalizePhone(v);
      if (!n) {
        ctx.addIssue({ code: "custom", message: "Nomor WhatsApp belum sesuai. Contoh: 0812 3456 7890." });
        return z.NEVER;
      }
      return n;
    }),
  maps_url: optText(500, "Tautan peta maksimal 500 karakter.").refine((v) => v === null || /^https?:\/\/[^\s<>"']+$/i.test(v), "Tautan peta harus diawali http:// atau https://."),
  hours: optText(120, "Jam buka maksimal 120 karakter."),
  sort: z.number().int().min(0, "Urutan minimal 0.").max(999, "Urutan maksimal 999.").optional(),
  active: z.boolean().default(true),
});
export type BranchInput = z.infer<typeof branchInputSchema>;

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

/** Pertanyaan assessment tanpa login: hanya pilihan (sekali ketuk); teks bebas cukup satu di akhir (complaint). */
export const guestQuestions = questions.filter((q) => q.type === "choice");
export const guestAnswersSchema = z
  .array(z.object({ question_id: z.string().max(64), value: z.number().int() }))
  .max(guestQuestions.length)
  .refine(
    (list) => guestQuestions.every((q) => {
      const a = list.filter((x) => x.question_id === q.id);
      return a.length === 1 && q.options.some((o) => o.value === a[0]!.value);
    }),
    "Ada beberapa pertanyaan yang belum terisi. Silakan lengkapi dulu ya.",
  );
export const guestAssessmentSchema = z.object({
  answers: z.array(z.object({ question_id: z.string(), value: z.number().int() })),
  result: resultSchema,
  /** Tulisan pasien memuat tanda darurat. */
  flagged: z.boolean(),
  /** Kapan pasien menyetujui hasilnya dibagikan ke klinik. */
  consented_at: z.string(),
});
export type GuestAssessment = z.infer<typeof guestAssessmentSchema>;
export function buildGuestAssessment(answers: z.infer<typeof guestAnswersSchema>, complaint: string | undefined, now: Date): GuestAssessment {
  return {
    answers,
    result: scoreAssessment(answers.map((a) => ({ ...a, text: null }))),
    flagged: detectEmergency(complaint ?? null),
    consented_at: now.toISOString(),
  };
}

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
  /** Assessment tanpa login (opsional). Data kesehatan: butuh persetujuan tersendiri. */
  assessment: guestAnswersSchema.optional(),
  consent_assessment: z.boolean().optional(),
}).refine((v) => !v.assessment || v.consent_assessment === true, { path: ["consent_assessment"], message: "Mohon setujui agar hasil assessment boleh dilihat tim klinik." });
export type QuickRegistrationInput = z.infer<typeof quickRegistrationInputSchema>;

export const quickRegistrationReceiptSchema = z.object({
  id: z.uuid(),
  ticket: z.string(),
  branch: publicBranchSchema,
  /** Hanya untuk kiriman yang memuat assessment: hasil dari jawaban yang baru saja dikirim. */
  result: resultSchema.nullable().default(null),
  emergency_message: z.string().nullable().default(null),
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

/** Berkas lebih kecil dari ini tidak mungkin gambar/PDF hasil analisa yang utuh. */
export const MIN_QUICK_FILE_BYTES = 32;

export type QuickFileCheck =
  | { ok: true; type: QuickFileType }
  | { ok: false; reason: "empty" | "too_small" | "unsupported" | "corrupt" };

const ascii = (b: Uint8Array, at: number, len: number) => (at + len <= b.length ? String.fromCharCode(...b.subarray(at, at + len)) : "");
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
const u32le = (b: Uint8Array, at: number) => ((b[at + 3]! << 24) >>> 0) + (b[at + 2]! << 16) + (b[at + 1]! << 8) + b[at]!;

/*
 * Catatan keamanan: pemeriksaan di bawah hanya memastikan struktur berkas utuh (tidak terpotong/rusak).
 * Ini BUKAN penangkal polyglot: data setelah EOI/IEND, segmen komentar JPEG, atau isi PDF tidak dipindai
 * untuk markup (pemindaian seperti itu mahal untuk berkas 10 MB dan bisa menolak trailer biner sah, mis.
 * foto bergerak/MPF). Perlindungan dari berkas yang ditafsirkan sebagai HTML ada di sisi penyajian:
 * content-type = jenis hasil deteksi di sini, `x-content-type-options: nosniff`, dan bukan dari asal halaman aplikasi.
 */

/**
 * JPEG: SOI, lalu segmen bertanda panjang yang sah sampai SOS, lalu data gambar yang diakhiri EOI (FF D9).
 * Byte pengisi 00/FF di antara segmen ditoleransi (seperti libjpeg). Data di dalam scan tidak pernah memuat
 * FF D9 (FF di-"stuff" jadi FF 00), jadi FF D9 pertama setelah SOS = EOI. Data setelah EOI (trailer, mis. foto
 * bergerak/metadata pabrikan HP) diterima apa adanya.
 */
function checkJpeg(b: Uint8Array): boolean {
  let p = 2;
  let sos = false;
  while (p + 4 <= b.length) {
    while (b[p] === 0x00 && p + 4 < b.length) p++; // byte pengisi 00 di antara segmen
    if (b[p] !== 0xff) return false;
    while (b[p + 1] === 0xff && p + 2 < b.length) p++; // byte pengisi FF
    if (p + 4 > b.length) return false;
    const m = b[p + 1]!;
    if (m === 0x00 || m === 0xd8 || m === 0xd9) return false;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; } // penanda tanpa panjang
    const len = (b[p + 2]! << 8) | b[p + 3]!;
    if (len < 2 || p + 2 + len > b.length) return false;
    p += 2 + len;
    if (m === 0xda) { sos = true; break; }
  }
  if (!sos) return false;
  for (let i = p; i + 1 < b.length; i++) {
    if (b[i] === 0xff && b[i + 1] === 0xd9) return true;
  }
  return false;
}

/** PNG: tanda tangan 8 byte penuh, IHDR (13 byte, lebar/tinggi > 0) di depan, rantai chunk utuh sampai IEND. */
function checkPng(b: Uint8Array): boolean {
  if (b.length < 8 + 25 + 12) return false;
  if (u32be(b, 8) !== 13 || ascii(b, 12, 4) !== "IHDR" || u32be(b, 16) === 0 || u32be(b, 20) === 0) return false;
  let p = 8;
  while (p + 12 <= b.length) {
    const len = u32be(b, p);
    const type = ascii(b, p + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type) || len > b.length - p - 12) return false;
    p += 12 + len;
    if (type === "IEND") return len === 0;
  }
  return false;
}

/**
 * WebP: ukuran RIFF mencakup minimal "WEBP" + satu kepala chunk dan tidak melebihi panjang berkas
 * (byte tambahan setelah RIFF ditoleransi seperti libwebp), dan chunk pertama VP8/VP8L/VP8X.
 */
function checkWebp(b: Uint8Array): boolean {
  if (b.length < 20) return false;
  const riffEnd = u32le(b, 4) + 8;
  return riffEnd >= 20 && riffEnd <= b.length && ["VP8 ", "VP8L", "VP8X"].includes(ascii(b, 12, 4));
}

/** Jendela akhir tempat %%EOF dicari. Banyak pembaca PDF (mis. pdf.js, Poppler) menoleransi sampah setelah %%EOF. */
export const PDF_EOF_WINDOW = 64 * 1024;

/** PDF: diawali %PDF- dan memuat %%EOF di 64 KB terakhir. */
function checkPdf(b: Uint8Array): boolean {
  const tail = b.subarray(Math.max(0, b.length - PDF_EOF_WINDOW));
  for (let i = tail.length - 5; i >= 0; i--) {
    if (tail[i] === 0x25 && tail[i + 1] === 0x25 && tail[i + 2] === 0x45 && tail[i + 3] === 0x4f && tail[i + 4] === 0x46) return true;
  }
  return false;
}

/**
 * Kenali jenis berkas dari isinya (jangan percaya header content-type), lalu cek strukturnya secara ringan:
 * cukup membaca byte (tanpa dekoder), jadi tetap jalan di Cloudflare Workers.
 */
export function checkQuickFile(b: Uint8Array): QuickFileCheck {
  if (!b.length) return { ok: false, reason: "empty" };
  let type: QuickFileType | null = null;
  let valid = false;
  if (ascii(b, 0, 5) === "%PDF-") [type, valid] = ["application/pdf", checkPdf(b)];
  else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) [type, valid] = ["image/jpeg", checkJpeg(b)];
  else if (b[0] === 0x89 && ascii(b, 1, 7) === "PNG\r\n\x1a\n") [type, valid] = ["image/png", checkPng(b)];
  else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") [type, valid] = ["image/webp", checkWebp(b)];
  if (!type) return { ok: false, reason: "unsupported" };
  if (b.length < MIN_QUICK_FILE_BYTES) return { ok: false, reason: "too_small" };
  return valid ? { ok: true, type } : { ok: false, reason: "corrupt" };
}

/** Jenis berkas yang sah, atau null bila kosong/terlalu kecil/tidak didukung/rusak. */
export function sniffQuickFile(b: Uint8Array): QuickFileType | null {
  const r = checkQuickFile(b);
  return r.ok ? r.type : null;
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
  /** Assessment yang diisi pasien tanpa login; null = tidak ada. */
  assessment: guestAssessmentSchema.nullable().default(null),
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
  summary: z.array(z.object({ branch_slug: z.string(), branch_name: z.string(), kind: z.enum(BRANCH_KINDS), active: z.boolean(), total: z.number().int(), new: z.number().int() })),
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
