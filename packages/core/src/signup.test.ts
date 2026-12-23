import { describe, expect, it } from "vitest";
import { JOIN_CODE_ADMIN_RULE, clinicSignupSchema, formatJoinCode, joinCodeCreateSchema, normalizeJoinCode, staffJoinSchema } from "./signup";

describe("skema pendaftaran mandiri", () => {
  const base = { clinic_name: "Klinik Sinar", name: "Dr. Sinar", email: " Pemilik@Sinar.ID " };
  it("normalisasi email dan slug; slug cadangan ditolak", () => {
    expect(clinicSignupSchema.parse({ ...base, slug: "Klinik-Sinar" })).toMatchObject({ slug: "klinik-sinar", email: "pemilik@sinar.id" });
    for (const s of ["daftar", "gabung", "aevia", "aevia-jakarta", "berkas", "masuk", "admin", "demo"]) expect(clinicSignupSchema.safeParse({ ...base, slug: s }).success, s).toBe(false);
  });
  it("kode undangan: format, normalisasi, bawaan 7 hari / 20 pemakaian", () => {
    expect(normalizeJoinCode(" abcde-23456 ")).toBe("ABCDE23456");
    expect(formatJoinCode("ABCDE23456")).toBe("ABCDE-23456");
    expect(staffJoinSchema.parse({ code: "abcde 23456", name: "Sari", email: "s@x.id" }).code).toBe("ABCDE23456");
    expect(staffJoinSchema.safeParse({ code: "ABC", name: "Sari", email: "s@x.id" }).success).toBe(false);
    expect(joinCodeCreateSchema.parse({ role: "professional" })).toEqual({ role: "professional", days: 7, max_uses: 20 });
    expect(joinCodeCreateSchema.safeParse({ role: "aevia_admin" }).success).toBe(false);
  });
  it("kode Admin klinik: bawaan 3 hari / 1 pemakaian; lebih dari 1 pemakaian atau 3 hari ditolak", () => {
    expect(joinCodeCreateSchema.parse({ role: "clinic_admin" })).toEqual({ role: "clinic_admin", days: 3, max_uses: 1 });
    expect(joinCodeCreateSchema.parse({ role: "clinic_admin", days: 1, max_uses: 1 })).toEqual({ role: "clinic_admin", days: 1, max_uses: 1 });
    const many = joinCodeCreateSchema.safeParse({ role: "clinic_admin", max_uses: 2 });
    expect(many.success).toBe(false);
    expect(many.error!.issues[0]).toMatchObject({ path: ["max_uses"], message: JOIN_CODE_ADMIN_RULE });
    const long = joinCodeCreateSchema.safeParse({ role: "clinic_admin", days: 4 });
    expect(long.success).toBe(false);
    expect(long.error!.issues[0]!.path).toEqual(["days"]);
    expect(joinCodeCreateSchema.parse({ role: "professional", days: 30, max_uses: 100 })).toEqual({ role: "professional", days: 30, max_uses: 100 });
  });
});
