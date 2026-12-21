import { z } from "zod";
import { emailSchema } from "./auth";
import { RESERVED_SLUGS, slugSchema, teamRoleSchema } from "./settings";

/**
 * Alamat yang tidak boleh diambil lewat pendaftaran mandiri: jalur aplikasi (web/console), nama merek, dan nama umum
 * yang bisa disalahgunakan untuk menyamar. Admin platform tetap bisa memakai sebagian (mis. "demo") lewat Admin → Klinik.
 */
export const SIGNUP_RESERVED_SLUGS = [
  ...RESERVED_SLUGS,
  "aevia",
  "daftar",
  "gabung",
  "berkas",
  "u",
  "demo",
  "login",
  "signup",
  "register",
  "beranda",
  "pengaturan",
  "lupa-password",
  "atur-password",
  "docs",
  "help",
  "bantuan",
  "support",
  "status",
  "blog",
  "mail",
  "cdn",
  "assets",
  "dashboard",
  "official",
  "resmi",
  "klinik",
  "test",
];

export const signupSlugSchema = slugSchema.refine((s) => !SIGNUP_RESERVED_SLUGS.includes(s) && !s.startsWith("aevia-"), "Alamat klinik ini dicadangkan. Pilih yang lain.");

/** Honeypot anti-bot: isian tersembunyi `website` harus kosong. Diperiksa di layanan agar jawabannya generik. */
const honeypot = z.string().max(500).optional();

export const clinicSignupSchema = z.object({
  clinic_name: z.string().trim().min(2, "Nama klinik minimal 2 karakter.").max(80, "Nama klinik maksimal 80 karakter."),
  slug: signupSlugSchema,
  name: z.string().trim().min(2, "Nama Anda minimal 2 karakter.").max(80, "Nama Anda maksimal 80 karakter."),
  email: emailSchema,
  website: honeypot,
});
export type ClinicSignupInput = z.infer<typeof clinicSignupSchema>;
export const clinicSignupReceiptSchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** false bila email atur password gagal terkirim; pengguna bisa memakai "Lupa password". */
  email_sent: z.boolean(),
  message: z.string(),
});
export const signupStatusSchema = z.object({ open: z.boolean() });

/** Kode undangan staf: 10 karakter tanpa huruf/angka yang mudah tertukar (0/O, 1/I/L). Ditampilkan XXXXX-XXXXX. */
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 10;
/** Normalisasi masukan: huruf besar, buang spasi dan tanda hubung. */
export const normalizeJoinCode = (v: string) => v.toUpperCase().replace(/[\s-]+/g, "");
export const formatJoinCode = (v: string) => `${v.slice(0, 5)}-${v.slice(5)}`;

export const staffJoinSchema = z.object({
  code: z
    .string()
    .max(40)
    .transform(normalizeJoinCode)
    .pipe(z.string().regex(/^[A-Z0-9]{10}$/, "Kode undangan terdiri dari 10 huruf/angka, contoh ABCDE-23456.")),
  name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(80, "Nama maksimal 80 karakter."),
  email: emailSchema,
  website: honeypot,
});
export type StaffJoinInput = z.infer<typeof staffJoinSchema>;
export const staffJoinReceiptSchema = z.object({
  clinic_name: z.string(),
  clinic_slug: z.string(),
  role: teamRoleSchema,
  email_sent: z.boolean(),
  message: z.string(),
});

/**
 * Kode berperan Admin klinik memberi akses penuh (termasuk data pasien), jadi dibatasi: sekali pakai dan berlaku
 * maksimal 3 hari. Bawaan tanpa isian: profesional 7 hari / 20 pemakaian, admin klinik 3 hari / 1 pemakaian.
 */
export const JOIN_CODE_ADMIN_MAX_DAYS = 3;
export const JOIN_CODE_ADMIN_MAX_USES = 1;
export const JOIN_CODE_ADMIN_RULE = "Kode untuk Admin klinik hanya boleh dipakai 1 kali dan berlaku maksimal 3 hari.";
export const joinCodeCreateSchema = z
  .object({
    role: teamRoleSchema,
    days: z.number().int().min(1, "Masa berlaku minimal 1 hari.").max(30, "Masa berlaku maksimal 30 hari.").optional(),
    max_uses: z.number().int().min(1, "Batas pemakaian minimal 1.").max(100, "Batas pemakaian maksimal 100.").optional(),
  })
  .transform((v) => {
    const admin = v.role === "clinic_admin";
    return { role: v.role, days: v.days ?? (admin ? JOIN_CODE_ADMIN_MAX_DAYS : 7), max_uses: v.max_uses ?? (admin ? JOIN_CODE_ADMIN_MAX_USES : 20) };
  })
  .superRefine((v, ctx) => {
    if (v.role !== "clinic_admin") return;
    if (v.max_uses > JOIN_CODE_ADMIN_MAX_USES) ctx.addIssue({ code: "custom", path: ["max_uses"], message: JOIN_CODE_ADMIN_RULE });
    if (v.days > JOIN_CODE_ADMIN_MAX_DAYS) ctx.addIssue({ code: "custom", path: ["days"], message: JOIN_CODE_ADMIN_RULE });
  });
export type JoinCodeCreateInput = z.infer<typeof joinCodeCreateSchema>;
export const joinCodeStatusSchema = z.object({
  role: teamRoleSchema,
  expires_at: z.string(),
  max_uses: z.number(),
  uses: z.number(),
  created_at: z.string(),
  /** active = belum kedaluwarsa dan kuota masih ada. */
  status: z.enum(["active", "expired", "exhausted"]),
});
export type JoinCodeStatus = z.infer<typeof joinCodeStatusSchema>;
export const joinCodeViewSchema = z.object({ join_code: joinCodeStatusSchema.nullable() });
/** Kode asli hanya ada di jawaban pembuatan; yang tersimpan hanya hash-nya. */
export const joinCodeCreatedSchema = z.object({ join_code: joinCodeStatusSchema, code: z.string() });
