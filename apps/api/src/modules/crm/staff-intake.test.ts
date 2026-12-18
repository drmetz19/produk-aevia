import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let clock = new Date("2026-12-06T03:00:00Z");
const sent: { email: string; code: string }[] = [];
const code = (e: string) => [...sent].reverse().find((m) => m.email === e)!.code;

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

const call = (method: "GET" | "POST", url: string, token: string | null, payload?: object) =>
  app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
const rows = <T>(q: ReturnType<typeof sql>) => db.rows<T>(q);

async function staffToken(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: code(email) } })).json().token as string;
}
async function patient(slug: string, email: string) {
  await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email } });
  const r = (await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/verify`, payload: { email, code: code(email) } })).json();
  const me = (await app.inject({ method: "GET", url: `/v1/clinics/${slug}/me`, headers: { authorization: `Bearer ${r.token}` } })).json();
  return { token: r.token as string, id: me.id as string };
}

let adminA: string;
let pro: string;
let adminB: string;

beforeAll(async () => {
  adminA = await staffToken("admin@drmetz.test");
  pro = await staffToken("dr.metz@drmetz.test");
  adminB = await staffToken("admin@demo-partner.test");
}, 300_000);

const form = (over: Record<string, unknown> = {}) => ({
  name: "Rina Setiawati",
  phone: "0812-1111-2222",
  email: "rina@contoh.test",
  complaint: "Flek di pipi sejak setahun, kulit kusam.",
  medical_record: "RM-0042, peeling 2025",
  links: [
    { url: "https://analyzer.contoh.test/r/abc123", source: "qr" },
    { url: "lab.contoh.test/hasil/9", source: "manual" },
    { url: "https://analyzer.contoh.test/r/abc123", source: "manual" },
  ],
  notes: "Datang bersama kakaknya.",
  consent: true,
  ...over,
});

describe("Simple form pasien baru (staf console)", () => {
  let contactId: string;

  it("admin menyimpan intake: nomor dirapikan, pilihan ganda tidak dobel, tercatat di audit", async () => {
    const r = await call("POST", "/v1/staff/contacts", adminA, form());
    expect(r.statusCode).toBe(201);
    const c = r.json().contact;
    contactId = c.id;
    expect(c).toMatchObject({ name: "Rina Setiawati", phone: "6281211112222", source: "walk_in", source_label: "Datang langsung", stage: "new" });
    expect(c.intake).toMatchObject({ form: "simple", complaint: "Flek di pipi sejak setahun, kulit kusam.", medical_record: "RM-0042, peeling 2025", consent_recorded: true });
    // link tanpa https dirapikan, link dobel dibuang
    expect(c.intake.links).toEqual([
      { url: "https://analyzer.contoh.test/r/abc123", source: "qr" },
      { url: "https://lab.contoh.test/hasil/9", source: "manual" },
    ]);
    expect(c.intake.recorded_by).toEqual(expect.any(String));
    const audit = await rows<{ action: string; actor_type: string }>(sql`select action, actor_type from audit_logs where entity_id = ${contactId}`);
    expect(audit).toContainEqual({ action: "staff.contact.create", actor_type: "staff" });
  });

  it("cukup nama + telepon; tanpa persetujuan, tanpa nama, atau link bukan alamat web ditolak", async () => {
    const min = await call("POST", "/v1/staff/contacts", adminA, { name: "Sari Minimal", phone: "0813 0000 0009", consent: true });
    expect(min.statusCode).toBe(201);
    expect(min.json().contact.intake).toMatchObject({ form: "simple", complaint: null, medical_record: null, links: [] });
    expect(min.json().contact.source).toBe("walk_in");
    const a = await call("POST", "/v1/staff/contacts", adminA, form({ phone: "0813 0000 0001", email: "", consent: false }));
    expect(a.statusCode).toBe(400);
    const b = await call("POST", "/v1/staff/contacts", adminA, form({ phone: "0813 0000 0002", email: "", name: "" }));
    expect(b.statusCode).toBe(400);
    const c = await call("POST", "/v1/staff/contacts", adminA, form({ phone: "0813 0000 0003", email: "", links: [{ url: "javascript:alert(1)", source: "qr" }] }));
    expect(c.statusCode).toBe(400);
    const d = await call("POST", "/v1/staff/contacts", adminA, form({ phone: "0813 0000 0004", email: "", form: "slimming" }));
    expect(d.statusCode).toBe(400);
  });

  it("nomor WA yang sama tidak membuat data ganda (409 + id yang ada)", async () => {
    const r = await call("POST", "/v1/staff/contacts", pro, form({ phone: "+62 812 1111 2222", email: "" }));
    expect(r.statusCode).toBe(409);
    expect(r.json().details.contact_id).toBe(contactId);
  });

  it("daftar: terbaru di atas, bisa dicari nomor; klinik lain tidak melihatnya", async () => {
    clock = new Date(clock.getTime() + 60_000);
    await call("POST", "/v1/staff/contacts", adminA, form({ name: "Budi", phone: "0857 2222 3333", email: "", source: "whatsapp", links: [] }));
    const list = (await call("GET", "/v1/staff/contacts", pro)).json().contacts;
    expect(list[0].name).toBe("Budi");
    const found = (await call("GET", "/v1/staff/contacts?q=1111", adminA)).json().contacts;
    expect(found.map((c: { id: string }) => c.id)).toEqual([contactId]);
    const other = (await call("GET", "/v1/staff/contacts", adminB)).json().contacts;
    expect(other.find((c: { id: string }) => c.id === contactId)).toBeUndefined();
    expect((await call("GET", `/v1/staff/contacts/${contactId}`, adminB)).statusCode).toBe(404);
  });

  it("terisi=1 menyembunyikan kontak kosong dari login OTP pasien, tanpa menghapusnya", async () => {
    const email = "login-saja@contoh.test";
    await patient("drmetz", email);
    const [shell] = await rows<{ id: string }>(sql`select id from contacts where email = ${email}`);
    expect(shell).toBeDefined();
    const all = (await call("GET", "/v1/staff/contacts?limit=100", adminA)).json().contacts;
    expect(all.find((c: { id: string }) => c.id === shell!.id)?.name).toBeNull();
    const filtered = (await call("GET", "/v1/staff/contacts?limit=100&terisi=1", adminA)).json().contacts;
    expect(filtered.find((c: { id: string }) => c.id === shell!.id)).toBeUndefined();
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((c: { name: string | null; phone: string | null; intake: unknown }) => c.name || c.phone || c.intake)).toBe(true);
  });

  it("pasien & tanpa token ditolak", async () => {
    const p = await patient("drmetz", "pasien-lain@contoh.test");
    expect((await call("GET", "/v1/staff/contacts", p.token)).statusCode).toBe(403);
    expect((await call("GET", "/v1/staff/contacts", null)).statusCode).toBe(401);
  });

  it("ubah fase: sudah dihubungi, lalu tidak lanjut wajib alasan", async () => {
    const a = await call("POST", `/v1/staff/contacts/${contactId}/stage`, adminA, { stage: "contacted" });
    expect(a.json().contact.stage).toBe("contacted");
    expect((await call("POST", `/v1/staff/contacts/${contactId}/stage`, adminA, { stage: "lost" })).statusCode).toBe(400);
    const hist = await rows<{ to_stage: string; actor_type: string }>(sql`select to_stage, actor_type from contact_stage_history where contact_id = ${contactId} order by at, id`);
    expect(hist.at(-1)).toEqual({ to_stage: "contacted", actor_type: "staff" });
  });

  it("pasien yang masuk dengan email sama tertaut, dan dokter melihat intake-nya", async () => {
    const p = await patient("drmetz", "rina@contoh.test");
    const r = (await call("GET", `/v1/staff/patients/${p.id}/intake`, pro)).json();
    expect(r.contact).toMatchObject({ id: contactId, patient_id: p.id });
    expect(r.contact.intake.complaint).toBe("Flek di pipi sejak setahun, kulit kusam.");
    const none = await patient("drmetz", "tanpa-intake@contoh.test");
    expect((await call("GET", `/v1/staff/patients/${none.id}/intake`, pro)).json().contact?.intake ?? null).toBeNull();
  });
});
