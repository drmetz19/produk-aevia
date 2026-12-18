import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";

// Staf menautkan kunjungan (mis. walk-in/anonim) ke akun pasien klinik yang sama. Menautkan TIDAK membagikan hasil.
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-20T03:00:00Z");
const sent: { email: string; code: string }[] = [];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  app = await buildApp({ db, jwtSecret: "test-secret-test-secret-test-secret-123", now: () => clock, anthropicApiKey: "", encryptionKey: new Uint8Array(32).fill(3), otpSender: { send: async (m: MailMessage) => void (m.code && sent.push({ email: m.email, code: m.code })) } });
}, 300_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

const lastCode = (email: string) => [...sent].reverse().find((m) => m.email === email)!.code;
async function patient(slug: string, email: string) {
  await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email } });
  const token = (await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/verify`, payload: { email, code: lastCode(email) } })).json().token as string;
  const id = (await db.rows<{ id: string }>(sql`SELECT id FROM patients WHERE email = ${email} AND clinic_id = (SELECT id FROM clinics WHERE slug = ${slug})`))[0]!.id;
  return { token, id };
}
async function staff(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const results = (t: string) => app.inject({ method: "GET", url: "/v1/me/analysis-results", headers: auth(t) });
let n = 0;
async function walkIn(dr: string) {
  const r = await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: auth(dr), payload: { branch: "bhayangkara", name: "Walk-in", phone: `0812 9000 ${String(++n).padStart(4, "0")}`, complaint: "Flek" } });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
}
const link = (t: string, regId: string, patientId: string) => app.inject({ method: "PUT", url: `/v1/staff/quick-registrations/${regId}/account`, headers: auth(t), payload: { patient_id: patientId } });

describe("staf menautkan kunjungan ke akun pasien", () => {
  let dr: string;
  let adminB: string;
  let pa: { token: string; id: string };
  let pb: { token: string; id: string };
  let pc: { token: string; id: string }; // klinik lain

  beforeAll(async () => {
    dr = await staff("dr.metz@drmetz.test");
    adminB = await staff("admin@demo-partner.test");
    pa = await patient("drmetz", "tautan-a@contoh.test");
    pb = await patient("drmetz", "tautan-b@contoh.test");
    pc = await patient("demo-partner", "tautan-c@contoh.test");
  });

  it("cari akun lewat email: hanya klinik sendiri, minimal 3 huruf, hanya staf", async () => {
    const q = (t: string, s: string) => app.inject({ method: "GET", url: `/v1/staff/patient-accounts?q=${encodeURIComponent(s)}`, headers: auth(t) });
    const r = await q(dr, "tautan-a");
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([{ id: pa.id, name: expect.anything(), email: "tautan-a@contoh.test" }].map((x) => ({ ...x, name: r.json().items[0].name })));
    expect((await q(dr, "tautan-c")).json().items).toEqual([]); // akun klinik lain tidak terlihat
    expect((await q(dr, "ta")).statusCode).toBe(400);
    expect((await q(pa.token, "tautan")).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/v1/staff/patient-accounts?q=tautan" })).statusCode).toBe(401);
  });

  it("menautkan: pasien belum melihat apa pun sampai dibagikan; audit tercatat; staf melihat akun penerima", async () => {
    const id = await walkIn(dr);
    await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${id}/files`, headers: { ...auth(dr), "content-type": "image/png" }, payload: PNG });
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${id}`, headers: auth(dr), payload: { analysis_note: "Catatan walk-in" } });
    expect((await results(pa.token)).json().results).toEqual([]);
    const r = await link(dr, id, pa.id);
    expect(r.statusCode).toBe(200);
    expect(r.json().patient_account).toMatchObject({ email: "tautan-a@contoh.test" });
    expect(r.json().shared_at).toBeNull();
    expect((await results(pa.token)).json().results).toEqual([]); // menautkan ≠ membagikan
    const au = await db.rows<{ action: string; actor_id: string; at: number }>(sql`SELECT action, actor_id, at FROM audit_logs WHERE entity_id = ${id} AND action = 'quick_registration.link_account'`);
    expect(au).toHaveLength(1);
    expect(au[0]!.actor_id).toBeTruthy();
    // idempoten, tanpa audit ganda
    expect((await link(dr, id, pa.id)).statusCode).toBe(200);
    expect(await db.rows(sql`SELECT 1 FROM audit_logs WHERE entity_id = ${id} AND action = 'quick_registration.link_account'`)).toHaveLength(1);
    // dibagikan (langkah terpisah) → terlihat
    await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${id}/share`, headers: auth(dr) });
    expect((await results(pa.token)).json().results.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await results(pb.token)).json().results).toEqual([]);
  });

  it("kunjungan yang sudah tertaut ke akun lain tidak ditimpa diam-diam (409); lepas dulu lalu tautkan", async () => {
    const id = await walkIn(dr);
    expect((await link(dr, id, pa.id)).statusCode).toBe(200);
    const clash = await link(dr, id, pb.id);
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error).toBe("account_already_linked");
    const un = await app.inject({ method: "DELETE", url: `/v1/staff/quick-registrations/${id}/account`, headers: auth(dr) });
    expect(un.statusCode).toBe(200);
    expect(un.json().patient_account).toBeNull();
    expect((await link(dr, id, pb.id)).json().patient_account.email).toBe("tautan-b@contoh.test");
    const acts = (await db.rows<{ action: string }>(sql`SELECT action FROM audit_logs WHERE entity_id = ${id} AND action LIKE 'quick_registration.%link_account' ORDER BY at, rowid`)).map((x) => x.action);
    expect(acts).toEqual(["quick_registration.link_account", "quick_registration.unlink_account", "quick_registration.link_account"]);
  });

  it("menautkan/melepas menutup kembali hasil yang sudah dibagikan (supaya tidak otomatis terbuka ke akun baru)", async () => {
    const id = await walkIn(dr);
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${id}`, headers: auth(dr), payload: { analysis_note: "Dibagikan sebelum tertaut" } });
    await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${id}/share`, headers: auth(dr) });
    const r = await link(dr, id, pa.id);
    expect(r.json().shared_at).toBeNull();
    expect((await results(pa.token)).json().results.map((x: { id: string }) => x.id)).not.toContain(id);
  });

  it("lintas klinik ditolak: akun klinik lain 404, kunjungan klinik lain 404", async () => {
    const id = await walkIn(dr);
    expect((await link(dr, id, pc.id)).statusCode).toBe(404);
    expect((await link(adminB, id, pc.id)).statusCode).toBe(404);
    expect((await link(adminB, id, pa.id)).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/v1/staff/quick-registrations/${id}/account`, headers: auth(adminB) })).statusCode).toBe(404);
  });

  it("peran lain ditolak: pasien 403, tanpa login 401, id bukan uuid 400", async () => {
    const id = await walkIn(dr);
    expect((await link(pa.token, id, pa.id)).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: `/v1/staff/quick-registrations/${id}/account`, payload: { patient_id: pa.id } })).statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: `/v1/staff/quick-registrations/${id}/account`, headers: auth(pa.token) })).statusCode).toBe(403);
    expect((await link(dr, id, "bukan-uuid")).statusCode).toBe(400);
  });

  it("kunjungan lewat form publik (tanpa kontak tertaut) bisa ditautkan; kontak CRM akun dipakai, bukan dibuat ganda", async () => {
    const reg = await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload: { branch: "bhayangkara", name: "Anon", phone: "0812 9100 0001", service: "konsultasi-kulit", consent_contact: true }, remoteAddress: "5.5.5.5" });
    const id = reg.json().id as string;
    expect((await link(dr, id, pb.id)).statusCode).toBe(200);
    const c = await db.rows<{ patient_id: string }>(sql`SELECT c.patient_id FROM quick_registrations q JOIN contacts c ON c.id = q.contact_id WHERE q.id = ${id}`);
    expect(c[0]!.patient_id).toBe(pb.id);
    expect((await db.rows<{ n: number }>(sql`SELECT count(*) AS n FROM contacts WHERE patient_id = ${pb.id}`))[0]!.n).toBe(1);
  });

  it("dua kunjungan pada nomor/kontak bersama: menautkan satu tidak memindahkan yang lain", async () => {
    const phone = "0812 9200 0001";
    const mk = async () => (await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: auth(dr), payload: { branch: "bhayangkara", name: "Kembar", phone, complaint: "x" } })).json().id as string;
    const a = await mk();
    const b = await mk();
    const cid = async (id: string) => (await db.rows<{ contact_id: string }>(sql`SELECT contact_id FROM quick_registrations WHERE id = ${id}`))[0]!.contact_id;
    expect(await cid(a)).toBe(await cid(b));
    expect((await link(dr, a, pa.id)).statusCode).toBe(200);
    expect(await cid(a)).not.toBe(await cid(b));
    const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations", headers: auth(dr) })).json().items as { id: string; patient_account: unknown }[];
    expect(list.find((x) => x.id === b)!.patient_account).toBeNull();
    expect(list.find((x) => x.id === a)!.patient_account).not.toBeNull();
  });

  it("shared_at berkas ikut tertutup saat tautan berubah, dan DELETE menutup hasil yang sudah dibagikan", async () => {
    const id = await walkIn(dr);
    const f = (await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${id}/files`, headers: { ...auth(dr), "content-type": "image/png" }, payload: PNG })).json().id as string;
    await link(dr, id, pb.id);
    await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${id}`, headers: auth(dr), payload: { analysis_note: "Akan dibuka" } });
    await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${id}/share`, headers: auth(dr) });
    expect((await app.inject({ method: "GET", url: `/v1/me/analysis-files/${f}`, headers: auth(pb.token) })).statusCode).toBe(200);
    const un = await app.inject({ method: "DELETE", url: `/v1/staff/quick-registrations/${id}/account`, headers: auth(dr) });
    expect(un.json().shared_at).toBeNull();
    expect(un.json().files[0].shared_at).toBeNull();
    expect((await app.inject({ method: "GET", url: `/v1/me/analysis-files/${f}`, headers: auth(pb.token) })).statusCode).toBe(404);
    expect((await results(pb.token)).json().results.map((x: { id: string }) => x.id)).not.toContain(id);
  });

  it("PUT serentak ke dua akun berbeda: tepat satu berhasil, sisanya 409, audit hanya satu", async () => {
    const id = await walkIn(dr);
    const rs = await Promise.all([link(dr, id, pa.id), link(dr, id, pb.id)]);
    const codes = rs.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    expect(await db.rows(sql`SELECT 1 FROM audit_logs WHERE entity_id = ${id} AND action = 'quick_registration.link_account'`)).toHaveLength(1);
  });
});
