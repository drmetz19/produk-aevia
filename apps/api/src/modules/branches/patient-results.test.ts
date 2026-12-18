import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";

// Pasien melihat hasil analisa MILIKNYA sendiri (hanya-baca). Penjaga akses: pasien lain / klinik lain → daftar kosong atau 404.
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-06T03:00:00Z");
const sent: { email: string; code: string }[] = [];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  app = await buildApp({
    db,
    jwtSecret: "test-secret-test-secret-test-secret-123",
    now: () => clock,
    anthropicApiKey: "",
    encryptionKey: new Uint8Array(32).fill(3),
    otpSender: { send: async (m: MailMessage) => void (m.code && sent.push({ email: m.email, code: m.code })) },
  });
}, 300_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

const lastCode = (email: string) => [...sent].reverse().find((m) => m.email === email)!.code;
async function patient(slug: string, email: string) {
  await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email } });
  return (await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/verify`, payload: { email, code: lastCode(email) } })).json().token as string;
}
async function staff(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const results = (t: string | null) => app.inject({ method: "GET", url: "/v1/me/analysis-results", headers: t ? auth(t) : {} });
const file = (t: string | null, id: string) => app.inject({ method: "GET", url: `/v1/me/analysis-files/${id}`, headers: t ? auth(t) : {} });

describe("pasien melihat hasil analisa sendiri", () => {
  let dr: string;
  let pa: string; // pasien A, drmetz
  let pb: string; // pasien B, drmetz
  let pc: string; // pasien C, demo-partner (klinik lain)
  let regId: string;
  let fileId: string;

  beforeAll(async () => {
    dr = await staff("dr.metz@drmetz.test");
    pa = await patient("drmetz", "pasien-a@contoh.test");
    pb = await patient("drmetz", "pasien-b@contoh.test");
    pc = await patient("demo-partner", "pasien-c@contoh.test");
    // Pasien A mendaftar sendiri saat login → kunjungan tertaut ke kontak akunnya (email di form publik tanpa login TIDAK menautkan).
    const r = await app.inject({
      method: "POST",
      url: "/v1/clinics/drmetz/quick-registrations",
      payload: { branch: "bhayangkara", name: "Pasien A", phone: "0812 7000 0001", email: "pasien-a@contoh.test", service: "konsultasi-kulit", consent_contact: true },
      headers: { authorization: `Bearer ${pa}` },
      remoteAddress: "9.9.9.1",
    });
    expect(r.statusCode).toBe(201);
    regId = r.json().id;
  });

  it("tanpa hasil yang dicatat staf, kunjungan tidak muncul (pendaftaran publik kosong tidak bocor ke pasien)", async () => {
    const r = await results(pa);
    expect(r.statusCode).toBe(200);
    expect(r.json().results).toEqual([]);
  });

  it("setelah dokter menempel foto + catatan + rekomendasi, pasien A melihatnya dan bisa membuka fotonya", async () => {
    const up = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${regId}/files`, headers: { ...auth(dr), "content-type": "image/png" }, payload: PNG });
    expect(up.statusCode).toBe(201);
    fileId = up.json().id;
    const patch = await app.inject({
      method: "PATCH",
      url: `/v1/staff/quick-registrations/${regId}`,
      headers: auth(dr),
      payload: { analysis_note: "Hiperpigmentasi ringan di pipi.", recommendations: ["Gunakan sunscreen SPF 50 setiap pagi"], staff_note: "CATATAN-INTERNAL" },
    });
    expect(patch.statusCode).toBe(200);

    const r = await results(pa);
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.results).toHaveLength(1);
    expect(body.results[0]).toMatchObject({ id: regId, branch_name: "DrMetz Bhayangkara", analysis_note: "Hiperpigmentasi ringan di pipi.", recommendations: ["Gunakan sunscreen SPF 50 setiap pagi"] });
    expect(body.results[0].files.map((f: { id: string }) => f.id)).toEqual([fileId]);
    // data internal tidak ikut
    const raw = r.payload;
    expect(raw).not.toContain("CATATAN-INTERNAL");
    expect(raw).not.toContain("6281270000001");
    expect(r.headers["cache-control"]).toBe("private, no-store");

    const f = await file(pa, fileId);
    expect(f.statusCode).toBe(200);
    expect(f.headers["content-type"]).toBe("image/png");
    expect(f.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(f.rawPayload, PNG)).toBe(0);
  });

  it("pasien lain di klinik yang sama: daftar kosong, foto pasien A → 404", async () => {
    expect((await results(pb)).json().results).toEqual([]);
    expect((await file(pb, fileId)).statusCode).toBe(404);
  });

  it("pasien klinik lain: daftar kosong, foto → 404", async () => {
    expect((await results(pc)).json().results).toEqual([]);
    expect((await file(pc, fileId)).statusCode).toBe(404);
  });

  it("tanpa login → 401; token staf → 403; id bukan uuid → 400", async () => {
    expect((await results(null)).statusCode).toBe(401);
    expect((await file(null, fileId)).statusCode).toBe(401);
    expect((await results(dr)).statusCode).toBe(403);
    expect((await file(dr, fileId)).statusCode).toBe(403);
    expect((await file(pa, "bukan-uuid")).statusCode).toBe(400);
    expect((await file(pa, "00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
  });

  it("pasien tanpa kontak tertaut tidak melihat apa pun, walau nomor teleponnya sama dengan pendaftaran orang lain", async () => {
    // Pasien B baru: pendaftaran dengan email lain tidak tertaut ke pasien B.
    const r = await app.inject({
      method: "POST",
      url: "/v1/clinics/drmetz/quick-registrations",
      payload: { branch: "cibadak", name: "Orang Lain", phone: "0812 7000 0002", service: "konsultasi-kulit", consent_contact: true },
      remoteAddress: "9.9.9.2",
    });
    const other = r.json().id as string;
    await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${other}/files`, headers: { ...auth(dr), "content-type": "image/png" }, payload: PNG });
    expect((await results(pb)).json().results).toEqual([]);
    expect((await results(pa)).json().results.map((x: { id: string }) => x.id)).toEqual([regId]);
  });

  it("kunjungan dibatalkan disembunyikan dari pasien beserta fotonya", async () => {
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${regId}`, headers: auth(dr), payload: { status: "cancelled" } });
    expect((await results(pa)).json().results).toEqual([]);
    expect((await file(pa, fileId)).statusCode).toBe(404);
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${regId}`, headers: auth(dr), payload: { status: "done" } });
    expect((await results(pa)).json().results).toHaveLength(1);
  });

  it("pengambilalihan lewat email form publik gagal: hasil korban tidak muncul di akun penyerang (e2e)", async () => {
    const VICTIM = "0812 7100 0001";
    await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload: { branch: "bhayangkara", name: "Penyerang", phone: VICTIM, email: "penyerang-e2e@contoh.test", service: "konsultasi-kulit", consent_contact: true }, remoteAddress: "9.9.8.1" });
    const attacker = await patient("drmetz", "penyerang-e2e@contoh.test");
    const intake = await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: auth(dr), payload: { branch: "bhayangkara", name: "Korban", phone: VICTIM, complaint: "Flek" } });
    const rid = intake.json().id as string;
    const up = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${rid}/files`, headers: { ...auth(dr), "content-type": "image/png" }, payload: PNG });
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${rid}`, headers: auth(dr), payload: { analysis_note: "RAHASIA-KORBAN" } });
    const r = await results(attacker);
    expect(r.json().results).toEqual([]);
    expect(r.payload).not.toContain("RAHASIA-KORBAN");
    expect((await file(attacker, up.json().id)).statusCode).toBe(404);
  });

  it("pasien sah yang login lalu mendaftar sendiri tetap melihat hasilnya", async () => {
    const tok = await patient("drmetz", "sah-e2e@contoh.test");
    const r = await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", headers: auth(tok), payload: { branch: "cibadak", name: "Pasien Sah", phone: "0812 7100 0002", service: "konsultasi-kulit", consent_contact: true }, remoteAddress: "9.9.8.2" });
    const rid = r.json().id as string;
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${rid}`, headers: auth(dr), payload: { analysis_note: "Catatan untuk pasien sah" } });
    expect((await results(tok)).json().results.map((x: { id: string }) => x.id)).toEqual([rid]);
  });
});
