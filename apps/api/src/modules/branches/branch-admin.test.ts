import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";
import { branchSlug } from "./admin";

// Admin klinik mengelola cabang sendiri (tanpa SQL). Slug tetap sejak dibuat; tidak ada hapus.
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-22T03:00:00Z");
const sent: { email: string; code: string }[] = [];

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
const tokens = new Map<string, string>();
async function staff(email: string) {
  if (tokens.has(email)) return tokens.get(email)!;
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  const t = (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: lastCode(email) } })).json().token as string;
  tokens.set(email, t);
  return t;
}
async function patient(slug: string, email: string) {
  await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/otp`, payload: { email } });
  return (await app.inject({ method: "POST", url: `/v1/clinics/${slug}/auth/verify`, payload: { email, code: lastCode(email) } })).json().token as string;
}
const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string | null, payload?: object) =>
  app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
const publicSlugs = async (clinic: string) => (await app.inject(`/v1/clinics/${clinic}/branches`)).json().branches.map((b: { slug: string }) => b.slug) as string[];
const audits = async (id: string) => (await db.rows<{ action: string; actor_id: string | null }>(sql`SELECT action, actor_id FROM audit_logs WHERE entity = 'branch' AND entity_id = ${id} ORDER BY at, rowid`));

describe("slug cabang", () => {
  it("dibuat dari nama, aman untuk tautan", () => {
    expect(branchSlug("DrMetz Sukaraja")).toBe("drmetz-sukaraja");
    expect(branchSlug("DrMetz & Go (Online)")).toBe("drmetz-and-go-online");
    expect(branchSlug("  Klinik Café  ")).toBe("klinik-cafe");
    expect(branchSlug("!!")).toBe("cabang");
    expect(branchSlug("x".repeat(100)).length).toBeLessThanOrEqual(44);
  });
});

describe("admin klinik mengelola cabang", () => {
  it("daftar memuat cabang nonaktif juga; hanya cabang klinik sendiri", async () => {
    const t = await staff("admin@drmetz.test");
    const r = await call("GET", "/v1/staff/branches", t);
    expect(r.statusCode).toBe(200);
    const slugs = r.json().branches.map((b: { slug: string }) => b.slug);
    expect(slugs).toEqual(expect.arrayContaining(["bhayangkara", "cibadak", "drmetz-and-go"]));
    expect(slugs).not.toContain("studio-utama"); // milik demo-partner
    const other = (await call("GET", "/v1/staff/branches", await staff("admin@demo-partner.test"))).json().branches.map((b: { slug: string }) => b.slug);
    expect(other).toEqual(["studio-utama"]);
  });

  it("tambah: slug dari nama, WhatsApp dinormalkan, isian kosong → null, urutan di belakang, audit tercatat, langsung tampil di Form Cepat", async () => {
    const t = await staff("admin@drmetz.test");
    const r = await call("POST", "/v1/staff/branches", t, { name: "DrMetz Sukaraja", kind: "offline", address: "Jl. Raya Sukaraja 1", whatsapp: "0812-3456-7890", maps_url: "https://maps.app.goo.gl/abc", hours: "Senin–Sabtu 09.00–17.00", address_extra: "diabaikan" });
    expect(r.statusCode).toBe(201);
    const b = r.json();
    expect(b).toMatchObject({ slug: "drmetz-sukaraja", name: "DrMetz Sukaraja", whatsapp: "6281234567890", maps_url: "https://maps.app.goo.gl/abc", active: true });
    expect(b.sort).toBeGreaterThan(3);
    const blank = (await call("POST", "/v1/staff/branches", t, { name: "DrMetz Online Dua", kind: "online", address: "  ", whatsapp: "", maps_url: "", hours: null })).json();
    expect(blank).toMatchObject({ kind: "online", address: null, whatsapp: null, maps_url: null, hours: null });
    expect(await publicSlugs("drmetz")).toContain("drmetz-sukaraja");
    const au = await audits(b.id);
    expect(au.map((x) => x.action)).toEqual(["branch.create"]);
    expect(au[0]!.actor_id).toBeTruthy();
    // Form Cepat bisa langsung memakai cabang baru
    const reg = await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload: { branch: "drmetz-sukaraja", name: "Uji Cabang", phone: "0812 7777 1111", service: "konsultasi-kulit", consent_contact: true, source: "qr" }, remoteAddress: "7.7.7.7" });
    expect(reg.statusCode).toBe(201);
  });

  it("slug bentrok: nama sama mendapat akhiran; klinik lain boleh slug sama; slug tidak berubah saat nama diganti", async () => {
    const t = await staff("admin@drmetz.test");
    const a = (await call("POST", "/v1/staff/branches", t, { name: "Cabang Kembar" })).json();
    const b = (await call("POST", "/v1/staff/branches", t, { name: "Cabang  Kembar!" })).json();
    expect(a.slug).toBe("cabang-kembar");
    expect(b.slug).toBe("cabang-kembar-2");
    // nama baru menyerupai slug cabang seed: slug cabang yang diubah tetap
    const upd = await call("PUT", `/v1/staff/branches/${a.id}`, t, { name: "Bhayangkara", kind: "offline" });
    expect(upd.statusCode).toBe(200);
    expect(upd.json()).toMatchObject({ slug: "cabang-kembar", name: "Bhayangkara" });
    // cabang baru bernama sama dengan slug seed → akhiran, bukan menimpa
    expect((await call("POST", "/v1/staff/branches", t, { name: "Cibadak" })).json().slug).toBe("cibadak-2");
    // klinik lain bebas memakai slug yang sama
    expect((await call("POST", "/v1/staff/branches", await staff("admin@demo-partner.test"), { name: "Cabang Kembar" })).json().slug).toBe("cabang-kembar");
  });

  it("ubah: semua isian, urutan dipertahankan bila tidak dikirim; audit before/after", async () => {
    const t = await staff("admin@drmetz.test");
    const b = (await call("POST", "/v1/staff/branches", t, { name: "Cabang Ubah", sort: 40 })).json();
    const r = await call("PUT", `/v1/staff/branches/${b.id}`, t, { name: "Cabang Ubah Baru", kind: "online", address: "Alamat", whatsapp: "+62 811 222 333", maps_url: "http://peta.contoh/x", hours: "24 jam", active: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ slug: "cabang-ubah", name: "Cabang Ubah Baru", kind: "online", whatsapp: "62811222333", sort: 40 });
    expect((await call("PUT", `/v1/staff/branches/${b.id}`, t, { name: "Cabang Ubah Baru", sort: 5 })).json().sort).toBe(5);
    const row = await db.rows<{ before: string; after: string }>(sql`SELECT before, after FROM audit_logs WHERE entity_id = ${b.id} AND action = 'branch.update' ORDER BY at, rowid LIMIT 1`);
    expect(JSON.parse(String(row[0]!.before)).name).toBe("Cabang Ubah");
    expect(JSON.parse(String(row[0]!.after)).name).toBe("Cabang Ubah Baru");
  });

  it("nonaktifkan/aktifkan: hilang dari Form Cepat publik, tetap di daftar admin, pendaftaran ke cabang nonaktif ditolak; audit", async () => {
    const t = await staff("admin@drmetz.test");
    const b = (await call("POST", "/v1/staff/branches", t, { name: "Cabang Sementara" })).json();
    const off = await call("PATCH", `/v1/staff/branches/${b.id}`, t, { active: false });
    expect(off.statusCode).toBe(200);
    expect(off.json().active).toBe(false);
    expect(await publicSlugs("drmetz")).not.toContain("cabang-sementara");
    expect((await call("GET", "/v1/staff/branches", t)).json().branches.find((x: { id: string }) => x.id === b.id).active).toBe(false);
    // Daftar pendaftaran staf menandai cabang nonaktif, agar console tidak menawarkannya di form admin.
    const sum = (await call("GET", "/v1/staff/quick-registrations", t)).json().summary as { branch_slug: string; active: boolean }[];
    expect(sum.find((x) => x.branch_slug === "cabang-sementara")?.active).toBe(false);
    expect(sum.find((x) => x.branch_slug === "bhayangkara")?.active).toBe(true);
    const reg = await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload: { branch: "cabang-sementara", name: "Uji", phone: "0812 7777 2222", service: "konsultasi-kulit", consent_contact: true }, remoteAddress: "7.7.7.8" });
    expect(reg.statusCode).toBe(404);
    // idempoten: menonaktifkan lagi tidak menulis audit ganda
    await call("PATCH", `/v1/staff/branches/${b.id}`, t, { active: false });
    expect((await call("PATCH", `/v1/staff/branches/${b.id}`, t, { active: true })).json().active).toBe(true);
    expect(await publicSlugs("drmetz")).toContain("cabang-sementara");
    expect((await audits(b.id)).map((x) => x.action)).toEqual(["branch.create", "branch.deactivate", "branch.activate"]);
  });

  it("tidak ada hapus", async () => {
    const t = await staff("admin@drmetz.test");
    const id = (await call("GET", "/v1/staff/branches", t)).json().branches[0].id;
    expect((await call("DELETE", `/v1/staff/branches/${id}`, t)).statusCode).toBe(404);
  });

  it("validasi: nama, jenis, WhatsApp, tautan peta (http/https saja), panjang jam buka, urutan", async () => {
    const t = await staff("admin@drmetz.test");
    const bad = async (body: object) => {
      const r = await call("POST", "/v1/staff/branches", t, body);
      expect(r.statusCode).toBe(400);
      return r.json();
    };
    await bad({ name: "x" });
    await bad({ name: "Cabang Valid", kind: "hybrid" });
    expect(JSON.stringify(await bad({ name: "Cabang Valid", whatsapp: "12" }))).toContain("WhatsApp");
    expect(JSON.stringify(await bad({ name: "Cabang Valid", maps_url: "javascript:alert(1)" }))).toContain("http");
    await bad({ name: "Cabang Valid", maps_url: "ftp://peta.contoh" });
    await bad({ name: "Cabang Valid", hours: "x".repeat(121) });
    await bad({ name: "Cabang Valid", sort: -1 });
    await bad({ name: "Cabang Valid", active: "ya" });
    expect((await call("PUT", "/v1/staff/branches/bukan-uuid", t, { name: "Cabang Valid" })).statusCode).toBe(400);
  });

  it("isolasi antarklinik: cabang klinik lain tidak bisa diubah/dinonaktifkan (404) dan tidak berubah", async () => {
    const mine = (await call("GET", "/v1/staff/branches", await staff("admin@drmetz.test"))).json().branches.find((b: { slug: string }) => b.slug === "bhayangkara");
    const other = await staff("admin@demo-partner.test");
    expect((await call("PUT", `/v1/staff/branches/${mine.id}`, other, { name: "Dibajak" })).statusCode).toBe(404);
    expect((await call("PATCH", `/v1/staff/branches/${mine.id}`, other, { active: false })).statusCode).toBe(404);
    const after = (await call("GET", "/v1/staff/branches", await staff("admin@drmetz.test"))).json().branches.find((b: { slug: string }) => b.slug === "bhayangkara");
    expect(after).toEqual(mine);
    expect(await audits(mine.id)).toEqual([]);
  });

  it("peran lain ditolak: profesional 403, pasien 403, tanpa login 401", async () => {
    const pro = await staff("dr.metz@drmetz.test");
    const pat = await patient("drmetz", "cabang-pasien@contoh.test");
    const id = (await call("GET", "/v1/staff/branches", await staff("admin@drmetz.test"))).json().branches[0].id;
    for (const t of [pro, pat]) {
      expect((await call("GET", "/v1/staff/branches", t)).statusCode).toBe(403);
      expect((await call("POST", "/v1/staff/branches", t, { name: "Cabang Liar" })).statusCode).toBe(403);
      expect((await call("PUT", `/v1/staff/branches/${id}`, t, { name: "Cabang Liar" })).statusCode).toBe(403);
      expect((await call("PATCH", `/v1/staff/branches/${id}`, t, { active: false })).statusCode).toBe(403);
    }
    expect((await call("GET", "/v1/staff/branches", null)).statusCode).toBe(401);
    expect((await call("POST", "/v1/staff/branches", null, { name: "Cabang Liar" })).statusCode).toBe(401);
  });

  it("masuk OpenAPI", async () => {
    const spec = (await app.inject("/v1/openapi.json")).json();
    expect(Object.keys(spec.paths["/v1/staff/branches"])).toEqual(expect.arrayContaining(["get", "post"]));
    expect(Object.keys(spec.paths["/v1/staff/branches/{id}"])).toEqual(expect.arrayContaining(["put", "patch"]));
  });
});
