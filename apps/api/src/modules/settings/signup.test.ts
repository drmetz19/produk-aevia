import type { MailMessage } from "../auth/otp-sender";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import { buildApp, envFlagOn } from "../../app";

/** Titik sisip uji: dijalankan sekali tepat sebelum cek email di joinWithCode (di antara cek awal dan klaim atomik). */
const hooks = vi.hoisted(() => ({ beforeEmailCheck: null as null | (() => Promise<void>), beforeAddStaff: null as null | (() => Promise<void>) }));
vi.mock("./team", async (importOriginal) => {
  const m = await importOriginal<typeof import("./team")>();
  return {
    ...m,
    assertStaffEmailFree: async (...a: Parameters<typeof m.assertStaffEmailFree>) => {
      const h = hooks.beforeEmailCheck;
      hooks.beforeEmailCheck = null;
      if (h) await h();
      return m.assertStaffEmailFree(...a);
    },
    addStaffMember: async (...a: Parameters<typeof m.addStaffMember>) => {
      const h = hooks.beforeAddStaff;
      hooks.beforeAddStaff = null;
      if (h) await h();
      return m.addStaffMember(...a);
    },
  };
});

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let appOff: Awaited<ReturnType<typeof buildApp>>;
let appDefault: Awaited<ReturnType<typeof buildApp>>;
let clock = new Date("2026-12-01T03:00:00Z");
const mail: MailMessage[] = [];
const SECRET = "test-secret-test-secret-test-secret-123";
const IP_SECRET = "rahasia-ip-uji-rahasia-ip-uji";

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  const base = { db, jwtSecret: SECRET, now: () => clock, consoleUrl: "http://console.test", otpSender: { send: async (m: MailMessage) => void mail.push(m) } };
  app = await buildApp({ ...base, selfSignup: true, staffJoinCode: true });
  appOff = await buildApp({ ...base, selfSignup: false, staffJoinCode: false });
  appDefault = await buildApp(base);
});
afterAll(async () => {
  await app.close();
  await appOff.close();
  await appDefault.close();
  await db.close();
});

let ipSeq = 0;
/** Tiap permintaan memakai IP tepercaya berbeda (kecuali diberikan) supaya pembatas laju tidak saling memengaruhi. */
async function withIpSecret<T>(fn: () => Promise<T>): Promise<T> {
  const was = process.env.CLIENT_IP_SECRET;
  process.env.CLIENT_IP_SECRET = IP_SECRET;
  try {
    return await fn();
  } finally {
    if (was === undefined) delete process.env.CLIENT_IP_SECRET;
    else process.env.CLIENT_IP_SECRET = was;
  }
}
const ipHeaders = (ip = `203.0.113.${++ipSeq}`) => ({ "x-aevia-client-ip": ip, "x-aevia-client-ip-secret": IP_SECRET });
const signupReq = (payload: object, ip?: string, a = app) => withIpSecret(() => a.inject({ method: "POST", url: "/v1/public/clinic-signup", payload, headers: ipHeaders(ip) }));
const joinReq = (payload: object, ip?: string) => withIpSecret(() => app.inject({ method: "POST", url: "/v1/public/staff-join", payload, headers: ipHeaders(ip) }));
const signupBody = (slug: string, email: string, extra: object = {}) => ({ clinic_name: `Klinik ${slug}`, slug, name: "Dr. Pendaftar", email, ...extra });

const linkFor = (email: string) => [...mail].reverse().find((m) => m.email === email && m.purpose === "password_set")?.link;
async function setPassword(email: string) {
  const link = linkFor(email);
  expect(link).toMatch(/^http:\/\/console\.test\/atur-password\?token=/);
  const token = new URL(link!).searchParams.get("token")!;
  const r = await app.inject({ method: "POST", url: "/v1/staff/auth/password/set", payload: { token, password: "Rahasia-Kuat-2026" } });
  expect(r.statusCode).toBe(200);
  return r.json().token as string;
}
const call = (method: "GET" | "POST" | "DELETE", url: string, token: string, payload?: object) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
/** Token staf di-cache (OTP dibatasi per email per jam); diminta ulang bila jam uji sudah maju > 11 jam. */
const tokens = new Map<string, { at: number; token: string }>();
async function staffToken(email: string) {
  const hit = tokens.get(email);
  if (hit && clock.getTime() - hit.at < 11 * 3600_000) return hit.token;
  const token = await freshStaffToken(email);
  tokens.set(email, { at: clock.getTime(), token });
  return token;
}
async function freshStaffToken(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  const code = [...mail].reverse().find((m) => m.email === email && m.code)!.code;
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code } })).json().token as string;
}

/** Semua jalur publik memperlakukan klinik sebagai tidak ada. */
async function expectHidden(slug: string) {
  expect((await app.inject(`/v1/clinics/${slug}/public`)).statusCode).toBe(404);
  expect((await app.inject(`/v1/clinics/${slug}/branches`)).statusCode).toBe(404);
  expect((await app.inject(`/v1/clinics/${slug}/programs`)).statusCode).toBe(404);
  expect((await app.inject(`/v1/clinics/${slug}/assets/logo`)).statusCode).toBe(404);
  const qr = await app.inject({ method: "POST", url: `/v1/clinics/${slug}/quick-registrations`, payload: { branch: "utama", name: "Pasien", phone: "081280009999", service: "konsultasi-kulit", consent_contact: true } });
  expect(qr.statusCode).toBe(404);
  expect((await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email: "pasien@contoh.test" } })).statusCode).toBe(404);
}

describe("pendaftaran klinik mandiri", () => {
  it("sukses: klinik co-brand, admin klinik, parameter kulit, audit system/self_signup, token password; password bisa dibuat", async () => {
    const r = await signupReq(signupBody("klinik-sinar", "Pemilik@Sinar.Test"));
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ slug: "klinik-sinar", name: "Klinik klinik-sinar", email_sent: true });
    expect(r.json().message).toMatch(/Cek email Anda/);

    const [c] = await db.rows<{ id: string; brand_mode: string }>(sql`SELECT id, brand_mode FROM clinics WHERE slug = 'klinik-sinar'`);
    expect(c!.brand_mode).toBe("cobrand");
    const st = await db.rows<{ email: string; role: string; name: string; active: number }>(sql`SELECT email, role, name, active FROM staff WHERE clinic_id = ${c!.id}`);
    expect(st).toEqual([{ email: "pemilik@sinar.test", role: "clinic_admin", name: "Dr. Pendaftar", active: 1 }]);
    const settings = await db.rows<{ key: string; value: string }>(sql`SELECT key, value FROM clinic_settings WHERE clinic_id = ${c!.id} ORDER BY key`);
    expect(settings.map((s) => s.key)).toEqual(["signup_pending", "skin_parameters"]);
    expect(JSON.parse(settings[0]!.value)).toEqual({ email: "pemilik@sinar.test", created_at: clock.toISOString() });
    const [audit] = await db.rows<{ action: string; actor_type: string; actor_id: string | null; after: string }>(sql`SELECT action, actor_type, actor_id, after FROM audit_logs WHERE clinic_id = ${c!.id}`);
    expect(audit).toMatchObject({ action: "clinic.create", actor_type: "system", actor_id: null });
    expect(JSON.parse(audit!.after)).toMatchObject({ via: "self_signup", slug: "klinik-sinar", first_admin: { email: "pemilik@sinar.test" } });
    const tokens = await db.rows<{ purpose: string }>(sql`SELECT purpose FROM password_tokens WHERE email = 'pemilik@sinar.test'`);
    expect(tokens).toEqual([{ purpose: "set" }]);
    // belum ada password sampai link dipakai
    expect((await db.rows(sql`SELECT email FROM staff_credentials WHERE email = 'pemilik@sinar.test'`)).length).toBe(0);

    // email belum dibuktikan: klinik tersembunyi di semua jalur publik
    await expectHidden("klinik-sinar");

    const session = await setPassword("pemilik@sinar.test");
    const me = (await call("GET", "/v1/staff/me", session)).json();
    expect(me).toMatchObject({ role: "clinic_admin", clinic_slug: "klinik-sinar" });
    expect((await app.inject("/v1/clinics/klinik-sinar/public")).statusCode).toBe(200);
    expect((await app.inject("/v1/clinics/klinik-sinar/branches")).statusCode).toBe(200);
    expect((await app.inject("/v1/clinics/klinik-sinar/programs")).statusCode).toBe(200);
    expect((await db.rows(sql`SELECT key FROM clinic_settings WHERE clinic_id = ${c!.id} AND key = 'signup_pending'`)).length).toBe(0);
  });

  it("slug terpakai → 409 slug_taken; email terpakai (staf atau admin platform) → 409 email_taken dengan pesan admin.createClinic", async () => {
    const slug = await signupReq(signupBody("drmetz", "baru1@contoh.test"));
    expect(slug.statusCode).toBe(409);
    expect(slug.json()).toMatchObject({ error: "slug_taken", message: "Alamat klinik ini sudah dipakai. Pilih yang lain." });
    for (const email of ["admin@drmetz.test", "admin@aevia.test"]) {
      const r = await signupReq(signupBody(`klinik-${email.length}x`, email));
      expect(r.statusCode).toBe(409);
      expect(r.json()).toMatchObject({ error: "email_taken", message: "Email admin ini sudah terdaftar sebagai staf. Gunakan email lain." });
    }
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug LIKE 'klinik-%x'`)).length).toBe(0);
  });

  it("slug cadangan dan format salah → 400 dengan pesan Indonesia", async () => {
    for (const s of ["admin", "api", "console", "www", "aevia", "masuk", "daftar", "gabung", "berkas", "demo", "aevia-resmi", "u", "c", "Ab", "-ab-"]) {
      const r = await signupReq(signupBody(s, `cadangan-${s}@contoh.test`));
      expect(r.statusCode, s).toBe(400);
    }
    const r = await signupReq(signupBody("gabung", "x@contoh.test"));
    expect(r.json().details.problems).toContain("Alamat klinik ini dicadangkan. Pilih yang lain.");
  });

  it("honeypot terisi → 400 generik, tidak ada klinik dibuat", async () => {
    const r = await signupReq(signupBody("klinik-bot", "bot@contoh.test", { website: "http://spam.test" }));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe("bad_request");
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug = 'klinik-bot'`)).length).toBe(0);
  });

  it("penanda mati (atau var tidak ada) → POST 404, status open:false", async () => {
    for (const a of [appOff, appDefault]) {
      const r = await signupReq(signupBody("klinik-mati", "mati@contoh.test"), undefined, a);
      expect(r.statusCode).toBe(404);
      expect((await a.inject("/v1/public/clinic-signup")).json()).toEqual({ open: false });
    }
    expect((await app.inject("/v1/public/clinic-signup")).json()).toEqual({ open: true });
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug = 'klinik-mati'`)).length).toBe(0);
  });

  it("pembatas laju: 3 klinik per IP; percobaan gagal tidak menghabiskan jatah klinik, tetapi dibatasi 10 per jam", async () => {
    const ip = "198.51.100.10";
    expect((await signupReq(signupBody("klinik-gagal", "admin@drmetz.test"), ip)).statusCode).toBe(409); // gagal: jatah klinik dikembalikan
    for (let i = 1; i <= 3; i++) expect((await signupReq(signupBody(`klinik-laju-${i}`, `laju${i}@contoh.test`), ip)).statusCode).toBe(201);
    const fourth = await signupReq(signupBody("klinik-laju-4", "laju4@contoh.test"), ip);
    expect(fourth.statusCode).toBe(429);
    expect(fourth.headers["retry-after"]).toBeDefined();
    expect((await signupReq(signupBody("klinik-laju-5", "laju5@contoh.test"))).statusCode).toBe(201); // IP lain tidak terpengaruh

    const ip2 = "198.51.100.11";
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await signupReq(signupBody("drmetz", `enum${i}@contoh.test`), ip2)).statusCode;
    expect(last).toBe(429);
    // jam berikutnya jatah pulih
    clock = new Date(clock.getTime() + 3600_000);
    expect((await signupReq(signupBody("klinik-laju-6", "laju6@contoh.test"), ip)).statusCode).toBe(201);
  });
});

describe("kode undangan staf", () => {
  let adminA: string; // drmetz
  let adminB: string; // demo-partner
  beforeAll(async () => {
    adminA = await staffToken("admin@drmetz.test");
    adminB = await staffToken("admin@demo-partner.test");
  });

  it("hanya clinic_admin yang bisa membuat/melihat/mencabut kode", async () => {
    const pro = await staffToken("dr.metz@drmetz.test");
    const plat = await staffToken("admin@aevia.test");
    for (const t of [pro, plat]) {
      expect((await call("POST", "/v1/staff/team/join-code", t, { role: "professional" })).statusCode).toBe(403);
      expect((await call("GET", "/v1/staff/team/join-code", t)).statusCode).toBe(403);
      expect((await call("DELETE", "/v1/staff/team/join-code", t)).statusCode).toBe(403);
    }
    expect((await app.inject({ method: "POST", url: "/v1/staff/team/join-code", payload: { role: "professional" } })).statusCode).toBe(401);
  });

  it("buat → kode tampil sekali, hanya hash tersimpan; gabung sukses → staf aktif dengan peran kode, audit join_code, uses naik", async () => {
    const r = await call("POST", "/v1/staff/team/join-code", adminA, { role: "professional", days: 7, max_uses: 2 });
    expect(r.statusCode).toBe(201);
    const { code, join_code } = r.json();
    expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(join_code).toMatchObject({ role: "professional", max_uses: 2, uses: 0, status: "active" });
    const [stored] = await db.rows<{ value: string }>(sql`SELECT value FROM clinic_settings WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`);
    expect(stored!.value).not.toContain(code.replace("-", ""));
    expect(JSON.parse(stored!.value)).toMatchObject({ role: "professional", max_uses: 2, uses: 0 });
    expect(JSON.parse(stored!.value).hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json()).toEqual({ join_code });

    // ketik santai: huruf kecil, spasi
    const j = await joinReq({ code: ` ${code.toLowerCase().replace("-", " ")} `, name: "Bidan Sari", email: "Sari@Contoh.Test" });
    expect(j.statusCode).toBe(201);
    expect(j.json()).toMatchObject({ clinic_slug: "drmetz", role: "professional", email_sent: true });
    const [s] = await db.rows<{ id: string; role: string; active: number; clinic: string }>(sql`SELECT s.id, s.role, s.active, c.slug AS clinic FROM staff s JOIN clinics c ON c.id = s.clinic_id WHERE s.email = 'sari@contoh.test'`);
    expect(s).toMatchObject({ role: "professional", active: 1, clinic: "drmetz" });
    const [a] = await db.rows<{ actor_type: string; after: string }>(sql`SELECT actor_type, after FROM audit_logs WHERE entity_id = ${s!.id} AND action = 'staff.invite'`);
    expect(a!.actor_type).toBe("system");
    expect(JSON.parse(a!.after)).toMatchObject({ via: "join_code", role: "professional", email: "sari@contoh.test" });
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json().join_code.uses).toBe(1);
    const session = await setPassword("sari@contoh.test");
    expect((await call("GET", "/v1/staff/me", session)).json()).toMatchObject({ role: "professional", clinic_slug: "drmetz" });

    // email terpakai → 409, kuota tidak berkurang
    const dup = await joinReq({ code, name: "Sari Lagi", email: "sari@contoh.test" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error).toBe("email_taken");
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json().join_code.uses).toBe(1);

    // kuota habis setelah pemakaian ke-2
    expect((await joinReq({ code, name: "Perawat Dua", email: "dua@contoh.test" })).statusCode).toBe(201);
    const full = await joinReq({ code, name: "Perawat Tiga", email: "tiga@contoh.test" });
    expect(full.statusCode).toBe(400);
    expect(full.json().error).toBe("join_code_invalid");
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json().join_code).toMatchObject({ uses: 2, status: "exhausted" });
  });

  it("kode salah → jawaban generik sama, tidak membocorkan email terdaftar", async () => {
    const wrong = await joinReq({ code: "AAAAA-BBBBB", name: "Tamu", email: "admin@drmetz.test" });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ error: "join_code_invalid" });
    expect((await joinReq({ code: "12", name: "Tamu", email: "x@contoh.test" })).statusCode).toBe(400);
  });

  it("kedaluwarsa → generik; buat baru menggantikan kode lama; dicabut → generik", async () => {
    const old = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "clinic_admin", days: 1, max_uses: 1 })).json().code;
    const fresh = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "clinic_admin", days: 1, max_uses: 1 })).json().code;
    expect((await joinReq({ code: old, name: "Lama", email: "lama@contoh.test" })).json().error).toBe("join_code_invalid");

    clock = new Date(clock.getTime() + 2 * 86_400_000);
    // sesi staf berlaku 12 jam: masuk ulang setelah jam dimajukan
    adminA = await staffToken("admin@drmetz.test");
    adminB = await staffToken("admin@demo-partner.test");
    const exp = await joinReq({ code: fresh, name: "Telat", email: "telat@contoh.test" });
    expect(exp.statusCode).toBe(400);
    expect(exp.json().error).toBe("join_code_invalid");
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json().join_code.status).toBe("expired");

    const live = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "professional" })).json();
    expect(live.join_code).toMatchObject({ max_uses: 20, status: "active" });
    expect(Date.parse(live.join_code.expires_at) - clock.getTime()).toBe(7 * 86_400_000);
    const del = await call("DELETE", "/v1/staff/team/join-code", adminA);
    expect(del.json()).toEqual({ join_code: null });
    expect((await joinReq({ code: live.code, name: "Dicabut", email: "cabut@contoh.test" })).json().error).toBe("join_code_invalid");
    const actions = (await db.rows<{ action: string }>(sql`SELECT action FROM audit_logs WHERE action LIKE 'staff.join_code.%' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`)).map((r) => r.action);
    expect(actions).toContain("staff.join_code.revoke");
    expect(JSON.stringify(await db.rows(sql`SELECT after FROM audit_logs WHERE action LIKE 'staff.join_code.%'`))).not.toContain(live.code.replace("-", ""));
  });

  it("isolasi klinik: kode klinik B memasukkan ke B saja; kode B tidak mengganti kode A", async () => {
    const a = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "professional" })).json().code;
    const b = (await call("POST", "/v1/staff/team/join-code", adminB, { role: "clinic_admin" })).json().code;
    expect(a).not.toBe(b);
    const jb = await joinReq({ code: b, name: "Staf B", email: "stafb@contoh.test" });
    expect(jb.json()).toMatchObject({ clinic_slug: "demo-partner", role: "clinic_admin" });
    const ja = await joinReq({ code: a, name: "Staf A", email: "stafa@contoh.test" });
    expect(ja.json()).toMatchObject({ clinic_slug: "drmetz", role: "professional" });
    const teamA = (await call("GET", "/v1/staff/team", adminA)).json().members.map((m: { email: string }) => m.email);
    const teamB = (await call("GET", "/v1/staff/team", adminB)).json().members.map((m: { email: string }) => m.email);
    expect(teamA).toContain("stafa@contoh.test");
    expect(teamA).not.toContain("stafb@contoh.test");
    expect(teamB).toContain("stafb@contoh.test");
    expect(teamB).not.toContain("stafa@contoh.test");
    // B mencabut kodenya: kode A tetap berlaku
    await call("DELETE", "/v1/staff/team/join-code", adminB);
    expect((await call("GET", "/v1/staff/team/join-code", adminA)).json().join_code.status).toBe("active");
  });

  it("honeypot dan pembatas laju per IP", async () => {
    const code = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "professional" })).json().code;
    const bot = await joinReq({ code, name: "Bot", email: "bot2@contoh.test", website: "x" });
    expect(bot.statusCode).toBe(400);
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'bot2@contoh.test'`)).length).toBe(0);
    const ip = "198.51.100.20";
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await joinReq({ code: "ZZZZZ-ZZZZZ", name: "Tebak", email: `tebak${i}@contoh.test` }, ip)).statusCode;
    expect(last).toBe(429);
  });

  it("pembatas laju per kode (lintas IP)", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await joinReq({ code: "YYYYY-YYYYY", name: "Tebak", email: `kode${i}@contoh.test` })).statusCode;
    expect(last).toBe(429);
  });
});

describe("pembatas laju menurut asal IP (tanpa CLIENT_IP_SECRET yang cocok)", () => {
  const raw = (url: string, payload: object, headers: Record<string, string>) => app.inject({ method: "POST", url, payload, headers });
  const fakeFwd = (ip: string) => ({ "x-aevia-client-ip": ip, "x-aevia-client-ip-secret": "tebakan-salah" });

  it("panggilan langsung dari internet (cf-connecting-ip asli) → batas ketat 3 klinik/jam; header IP palsu tanpa secret diabaikan", async () => {
    await withIpSecret(async () => {
      const cf = "192.0.2.77";
      for (let i = 1; i <= 3; i++) {
        const r = await raw("/v1/public/clinic-signup", signupBody(`klinik-langsung-${i}`, `langsung${i}@contoh.test`), { "cf-connecting-ip": cf, ...fakeFwd(`10.9.0.${i}`) });
        expect(r.statusCode).toBe(201);
      }
      const fourth = await raw("/v1/public/clinic-signup", signupBody("klinik-langsung-4", "langsung4@contoh.test"), { "cf-connecting-ip": cf, ...fakeFwd("10.9.0.99") });
      expect(fourth.statusCode).toBe(429);
    });
  });

  it("panggilan langsung: percobaan daftar dibatasi 10/jam per IP", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await raw("/v1/public/clinic-signup", signupBody("drmetz", `langsung-enum${i}@contoh.test`), { "cf-connecting-ip": "192.0.2.78", ...fakeFwd(`10.9.1.${i}`) })).statusCode;
    expect(last).toBe(429);
  });

  it("Worker-ke-Worker tanpa secret (alamat keluar Workers atau tanpa cf-connecting-ip) → batas longgar bersama", async () => {
    for (let i = 1; i <= 5; i++) {
      const r = await raw("/v1/public/clinic-signup", signupBody(`klinik-worker-${i}`, `worker${i}@contoh.test`), i % 2 ? { "cf-connecting-ip": "2a06:98c0:3600::103" } : {});
      expect(r.statusCode).toBe(201);
    }
  });

  it("CLIENT_IP_SECRET terisi: Worker akun lain (alamat keluar Workers) tanpa secret → batas ketat 3 klinik/jam", async () => {
    await withIpSecret(async () => {
      const codes: number[] = [];
      for (let i = 1; i <= 4; i++) codes.push((await raw("/v1/public/clinic-signup", signupBody(`klinik-wasing-${i}`, `wasing${i}@contoh.test`), { "cf-connecting-ip": "2a06:98c0:3600::77", ...fakeFwd(`10.9.3.${i}`) })).statusCode);
      expect(codes).toEqual([201, 201, 201, 429]);
    });
  });

  it("CLIENT_IP_SECRET terisi: gabung dari Worker akun lain tanpa secret → 10/jam", async () => {
    await withIpSecret(async () => {
      let last = 0;
      for (let i = 0; i < 11; i++) last = (await raw("/v1/public/staff-join", { code: `SSSSS-SSS${"23456789AB"[i % 10]}${"CD"[i % 2]}`, name: "Tebak", email: `wasj${i}@contoh.test` }, { "cf-connecting-ip": "2a06:98c0:3600::78" })).statusCode;
      expect(last).toBe(429);
    });
  });

  it("gabung: langsung dari internet → 10/jam per IP (header palsu diabaikan); Worker-ke-Worker → longgar", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await raw("/v1/public/staff-join", { code: `QQQQQ-QQQ${"23456789AB"[i % 10]}${"CD"[i % 2]}`, name: "Tebak", email: `lgs${i}@contoh.test` }, { "cf-connecting-ip": "192.0.2.79", ...fakeFwd(`10.9.2.${i}`) })).statusCode;
    expect(last).toBe(429);
    for (let i = 0; i < 11; i++) {
      const r = await raw("/v1/public/staff-join", { code: `RRRRR-RRR${"23456789AB"[i % 10]}${"CD"[i % 2]}`, name: "Tebak", email: `wrk${i}@contoh.test` }, { "cf-connecting-ip": "2a06:98c0:3600::103" });
      expect(r.statusCode).toBe(400);
    }
  });
});

describe("penanda SELF_SIGNUP dan STAFF_JOIN_CODE", () => {
  it("normalisasi: on/true/1 (huruf besar/kecil, spasi) nyala; selain itu atau kosong mati", () => {
    for (const v of ["on", "ON", " true ", "True", "1"]) expect(envFlagOn(v), v).toBe(true);
    for (const v of [undefined, "", "off", "false", "0", "yes", "aktif"]) expect(envFlagOn(v), String(v)).toBe(false);
  });

  it("dibaca dari env tiap permintaan: SELF_SIGNUP=true dan STAFF_JOIN_CODE=1 membuka; tanpa var tertutup", async () => {
    const was = { s: process.env.SELF_SIGNUP, j: process.env.STAFF_JOIN_CODE };
    try {
      process.env.SELF_SIGNUP = "true";
      process.env.STAFF_JOIN_CODE = "1";
      expect((await appDefault.inject("/v1/public/clinic-signup")).json()).toEqual({ open: true });
      expect((await appDefault.inject("/v1/public/staff-join")).json()).toEqual({ open: true });
      delete process.env.SELF_SIGNUP;
      delete process.env.STAFF_JOIN_CODE;
      expect((await appDefault.inject("/v1/public/clinic-signup")).json()).toEqual({ open: false });
      expect((await appDefault.inject("/v1/public/staff-join")).json()).toEqual({ open: false });
    } finally {
      if (was.s !== undefined) process.env.SELF_SIGNUP = was.s;
      if (was.j !== undefined) process.env.STAFF_JOIN_CODE = was.j;
    }
  });

  it("STAFF_JOIN_CODE mati: POST publik 404, GET open:false, endpoint join-code admin 404 (kode yang ada tidak bisa dipakai)", async () => {
    const admin = await staffToken("admin@drmetz.test");
    const code = (await call("POST", "/v1/staff/team/join-code", admin, { role: "professional" })).json().code as string;
    const h = { authorization: `Bearer ${admin}` };
    expect((await appOff.inject("/v1/public/staff-join")).json()).toEqual({ open: false });
    const j = await withIpSecret(() => appOff.inject({ method: "POST", url: "/v1/public/staff-join", payload: { code, name: "Mati", email: "gabung-mati@contoh.test" }, headers: ipHeaders() }));
    expect(j.statusCode).toBe(404);
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'gabung-mati@contoh.test'`)).length).toBe(0);
    expect((await appOff.inject({ method: "GET", url: "/v1/staff/team/join-code", headers: h })).statusCode).toBe(404);
    expect((await appOff.inject({ method: "POST", url: "/v1/staff/team/join-code", headers: h, payload: { role: "professional" } })).statusCode).toBe(404);
    expect((await appOff.inject({ method: "DELETE", url: "/v1/staff/team/join-code", headers: h })).statusCode).toBe(404);
    // non-admin tetap 403 lebih dulu (guard), tanpa login 401
    expect((await appOff.inject({ method: "GET", url: "/v1/staff/team/join-code" })).statusCode).toBe(401);
    // penanda nyala: kode yang sama berlaku
    expect((await app.inject("/v1/public/staff-join")).json()).toEqual({ open: true });
    expect((await joinReq({ code, name: "Nyala", email: "gabung-nyala@contoh.test" })).statusCode).toBe(201);
  });
});

describe("kode undangan Admin klinik dan pembuat kode", () => {
  it("kode Admin klinik: bawaan 1 pemakaian / 3 hari; max_uses > 1 atau > 3 hari ditolak 400; pemakaian kedua gagal", async () => {
    const admin = await staffToken("admin@drmetz.test");
    for (const body of [{ role: "clinic_admin", max_uses: 2 }, { role: "clinic_admin", days: 4 }, { role: "clinic_admin", days: 7, max_uses: 20 }]) {
      const r = await call("POST", "/v1/staff/team/join-code", admin, body);
      expect(r.statusCode, JSON.stringify(body)).toBe(400);
      expect(r.json().details.problems).toContain("Kode untuk Admin klinik hanya boleh dipakai 1 kali dan berlaku maksimal 3 hari.");
    }
    const r = await call("POST", "/v1/staff/team/join-code", admin, { role: "clinic_admin" });
    expect(r.statusCode).toBe(201);
    expect(r.json().join_code).toMatchObject({ role: "clinic_admin", max_uses: 1 });
    expect(Date.parse(r.json().join_code.expires_at) - clock.getTime()).toBe(3 * 86_400_000);
    const [stored] = await db.rows<{ value: string }>(sql`SELECT value FROM clinic_settings WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`);
    const me = (await call("GET", "/v1/staff/me", admin)).json();
    expect(JSON.parse(stored!.value).created_by).toBe(me.id);
    expect((await joinReq({ code: r.json().code, name: "Admin Baru", email: "adminbaru@contoh.test" })).statusCode).toBe(201);
    expect((await joinReq({ code: r.json().code, name: "Admin Lagi", email: "adminlagi@contoh.test" })).json().error).toBe("join_code_invalid");
  });

  it("kode Admin klinik lama yang tersimpan dengan banyak pemakaian/masa panjang tidak berlaku", async () => {
    const admin = await staffToken("admin@drmetz.test");
    const r = (await call("POST", "/v1/staff/team/join-code", admin, { role: "professional", days: 7, max_uses: 20 })).json();
    // simulasikan kode lama: peran diubah ke clinic_admin dengan kuota 20 / 7 hari
    await db.rows(sql`UPDATE clinic_settings SET value = json_set(value, '$.role', 'clinic_admin') WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`);
    expect((await joinReq({ code: r.code, name: "Lama", email: "kodelama@contoh.test" })).json().error).toBe("join_code_invalid");
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'kodelama@contoh.test'`)).length).toBe(0);
  });

  it("admin pembuat dinonaktifkan → kodenya tidak berlaku; diaktifkan lagi → berlaku", async () => {
    const adminA = await staffToken("admin@drmetz.test");
    expect((await call("POST", "/v1/staff/team", adminA, { email: "admin2@drmetz.test", name: "Admin Dua", role: "clinic_admin" })).statusCode).toBe(201);
    const admin2 = await staffToken("admin2@drmetz.test");
    const code = (await call("POST", "/v1/staff/team/join-code", admin2, { role: "professional" })).json().code as string;
    const id2 = (await call("GET", "/v1/staff/me", admin2)).json().id as string;
    expect((await app.inject({ method: "PUT", url: `/v1/staff/team/${id2}/active`, payload: { active: false }, headers: { authorization: `Bearer ${adminA}` } })).statusCode).toBe(200);
    const j = await joinReq({ code, name: "Tamu", email: "pembuatmati@contoh.test" });
    expect(j.statusCode).toBe(400);
    expect(j.json().error).toBe("join_code_invalid");
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'pembuatmati@contoh.test'`)).length).toBe(0);
    const [v] = await db.rows<{ uses: number }>(sql`SELECT json_extract(value, '$.uses') AS uses FROM clinic_settings WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`);
    expect(v!.uses).toBe(0);
    expect((await app.inject({ method: "PUT", url: `/v1/staff/team/${id2}/active`, payload: { active: true }, headers: { authorization: `Bearer ${adminA}` } })).statusCode).toBe(200);
    expect((await joinReq({ code, name: "Tamu", email: "pembuathidup@contoh.test" })).statusCode).toBe(201);
  });

  it("klaim atomik mensyaratkan pembuat aktif: pembuat dinonaktifkan tepat sebelum klaim → gagal, kuota utuh", async () => {
    const adminA = await staffToken("admin@drmetz.test");
    const code = (await call("POST", "/v1/staff/team/join-code", adminA, { role: "professional" })).json().code as string;
    const meId = (await call("GET", "/v1/staff/me", adminA)).json().id as string;
    // nonaktifkan pembuat di antara cek awal dan UPDATE klaim (assertStaffEmailFree berjalan di antaranya)
    hooks.beforeEmailCheck = async () => void (await db.rows(sql`UPDATE staff SET active = 0 WHERE id = ${meId}`));
    try {
      const j = await joinReq({ code, name: "Balapan", email: "balapan@contoh.test" });
      expect(j.json().error).toBe("join_code_invalid");
    } finally {
      hooks.beforeEmailCheck = null;
      await db.rows(sql`UPDATE staff SET active = 1 WHERE id = ${meId}`);
    }
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'balapan@contoh.test'`)).length).toBe(0);
    const [v] = await db.rows<{ uses: number }>(sql`SELECT json_extract(value, '$.uses') AS uses FROM clinic_settings WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`);
    expect(v!.uses).toBe(0);
  });
});

describe("klinik pendaftaran mandiri yang belum dibuktikan (signup_pending)", () => {
  const pendingOf = (slug: string) => db.rows(sql`SELECT cs.key FROM clinic_settings cs JOIN clinics c ON c.id = cs.clinic_id WHERE c.slug = ${slug} AND cs.key = 'signup_pending'`);

  it("login OTP pertama yang berhasil menghapus signup_pending; klinik lalu tampil publik", async () => {
    expect((await signupReq(signupBody("klinik-otp", "otp-pemilik@contoh.test"))).statusCode).toBe(201);
    await expectHidden("klinik-otp");
    await freshStaffToken("otp-pemilik@contoh.test");
    expect(await pendingOf("klinik-otp")).toEqual([]);
    expect((await app.inject("/v1/clinics/klinik-otp/public")).statusCode).toBe(200);
  });

  it("klinik tertunda yang masih baru tetap mengunci slug dan email (409)", async () => {
    expect((await signupReq(signupBody("klinik-duduk", "korban@contoh.test"))).statusCode).toBe(201);
    expect((await signupReq(signupBody("klinik-duduk", "lain@contoh.test"))).json().error).toBe("slug_taken");
    expect((await signupReq(signupBody("klinik-duduk-2", "korban@contoh.test"))).json().error).toBe("email_taken");
    clock = new Date(clock.getTime() + 71 * 3600_000);
    expect((await signupReq(signupBody("klinik-duduk", "lain@contoh.test"))).json().error).toBe("slug_taken");
  });

  it("> 72 jam tanpa password: email asli bisa mendaftar lagi (klinik tertunda dibebaskan: slug/email diganti, staf nonaktif, link lama dihapus, audit di kedua klinik)", async () => {
    clock = new Date(clock.getTime() + 2 * 3600_000); // total 73 jam sejak klinik-duduk dibuat
    const [old] = await db.rows<{ id: string }>(sql`SELECT id FROM clinics WHERE slug = 'klinik-duduk'`);
    const r = await signupReq(signupBody("klinik-asli", "korban@contoh.test"));
    expect(r.statusCode).toBe(201);
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug = 'klinik-duduk'`)).length).toBe(0);
    const [gone] = await db.rows<{ slug: string }>(sql`SELECT slug FROM clinics WHERE id = ${old!.id}`);
    expect(gone!.slug).toBe(`~r-${old!.id}`);
    expect((await app.inject(`/v1/clinics/${encodeURIComponent(gone!.slug)}/public`)).statusCode).toBe(404);
    const oldStaff = await db.rows<{ email: string; active: number }>(sql`SELECT email, active FROM staff WHERE clinic_id = ${old!.id}`);
    expect(oldStaff).toHaveLength(1);
    expect(oldStaff[0]!.email).toMatch(/^released\+.+@released\.invalid$/);
    expect(oldStaff[0]!.active).toBe(0);
    const [rel] = await db.rows<{ actor_type: string; before: string; after: string }>(sql`SELECT actor_type, before, after FROM audit_logs WHERE clinic_id = ${old!.id} AND action = 'clinic.signup_released'`);
    expect(rel!.actor_type).toBe("system");
    expect(JSON.parse(rel!.before)).toMatchObject({ slug: "klinik-duduk", staff_emails: ["korban@contoh.test"] });
    expect(JSON.parse(rel!.after)).toMatchObject({ slug: `~r-${old!.id}` });
    const [st] = await db.rows<{ slug: string }>(sql`SELECT c.slug FROM staff s JOIN clinics c ON c.id = s.clinic_id WHERE s.email = 'korban@contoh.test'`);
    expect(st!.slug).toBe("klinik-asli");
    // hanya link baru yang tersisa
    expect((await db.rows(sql`SELECT id FROM password_tokens WHERE email = 'korban@contoh.test'`)).length).toBe(1);
    const [a] = await db.rows<{ after: string }>(sql`SELECT a.after FROM audit_logs a JOIN clinics c ON c.id = a.clinic_id WHERE c.slug = 'klinik-asli' AND a.action = 'clinic.create'`);
    expect(JSON.parse(a!.after)).toMatchObject({ via: "self_signup", signup_pending: true, released_pending: [{ slug: "klinik-duduk" }] });
    // pemilik asli membuktikan email: klinik barunya tampil
    await setPassword("korban@contoh.test");
    expect((await app.inject("/v1/clinics/klinik-asli/public")).statusCode).toBe(200);
  });

  it("> 72 jam tanpa password: slug tertunda bisa diambil pendaftar lain", async () => {
    expect((await signupReq(signupBody("klinik-slug-lama", "slug-lama@contoh.test"))).statusCode).toBe(201);
    clock = new Date(clock.getTime() + 73 * 3600_000);
    expect((await signupReq(signupBody("klinik-slug-lama", "slug-baru@contoh.test"))).statusCode).toBe(201);
    expect((await db.rows(sql`SELECT id FROM staff WHERE email = 'slug-lama@contoh.test'`)).length).toBe(0);
    // email lama juga bebas
    expect((await signupReq(signupBody("klinik-slug-lain", "slug-lama@contoh.test"))).statusCode).toBe(201);
  });

  it("sudah membuat password → tidak tertunda lagi, tidak dibebaskan walau > 72 jam (409)", async () => {
    expect((await signupReq(signupBody("klinik-terbukti", "terbukti@contoh.test"))).statusCode).toBe(201);
    await setPassword("terbukti@contoh.test");
    clock = new Date(clock.getTime() + 73 * 3600_000);
    expect((await signupReq(signupBody("klinik-terbukti", "perebut@contoh.test"))).json().error).toBe("slug_taken");
    expect((await signupReq(signupBody("klinik-perebut", "terbukti@contoh.test"))).json().error).toBe("email_taken");
  });

  it("penanda tersisa tetapi staf sudah punya password → DELETE bersyarat menolak, klinik utuh", async () => {
    expect((await signupReq(signupBody("klinik-ganjil", "ganjil@contoh.test"))).statusCode).toBe(201);
    await db.rows(sql`INSERT INTO staff_credentials (email, password_hash, failed_attempts, updated_at) VALUES ('ganjil@contoh.test', 'x', 0, ${clock.getTime()})`);
    clock = new Date(clock.getTime() + 73 * 3600_000);
    expect((await signupReq(signupBody("klinik-ganjil", "lain2@contoh.test"))).json().error).toBe("slug_taken");
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug = 'klinik-ganjil'`)).length).toBe(1);
  });

  it("undangan staf dan kode undangan ke email yang diduduki klinik tertunda > 72 jam membebaskannya; < 72 jam tetap 409", async () => {
    expect((await signupReq(signupBody("klinik-undang-1", "diundang@contoh.test"))).statusCode).toBe(201);
    expect((await signupReq(signupBody("klinik-undang-2", "digabung@contoh.test"))).statusCode).toBe(201);
    const admin = await staffToken("admin@drmetz.test");
    expect((await call("POST", "/v1/staff/team", admin, { email: "diundang@contoh.test", name: "Diundang", role: "professional" })).statusCode).toBe(409);
    clock = new Date(clock.getTime() + 73 * 3600_000);
    const admin2 = await staffToken("admin@drmetz.test");
    expect((await call("POST", "/v1/staff/team", admin2, { email: "diundang@contoh.test", name: "Diundang", role: "professional" })).statusCode).toBe(201);
    const code = (await call("POST", "/v1/staff/team/join-code", admin2, { role: "professional" })).json().code as string;
    expect((await joinReq({ code, name: "Digabung", email: "digabung@contoh.test" })).statusCode).toBe(201);
    expect((await db.rows(sql`SELECT id FROM clinics WHERE slug IN ('klinik-undang-1', 'klinik-undang-2')`)).length).toBe(0);
    const emails = (await db.rows<{ email: string; slug: string }>(sql`SELECT s.email, c.slug FROM staff s JOIN clinics c ON c.id = s.clinic_id WHERE s.email IN ('diundang@contoh.test', 'digabung@contoh.test')`)).map((r) => r.slug);
    expect(emails).toEqual(["drmetz", "drmetz"]);
  });
});

describe("klaim kode bersamaan dan pengembalian kuota", () => {
  const usesNow = async () =>
    (await db.rows<{ uses: number }>(sql`SELECT json_extract(value, '$.uses') AS uses FROM clinic_settings WHERE key = 'staff_join_code' AND clinic_id = (SELECT id FROM clinics WHERE slug = 'drmetz')`))[0]!.uses;

  it("dua gabung bersamaan dengan kuota 1: keduanya lolos cek awal, hanya satu yang berhasil klaim", async () => {
    const admin = await staffToken("admin@drmetz.test");
    const code = (await call("POST", "/v1/staff/team/join-code", admin, { role: "professional", days: 1, max_uses: 1 })).json().code as string;
    // gerbang: tahan permintaan pertama sampai permintaan kedua juga sudah melewati cek awal, lalu lepaskan keduanya
    let arrived = 0;
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const barrier = async () => {
      arrived++;
      if (arrived < 2) hooks.beforeEmailCheck = barrier;
      else open();
      await gate;
    };
    hooks.beforeEmailCheck = barrier;
    const [a, b] = await Promise.all([
      joinReq({ code, name: "Balap Satu", email: "balap1@contoh.test" }),
      joinReq({ code, name: "Balap Dua", email: "balap2@contoh.test" }),
    ]);
    hooks.beforeEmailCheck = null;
    expect(arrived).toBe(2);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400]);
    expect([a, b].find((r) => r.statusCode === 400)!.json().error).toBe("join_code_invalid");
    expect((await db.rows(sql`SELECT id FROM staff WHERE email IN ('balap1@contoh.test', 'balap2@contoh.test')`)).length).toBe(1);
    expect(await usesNow()).toBe(1);
  });

  it("email bentrok setelah klaim (didaftarkan bersamaan) → 409 email_taken dan kuota dikembalikan", async () => {
    const admin = await staffToken("admin@drmetz.test");
    const code = (await call("POST", "/v1/staff/team/join-code", admin, { role: "professional", days: 1, max_uses: 2 })).json().code as string;
    // email yang sama muncul (mis. diundang di klinik lain) tepat setelah klaim, sebelum staf ditambahkan
    hooks.beforeAddStaff = async () => {
      await db.rows(sql`INSERT INTO staff (id, clinic_id, email, name, role, active, created_at) VALUES (${crypto.randomUUID()}, (SELECT id FROM clinics WHERE slug = 'demo-partner'), 'bentrok@contoh.test', 'Bentrok', 'professional', 1, ${clock.getTime()})`);
    };
    const r = await joinReq({ code, name: "Bentrok", email: "bentrok@contoh.test" });
    hooks.beforeAddStaff = null;
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe("email_taken");
    expect(await usesNow()).toBe(0);
    // kuota utuh: dua pemakaian masih bisa
    expect((await joinReq({ code, name: "Pakai Satu", email: "pakai1@contoh.test" })).statusCode).toBe(201);
    expect((await joinReq({ code, name: "Pakai Dua", email: "pakai2@contoh.test" })).statusCode).toBe(201);
    expect(await usesNow()).toBe(2);
  });
});
