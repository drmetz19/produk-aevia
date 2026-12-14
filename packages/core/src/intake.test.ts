import { describe, expect, it } from "vitest";
import { INTAKE_FORM_TYPES, intakeLinks, isHttpLink, newPatientIntakeSchema, normalizeLink } from "./intake";

describe("simple form: link hasil pemeriksaan", () => {
  it("merapikan alamat tanpa https dan hanya menerima http/https", () => {
    expect(normalizeLink(" www.analyzer.test/r/1 ")).toBe("https://www.analyzer.test/r/1");
    expect(normalizeLink("https://a.test")).toBe("https://a.test");
    expect(isHttpLink("https://a.test/x?y=1")).toBe(true);
    expect(isHttpLink("javascript:alert(1)")).toBe(false);
    expect(isHttpLink("data:text/html,hi")).toBe(false);
    expect(isHttpLink("teks biasa")).toBe(false);
  });
  it("wajib hanya nama + telepon; jenis form selain simple ditolak", () => {
    const ok = newPatientIntakeSchema.safeParse({ name: "Sari", phone: "0812 3456 7890", consent: true });
    expect(ok.success && ok.data).toMatchObject({ form: "simple", source: "walk_in", links: [], complaint: null });
    expect(newPatientIntakeSchema.safeParse({ name: "Sari", phone: "0812 3456 7890", consent: true, form: "slimming" }).success).toBe(false);
    expect(newPatientIntakeSchema.safeParse({ name: "Sari", phone: "0812 3456 7890", consent: true, links: [{ url: "javascript:x" }] }).success).toBe(false);
  });
  it("tampilan hanya menautkan link http/https", () => {
    const v = { form: "simple", complaint: null, medical_record: null, recorded_by: null, recorded_at: null, consent_recorded: true, links: [{ url: "https://a.test", source: "qr" }, { url: "javascript:x", source: "manual" }] };
    expect(intakeLinks(v)).toEqual([{ url: "https://a.test", source: "qr" }]);
  });
  it("pemilih form: simple siap, template comprehensive menyusul", () => {
    expect(INTAKE_FORM_TYPES.filter((f) => f.ready).map((f) => f.key)).toEqual(["simple"]);
    expect(INTAKE_FORM_TYPES.map((f) => f.key)).toEqual(expect.arrayContaining(["slimming", "body_type_mapping"]));
  });
});
