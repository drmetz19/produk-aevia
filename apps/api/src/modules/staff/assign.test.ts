import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";
import { minimalPayload } from "../integrations/dispatcher";

// Staf yang ditugaskan pada konsultasi: dipilih saat menerima, dapat diubah sesudahnya (admin klinik / staf yang ditugaskan).
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-22T03:00:00Z");
const FUTURE = "2026-12-29T02:00:00.000Z";
const LATER = "2026-12-30T03:30:00.000Z";
const URL_OK = "https://meet.google.com/abc-defg-hij";
const sent: { email: string; code: string }[] = [];

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  app = await buildApp({ db, jwtSecret: "test-secret-test-secret-test-secret-123", now: () => clock, anthropicApiKey: "", otpSender: { send: async (m: MailMessage) => void (m.code && sent.push({ email: m.email, code: m.code })) } });
}, 300_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

const lastCode = (email: string) => [...sent].reverse().find((m) => m.email === email)!.code;
async function staff(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
}
async function patient(slug: string, email: string) {
  await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email } });
  return (await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/verify`, payload: { email, code: lastCode(email) } })).json().token as string;
}
const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string | null, payload?: object) =>
  app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
const meId = async (t: string) => (await call("GET", "/v1/staff/me", t)).json().id as string;

let n = 0;
async function newRequest() {
  const programs = (await app.inject("/v1/clinics/drmetz/programs")).json().programs;
  const t = await patient("drmetz", `tugas${++n}@contoh.test`);
  const r = (await call("POST", "/v1/consultation-requests", t, { program_id: programs[0].id, prep: { tujuan: "", keluhan: "", pertanyaan: [], konteks_assessment: "" } })).json();
  return { id: r.id as string, token: t };
}
const audits = (id: string) =>
  db.rows<{ action: string; actor_id: string | null; before: string; after: string }>(sql`SELECT action, actor_id, before, after FROM audit_logs WHERE entity = 'consultation' AND entity_id = ${id} ORDER BY at, rowid`);

let admin: string, drMetz: string, pro2: string, pro2Id: string, drMetzId: string, adminId: string, offId: string;

describe("staf yang ditugaskan", () => {
  beforeAll(async () => {
    admin = await staff("admin@drmetz.test");
    drMetz = await staff("dr.metz@drmetz.test");
    adminId = await meId(admin);
    drMetzId = await meId(drMetz);
    pro2Id = (await call("POST", "/v1/staff/team", admin, { email: "dokter.dua@drmetz.test", name: "dr. Dua", role: "professional" })).json().id;
    pro2 = await staff("dokter.dua@drmetz.test");
    offId = (await call("POST", "/v1/staff/team", admin, { email: "dokter.off@drmetz.test", name: "dr. Nonaktif", role: "professional" })).json().id;
    expect((await call("PUT", `/v1/staff/team/${offId}/active`, admin, { active: false })).statusCode).toBe(200);
  });

  it("daftar pilihan: profesional aktif klinik sendiri saja, tanpa email; bisa dibaca profesional juga", async () => {
    for (const t of [admin, drMetz]) {
      const r = await call("GET", "/v1/staff/assignable-staff", t);
      expect(r.statusCode).toBe(200);
      const ids = r.json().staff.map((s: { id: string }) => s.id);
      expect(ids).toEqual(expect.arrayContaining([drMetzId, pro2Id]));
      expect(ids).not.toContain(adminId);
      expect(ids).not.toContain(offId);
      expect(JSON.stringify(r.json())).not.toContain("@");
    }
    expect((await call("GET", "/v1/staff/assignable-staff", (await newRequest()).token)).statusCode).toBe(403);
  });

  it("terima tanpa professional_id → staf yang menerima; dengan professional_id → staf itu", async () => {
    const a = await newRequest();
    const ok = await call("POST", `/v1/staff/consultation-requests/${a.id}/accept`, drMetz, { scheduled_at: FUTURE, meeting_url: URL_OK });
    expect(ok.statusCode).toBe(200);
    const [rowA] = await db.rows<{ professional_id: string }>(sql`SELECT professional_id FROM consultations WHERE request_id = ${a.id}`);
    expect(rowA!.professional_id).toBe(drMetzId);

    const b = await newRequest();
    const r = await call("POST", `/v1/staff/consultation-requests/${b.id}/accept`, admin, { scheduled_at: FUTURE, meeting_url: URL_OK, professional_id: pro2Id });
    expect(r.statusCode).toBe(200);
    const [rowB] = await db.rows<{ id: string; professional_id: string; patient_id: string }>(sql`SELECT id, professional_id, patient_id FROM consultations WHERE request_id = ${b.id}`);
    expect(rowB!.professional_id).toBe(pro2Id);
    // tampil di detail pasien (staf) dan di halaman konsultasi
    const d = (await call("GET", `/v1/staff/patients/${rowB!.patient_id}`, admin)).json();
    expect(d.requests[0].consultation.professional).toEqual({ id: pro2Id, name: "dr. Dua" });
    expect((await call("GET", `/v1/staff/consultations/${rowB!.id}`, pro2)).json().professional).toEqual({ id: pro2Id, name: "dr. Dua" });
    // pasien tidak menerima data staf
    expect((await call("GET", "/v1/consultation-requests/mine", b.token)).json().requests[0].consultation.professional).toBeUndefined();
  });

  it("terima dengan staf klinik lain, staf nonaktif, admin, id pasien, atau id asal → 400; permintaan tetap menunggu", async () => {
    const other = await meId(await staff("admin@demo-partner.test"));
    const r = await newRequest();
    const [pt] = await db.rows<{ patient_id: string }>(sql`SELECT patient_id FROM consultation_requests WHERE id = ${r.id}`);
    for (const pid of [other, offId, adminId, pt!.patient_id, "00000000-0000-4000-8000-000000000000"]) {
      const res = await call("POST", `/v1/staff/consultation-requests/${r.id}/accept`, admin, { scheduled_at: FUTURE, meeting_url: URL_OK, professional_id: pid });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("bad_professional");
    }
    expect((await call("POST", `/v1/staff/consultation-requests/${r.id}/accept`, admin, { scheduled_at: FUTURE, meeting_url: URL_OK, professional_id: "bukan-uuid" })).statusCode).toBe(400);
    const [st] = await db.rows<{ status: string }>(sql`SELECT status FROM consultation_requests WHERE id = ${r.id}`);
    expect(st!.status).toBe("submitted");
  });

  it("admin mengganti staf, jadwal, tautan → tersimpan, audit + event tercatat; hanya isian yang dikirim yang berubah", async () => {
    const r = await newRequest();
    const k = (await call("POST", `/v1/staff/consultation-requests/${r.id}/accept`, drMetz, { scheduled_at: FUTURE, meeting_url: URL_OK })).json().consultation;

    const res = await call("PATCH", `/v1/staff/consultations/${k.id}`, admin, { professional_id: pro2Id });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: k.id, scheduled_at: FUTURE, meeting_url: URL_OK, status: "scheduled", professional: { id: pro2Id, name: "dr. Dua" } });
    const au = await audits(k.id);
    expect(au.map((a) => a.action)).toEqual(["consultation.update"]);
    expect(au[0]!.actor_id).toBe(adminId);
    expect(JSON.parse(au[0]!.before)).toEqual({ professional_id: drMetzId, professional_name: "dr. Metz" });
    expect(JSON.parse(au[0]!.after)).toEqual({ professional_id: pro2Id, professional_name: "dr. Dua" });
    const ev = await db.rows<{ payload: string }>(sql`SELECT payload FROM events WHERE type = 'consultation.updated' AND json_extract(payload, '$.consultation_id') = ${k.id}`);
    expect(ev.length).toBe(1);
    expect(JSON.parse(ev[0]!.payload).changed).toBe("professional_id");
    expect(minimalPayload(JSON.parse(ev[0]!.payload)).changed).toBe("professional_id");

    const res2 = await call("PATCH", `/v1/staff/consultations/${k.id}`, admin, { scheduled_at: LATER, meeting_url: "https://zoom.us/j/123" });
    expect(res2.json()).toMatchObject({ scheduled_at: LATER, meeting_url: "https://zoom.us/j/123", professional: { id: pro2Id } });
    // riwayat perubahan konsultasi ikut tampil di tab Audit
    const tab = (await call("GET", `/v1/staff/consultations/${k.id}/audit`, admin)).json().entries;
    expect(tab.filter((e: { action: string }) => e.action === "consultation.update").length).toBe(2);
    // tidak ada perubahan → tidak ada audit baru
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, admin, { meeting_url: "https://zoom.us/j/123" })).statusCode).toBe(200);
    expect((await audits(k.id)).length).toBe(2);
    // pasien melihat jadwal baru
    expect((await call("GET", "/v1/consultation-requests/mine", r.token)).json().requests[0].consultation).toMatchObject({ scheduled_at: LATER, meeting_url: "https://zoom.us/j/123" });
  });

  it("staf yang ditugaskan boleh mengubah/menyerahkan; profesional lain ditolak 403; isian tak valid 400", async () => {
    const r = await newRequest();
    const k = (await call("POST", `/v1/staff/consultation-requests/${r.id}/accept`, admin, { scheduled_at: FUTURE, meeting_url: URL_OK, professional_id: pro2Id })).json().consultation;
    const denied = await call("PATCH", `/v1/staff/consultations/${k.id}`, drMetz, { scheduled_at: LATER });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toBe("not_assigned");
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, { scheduled_at: "2026-12-01T00:00:00Z" })).json().error).toBe("bad_schedule");
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, { meeting_url: "http://x.test" })).statusCode).toBe(400);
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, {})).statusCode).toBe(400);
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, { professional_id: offId })).json().error).toBe("bad_professional");
    // diserahkan ke dr. Metz → dr. Metz kini boleh, dr. Dua tidak lagi
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, { professional_id: drMetzId })).statusCode).toBe(200);
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, pro2, { scheduled_at: LATER })).statusCode).toBe(403);
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, drMetz, { scheduled_at: LATER })).statusCode).toBe(200);
    expect((await call("GET", `/v1/staff/consultations/${k.id}`, drMetz)).json()).toMatchObject({ scheduled_at: LATER, professional: { id: drMetzId } });
  });

  it("klinik lain 404; pasien 403; konsultasi selesai/dibatalkan 409", async () => {
    const r = await newRequest();
    const k = (await call("POST", `/v1/staff/consultation-requests/${r.id}/accept`, admin, { scheduled_at: FUTURE, meeting_url: URL_OK, professional_id: pro2Id })).json().consultation;
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, await staff("admin@demo-partner.test"), { professional_id: pro2Id })).statusCode).toBe(404);
    expect((await call("PATCH", `/v1/staff/consultations/${k.id}`, r.token, { scheduled_at: LATER })).statusCode).toBe(403);
    for (const status of ["completed", "cancelled"]) {
      await db.rows(sql`UPDATE consultations SET status = ${status} WHERE id = ${k.id} RETURNING id`);
      const res = await call("PATCH", `/v1/staff/consultations/${k.id}`, admin, { scheduled_at: LATER });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("consultation_closed");
    }
    expect((await audits(k.id)).length).toBe(0);
  });

  it("tercantum di OpenAPI", async () => {
    const doc = (await app.inject("/v1/openapi.json")).json();
    expect(doc.paths["/v1/staff/consultations/{id}"].patch).toBeTruthy();
    expect(doc.paths["/v1/staff/assignable-staff"].get).toBeTruthy();
  });
});
