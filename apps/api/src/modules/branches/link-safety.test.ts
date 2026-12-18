import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";

// Kontak CRM ↔ akun pasien hanya boleh tertaut lewat bukti kuat. Email yang diketik di form publik (tanpa login)
// TIDAK boleh membuat kunjungan orang lain jatuh ke akun pasien lain.
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-06T03:00:00Z");
const sent: { email: string; code: string }[] = [];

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
async function patientLogin(email: string) {
  await app.inject({ method: "POST", url: "/v1/clinics/drmetz/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/clinics/drmetz/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
}
async function staff(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
}
let crmKey = "";
const integ = (payload: object) => app.inject({ method: "POST", url: "/v1/integrations/contacts", payload, headers: { authorization: `Bearer ${crmKey}` } });
const form = (o: Record<string, unknown>) => ({ branch: "bhayangkara", name: "Nama", service: "konsultasi-kulit", consent_contact: true, ...o });
const publicPost = (payload: object, ip: string, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload, remoteAddress: ip, headers });
const ownerOf = async (regId: string) => (await db.rows<{ patient_id: string | null }>(sql`SELECT c.patient_id FROM quick_registrations q LEFT JOIN contacts c ON c.id = q.contact_id WHERE q.id = ${regId}`))[0]?.patient_id ?? null;
const patientIdOf = async (email: string) => (await db.rows<{ id: string }>(sql`SELECT id FROM patients WHERE email = ${email}`))[0]!.id;

describe("penautan kontak ↔ akun pasien", () => {
  beforeAll(async () => {
    const admin = await staff("admin@drmetz.test");
    crmKey = (await app.inject({ method: "POST", url: "/v1/staff/integrations/api-keys", headers: { authorization: `Bearer ${admin}` }, payload: { name: "CRM uji", scopes: ["read:contacts", "write:contacts"] } })).json().secret;
  }, 60_000);

  it("penyerang menaruh nomor korban + emailnya di form publik, lalu login dengan emailnya: kunjungan korban TIDAK jatuh ke akun penyerang", async () => {
    const VICTIM_PHONE = "0812 8000 0001";
    // 1. form publik tanpa login: nomor korban + email penyerang
    expect((await publicPost(form({ name: "Penyerang", phone: VICTIM_PHONE, email: "penyerang@contoh.test" }), "8.8.8.1")).statusCode).toBe(201);
    // 2. penyerang login OTP dengan emailnya (akun pasien baru)
    await patientLogin("penyerang@contoh.test");
    const attackerId = await patientIdOf("penyerang@contoh.test");
    // 3. korban datang; staf memakai nomor korban (juga lewat form publik oleh korban sendiri)
    const dr = await staff("dr.metz@drmetz.test");
    const staffReg = await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: { authorization: `Bearer ${dr}` }, payload: { branch: "bhayangkara", name: "Korban", phone: VICTIM_PHONE, complaint: "Flek" } });
    expect(staffReg.statusCode).toBe(201);
    const victimPublic = await publicPost(form({ name: "Korban", phone: VICTIM_PHONE }), "8.8.8.2");
    expect(await ownerOf(staffReg.json().id)).not.toBe(attackerId);
    expect(await ownerOf(victimPublic.json().id)).not.toBe(attackerId);
  });

  it("penyerang yang sudah login lalu menaruh nomor korban di form publik: kontak akunnya tidak berubah dan tidak menyerap kunjungan korban", async () => {
    const tok = await patientLogin("penyerang2@contoh.test");
    const attackerId = await patientIdOf("penyerang2@contoh.test");
    const VICTIM_PHONE = "0812 8000 0002";
    // form publik tanpa token, email penyerang (sudah punya akun) + nomor korban
    await publicPost(form({ name: "Penyerang", phone: VICTIM_PHONE, email: "penyerang2@contoh.test" }), "8.8.8.3");
    const own = await db.rows<{ phone: string | null }>(sql`SELECT phone FROM contacts WHERE patient_id = ${attackerId}`);
    expect(own[0]?.phone ?? null).toBeNull();
    const victim = await publicPost(form({ name: "Korban 2", phone: VICTIM_PHONE }), "8.8.8.4");
    expect(await ownerOf(victim.json().id)).not.toBe(attackerId);
    void tok;
  });

  it("pasien sah yang login lalu mendaftar sendiri: kunjungan tertaut ke akunnya", async () => {
    const tok = await patientLogin("sah@contoh.test");
    const pid = await patientIdOf("sah@contoh.test");
    const r = await publicPost(form({ name: "Pasien Sah", phone: "0812 8000 0003", email: "sah@contoh.test" }), "8.8.8.5", { authorization: `Bearer ${tok}` });
    expect(r.statusCode).toBe(201);
    expect(await ownerOf(r.json().id)).toBe(pid);
  });

  it("token pasien klinik lain tidak dipakai untuk menautkan", async () => {
    await app.inject({ method: "POST", url: "/v1/clinics/demo-partner/auth/otp", payload: { email: "lain@contoh.test" } });
    const tok = (await app.inject({ method: "POST", url: "/v1/clinics/demo-partner/auth/verify", payload: { email: "lain@contoh.test", code: lastCode("lain@contoh.test") } })).json().token as string;
    const pid = (await db.rows<{ id: string }>(sql`SELECT id FROM patients WHERE email = 'lain@contoh.test'`))[0]!.id;
    const r = await publicPost(form({ name: "Lain", phone: "0812 8000 0004" }), "8.8.8.6", { authorization: `Bearer ${tok}` });
    expect(r.statusCode).toBe(201);
    expect(await ownerOf(r.json().id)).not.toBe(pid);
  });

  it("pendaftaran anonim biasa tetap membuat kontak CRM baru dan dipakai ulang lewat nomor sama (kontak belum tertaut akun)", async () => {
    const a = await publicPost(form({ name: "Anon", phone: "0812 8000 0005" }), "8.8.8.7");
    const b = await publicPost(form({ name: "Anon", phone: "0812 8000 0005" }), "8.8.8.7");
    const ids = await db.rows<{ contact_id: string }>(sql`SELECT contact_id FROM quick_registrations WHERE id IN (${a.json().id}, ${b.json().id})`);
    expect(new Set(ids.map((x) => x.contact_id)).size).toBe(1);
    expect(ids[0]!.contact_id).toBeTruthy();
  });

  it("tanpa CLIENT_IP_SECRET pembatas IP longgar (pengunjung sah tidak saling mengunci), header palsu tidak berpengaruh, pagar per nomor tetap berlaku", async () => {
    const was = process.env.CLIENT_IP_SECRET;
    delete process.env.CLIENT_IP_SECRET;
    try {
      // 12 pengunjung berbeda yang tiba dari alamat keluar yang sama: semua lolos
      for (let i = 0; i < 12; i++) {
        const r = await publicPost(form({ name: "Sah", phone: `0812 8100 ${String(i).padStart(4, "0")}` }), "7.7.7.7", { "x-aevia-client-ip": `10.0.0.${i}`, "x-aevia-client-ip-secret": "tebakan" });
        expect(r.statusCode).toBe(201);
      }
      // satu nomor dibanjiri dari "IP" yang berganti-ganti: tetap dibatasi
      let last = 201;
      for (let i = 0; i < 8; i++) last = (await publicPost(form({ name: "Spam", phone: "0812 8100 9999" }), `7.7.8.${i}`)).statusCode;
      expect(last).toBe(429);
    } finally {
      if (was !== undefined) process.env.CLIENT_IP_SECRET = was;
    }
  });

  it("dengan CLIENT_IP_SECRET yang cocok, IP yang diteruskan dipakai per pengunjung (ketat); secret salah diabaikan", async () => {
    const was = process.env.CLIENT_IP_SECRET;
    process.env.CLIENT_IP_SECRET = "rahasia-uji-rahasia-uji";
    try {
      const ok = { "x-aevia-client-ip": "198.51.100.5", "x-aevia-client-ip-secret": "rahasia-uji-rahasia-uji" };
      let last = 201;
      for (let i = 0; i < 12; i++) last = (await publicPost(form({ name: "Satu IP", phone: `0812 8400 ${String(i).padStart(4, "0")}` }), "7.7.9.9", ok)).statusCode;
      expect(last).toBe(429);
      // pengunjung lain lewat web yang sama: bucket sendiri
      expect((await publicPost(form({ name: "Lain", phone: "0812 8400 5000" }), "7.7.9.9", { ...ok, "x-aevia-client-ip": "198.51.100.6" })).statusCode).toBe(201);
    } finally {
      if (was === undefined) delete process.env.CLIENT_IP_SECRET;
      else process.env.CLIENT_IP_SECRET = was;
    }
  });

  it("konektor/CRM yang mencocokkan lewat NOMOR tidak menimpa email kontak, jadi email penyerang tidak bisa dipakai login untuk mengadopsi kontak korban", async () => {
    const PHONE = "0812 8300 0001";
    const reg = await publicPost(form({ name: "Korban Konektor", phone: PHONE }), "8.8.9.1");
    expect(reg.statusCode).toBe(201);
    const regId = reg.json().id as string;
    const contact_id = (await db.rows<{ contact_id: string }>(sql`SELECT contact_id FROM quick_registrations WHERE id = ${regId}`))[0]!.contact_id;
    // lead form iklan: nomor korban + email penyerang, dicocokkan lewat nomor
    const up = await integ({ name: "Lead", phone: PHONE, email: "adopsi@contoh.test", source: "ads" });
    expect(up.statusCode).toBe(200);
    expect(up.json().contact.id).toBe(contact_id);
    expect(up.json().contact.email).toBeNull();
    await patientLogin("adopsi@contoh.test");
    const pid = await patientIdOf("adopsi@contoh.test");
    expect(await ownerOf(regId)).not.toBe(pid);
  });

  it("kontak yang sudah punya kunjungan Form Cepat tidak diadopsi hanya karena emailnya sama dengan akun pasien baru", async () => {
    const reg = await publicPost(form({ name: "Punya Kunjungan", phone: "0812 8300 0002" }), "8.8.9.2");
    const regId = reg.json().id as string;
    const contact_id = (await db.rows<{ contact_id: string }>(sql`SELECT contact_id FROM quick_registrations WHERE id = ${regId}`))[0]!.contact_id;
    // email dipasang lewat jalur terpercaya (staf/CRM) pada kontak itu — tetap tak boleh mengadopsi kunjungan lama lewat email
    await db.rows(sql`UPDATE contacts SET email = 'lama@contoh.test' WHERE id = ${contact_id} RETURNING id`);
    await patientLogin("lama@contoh.test");
    const pid = await patientIdOf("lama@contoh.test");
    expect(await ownerOf(regId)).not.toBe(pid);
  });

  it("dua pendaftaran anonim bersamaan dengan nomor sama: keduanya sukses (idempoten), satu kontak", async () => {
    const [a, b, c] = await Promise.all([1, 2, 3].map((i) => publicPost(form({ name: "Kembar", phone: "0812 8300 0003" }), `8.8.9.1${i}`)));
    expect([a!.statusCode, b!.statusCode, c!.statusCode]).toEqual([201, 201, 201]);
    const n = await db.rows<{ n: number }>(sql`SELECT count(*) AS n FROM contacts WHERE phone = '6281283000003'`);
    expect(n[0]!.n).toBe(1);
  });

  it("pasien login mengirim beberapa form serentak (belum punya kontak): tidak ada 500, satu kontak untuk akunnya", async () => {
    const tok = await patientLogin("serentak@contoh.test");
    const pid = await patientIdOf("serentak@contoh.test");
    const rs = await Promise.all([1, 2, 3].map((i) => publicPost(form({ name: "Serentak", phone: `0812 8500 000${i}` }), `8.8.7.${i}`, { authorization: `Bearer ${tok}` })));
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201, 201]);
    const n = await db.rows<{ n: number }>(sql`SELECT count(*) AS n FROM contacts WHERE patient_id = ${pid}`);
    expect(n[0]!.n).toBe(1);
  });

  it("pesan batas per nomor tidak menyebut 'perangkat ini'", async () => {
    let msg = "";
    for (let i = 0; i < 7; i++) {
      const r = await publicPost(form({ name: "Banjir", phone: "0812 8600 0001" }), `8.8.6.${i}`);
      if (r.statusCode === 429) msg = r.json().message;
    }
    expect(msg).toContain("Nomor ini");
    expect(msg).not.toContain("perangkat ini");
  });
});
