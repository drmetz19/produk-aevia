import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { MAX_QUICK_FILES, guestQuestions } from "@aevia/core";
import { createDb, seed, type Db } from "@aevia/db";
import type { MailMessage } from "../auth/otp-sender";
import { buildApp } from "../../app";
import { runBranchSimulation } from "../../simulation/branches";
import { TEST_PNG, TEST_PDF } from "../../testing/files";

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const clock = new Date("2026-12-06T03:00:00Z");
const sent: { email: string; code: string }[] = [];
const SECRET = "test-secret-test-secret-test-secret-123";

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  app = await buildApp({ db, jwtSecret: SECRET, now: () => clock, anthropicApiKey: "", encryptionKey: new Uint8Array(32).fill(3), otpSender: { send: async (m: MailMessage) => void (m.code && sent.push({ email: m.email, code: m.code })) } });
}, 300_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

const tokens = new Map<string, string>();
async function staff(email: string) {
  // Token disimpan per email: OTP dibatasi per jam, jadi jangan minta kode berulang di tes yang sama.
  if (tokens.has(email)) return tokens.get(email)!;
  const t = await otpLogin(email);
  tokens.set(email, t);
  return t;
}
async function otpLogin(email: string) {
  await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
  const code = [...sent].reverse().find((m) => m.email === email)!.code;
  return (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code } })).json().token as string;
}
const form = (o: Record<string, unknown> = {}) => ({ branch: "bhayangkara", name: "Uji Satu", phone: "0812 1111 2222", service: "konsultasi-kulit", consent_contact: true, ...o });
const post = (slug: string, payload: object, ip = "1.1.1.1") => app.inject({ method: "POST", url: `/v1/clinics/${slug}/quick-registrations`, payload, remoteAddress: ip });

describe("cabang & Form Cepat", () => {
  it("daftar cabang publik DrMetz: Bhayangkara, Cibadak, DrMetz & Go (online)", async () => {
    const r = await app.inject({ method: "GET", url: "/v1/clinics/drmetz/branches" });
    expect(r.statusCode).toBe(200);
    expect(r.json().branches.map((b: { slug: string; kind: string }) => `${b.slug}:${b.kind}`)).toEqual(["bhayangkara:offline", "cibadak:offline", "drmetz-and-go:online"]);
    expect((await app.inject({ method: "GET", url: "/v1/clinics/tidak-ada/branches" })).statusCode).toBe(404);
  });

  it("kirim form → tiket, kontak CRM baru (fase new, tag cabang), nomor dinormalisasi; audit tanpa PII", async () => {
    const r = await post("drmetz", form({ email: "Uji1@Contoh.com", source: "qr" }));
    expect(r.statusCode).toBe(201);
    const body = r.json();
    expect(body.ticket).toMatch(/^FC-[0-9A-F]{6}$/);
    expect(body.branch.name).toBe("DrMetz Bhayangkara");
    const c = await db.rows<{ phone: string; email: string; stage: string; source: string; tags: string }>(sql`SELECT c.phone, c.email, c.stage, c.source, c.tags FROM contacts c JOIN quick_registrations q ON q.contact_id = c.id WHERE q.id = ${body.id}`);
    expect(c[0]).toMatchObject({ phone: "6281211112222", email: null, stage: "new", source: "walk_in" });
    expect(JSON.parse(c[0]!.tags)).toEqual(["form-cepat", "cabang:bhayangkara"]);
    const a = await db.rows(sql`SELECT after FROM audit_logs WHERE entity_id = ${body.id}`);
    expect(a.length).toBeGreaterThan(0);
    expect(JSON.stringify(a)).not.toContain("6281211112222");
  });

  it("isian tidak sesuai ditolak; cabang klinik lain tidak bisa dipakai", async () => {
    expect((await post("drmetz", form({ phone: "abc" }))).statusCode).toBe(400);
    expect((await post("drmetz", form({ consent_contact: false }))).statusCode).toBe(400);
    expect((await post("drmetz", form({ website: "x" }))).statusCode).toBe(400);
    expect((await post("drmetz", form({ branch: "studio-utama" }))).statusCode).toBe(404); // cabang milik demo-partner
  });

  it("assessment tanpa login: hasil langsung kembali, tampil ke staf; tanpa persetujuan / jawaban kurang ditolak", async () => {
    const answers = guestQuestions.map((q) => ({ question_id: q.id, value: q.options[0]!.value }));
    const base = { phone: "0812 7777 0001", assessment: answers, consent_assessment: true };
    const n = async () => (await db.rows<{ n: number }>(sql`SELECT count(*) n FROM quick_registrations`))[0]!.n;
    const before = await n();
    expect((await post("drmetz", form({ ...base, consent_assessment: undefined }), "3.3.3.3")).statusCode).toBe(400);
    expect((await post("drmetz", form({ ...base, consent_assessment: false }), "3.3.3.3")).statusCode).toBe(400);
    expect((await post("drmetz", form({ ...base, assessment: answers.slice(1) }), "3.3.3.3")).statusCode).toBe(400);
    expect((await post("drmetz", form({ ...base, assessment: answers.map((a) => ({ ...a, value: 99 })) }), "3.3.3.3")).statusCode).toBe(400);
    expect(await n()).toBe(before);
    const r = await post("drmetz", form({ ...base, complaint: "saya ingin bunuh diri" }), "3.3.3.3");
    expect(r.statusCode).toBe(201);
    expect(r.json().result.priorities).toHaveLength(3);
    expect(r.json().emergency_message).toBeTruthy();
    const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations", headers: { authorization: `Bearer ${await staff("dr.metz@drmetz.test")}` } })).json().items;
    expect(list.find((x: { id: string }) => x.id === r.json().id).assessment).toMatchObject({ flagged: true, answers });
    expect((await db.rows(sql`SELECT id FROM patients WHERE email IS NULL OR name = 'Uji Satu'`)).length).toBe(0); // tidak membuat akun
    const plain = await post("drmetz", form({ phone: "0812 7777 0002" }), "3.3.3.3");
    expect(plain.json()).toMatchObject({ result: null, emergency_message: null });
  });

  it("cabut persetujuan: staf menghapus assessment tamu, pendaftaran tetap ada; klinik lain 404; diaudit sekali tanpa isi jawaban", async () => {
    const assessment = guestQuestions.map((q) => ({ question_id: q.id, value: q.options[0]!.value }));
    const { id } = (await post("drmetz", form({ phone: "0812 7777 0003", complaint: "Kulit kering", assessment, consent_assessment: true }), "3.3.3.4")).json();
    const del = async (email?: string) =>
      app.inject({ method: "DELETE", url: `/v1/staff/quick-registrations/${id}/assessment`, headers: email ? { authorization: `Bearer ${await staff(email)}` } : {} });
    const stored = async () => (await db.rows<{ assessment: string | null }>(sql`SELECT assessment FROM quick_registrations WHERE id = ${id}`))[0]!.assessment;
    expect((await del()).statusCode).toBe(401);
    expect((await del("admin@demo-partner.test")).statusCode).toBe(404);
    expect(await stored()).not.toBeNull();
    const r = await del("admin@drmetz.test");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id, assessment: null, complaint: "Kulit kering", phone: "6281277770003" });
    expect(await stored()).toBeNull();
    expect((await del("admin@drmetz.test")).statusCode).toBe(200); // diulang: tetap aman, tanpa audit ganda
    const logs = await db.rows<{ actor_id: string }>(sql`SELECT * FROM audit_logs WHERE entity_id = ${id} AND action = 'quick_registration.assessment_delete'`);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.actor_id).toBeTruthy();
    expect(JSON.stringify(logs)).not.toContain(guestQuestions[0]!.id);
  });

  it("staf hanya melihat pendaftaran kliniknya; ubah status memajukan lead CRM ke contacted", async () => {
    const lumina = await staff("admin@demo-partner.test");
    await post("demo-partner", form({ branch: "studio-utama", phone: "0813 9999 0000" }), "2.2.2.2");
    const lp = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations", headers: { authorization: `Bearer ${lumina}` } })).json();
    expect(lp.items.every((x: { branch_slug: string }) => x.branch_slug === "studio-utama")).toBe(true);
    expect(lp.summary.map((s: { branch_slug: string }) => s.branch_slug)).toEqual(["studio-utama"]);

    const dr = await staff("dr.metz@drmetz.test");
    const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations?branch=bhayangkara", headers: { authorization: `Bearer ${dr}` } })).json();
    const item = list.items[0];
    // klinik lain tidak bisa mengubah
    expect((await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${item.id}`, headers: { authorization: `Bearer ${lumina}` }, payload: { status: "done" } })).statusCode).toBe(404);
    const up = await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${item.id}`, headers: { authorization: `Bearer ${dr}` }, payload: { status: "contacted", staff_note: "Sudah WA" } });
    expect(up.statusCode).toBe(200);
    expect(up.json()).toMatchObject({ status: "contacted", staff_note: "Sudah WA" });
    const st = await db.rows<{ stage: string }>(sql`SELECT stage FROM contacts WHERE id = ${item.contact_id}`);
    expect(st[0]!.stage).toBe("contacted");
    expect((await app.inject({ method: "GET", url: "/v1/staff/quick-registrations" })).statusCode).toBe(401);
  });

  it("pagar anti-spam: lebih dari 10 kiriman dari satu IP terpercaya (CLIENT_IP_SECRET cocok) → 429", async () => {
    const was = process.env.CLIENT_IP_SECRET;
    process.env.CLIENT_IP_SECRET = "rahasia-uji-rahasia-uji";
    try {
      let last = 0;
      for (let i = 0; i < 11; i++) {
        last = (await app.inject({ method: "POST", url: "/v1/clinics/drmetz/quick-registrations", payload: form({ phone: `0857 0000 ${String(1000 + i)}` }), remoteAddress: "9.9.9.9", headers: { "x-aevia-client-ip": "198.51.100.77", "x-aevia-client-ip-secret": "rahasia-uji-rahasia-uji" } })).statusCode;
      }
      expect(last).toBe(429);
    } finally {
      if (was === undefined) delete process.env.CLIENT_IP_SECRET;
      else process.env.CLIENT_IP_SECRET = was;
    }
  });

  it("simulasi 3 cabang: semua terkirim, ganda digabung, isian salah ditolak", async () => {
    const r = await runBranchSimulation(app, { clinic: "drmetz", staffToken: await staff("admin@drmetz.test"), perBranch: 4 });
    expect(r.submitted).toBe(13);
    expect(r.rejected.map((x) => x.status)).toEqual([400, 404, 400, 400]);
    expect(r.duplicatesMerged).toBeGreaterThanOrEqual(1);
    expect(r.perBranch.map((b) => b.branch)).toEqual(["bhayangkara", "cibadak", "drmetz-and-go"]);
  });

  it("admin isi Form Cepat singkat (nama, nomor, keluhan) → sumber staff, sudah dihubungi, kontak CRM tertaut", async () => {
    const adm = await staff("admin@drmetz.test");
    const h = { authorization: `Bearer ${adm}` };
    const r = await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: h, payload: { branch: "cibadak", name: "Pasien Datang", phone: "0813 4444 5555", complaint: "Flek di pipi" } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ source: "staff", status: "contacted", branch_slug: "cibadak", phone: "6281344445555", complaint: "Flek di pipi", files: [] });
    expect((await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: h, payload: { branch: "cibadak", name: "X", phone: "08" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", payload: { branch: "cibadak", name: "Tanpa Login", phone: "081344445556" } })).statusCode).toBe(401);
  });

  it("hasil analisa kulit: unggah PNG/PDF ke pendaftaran, tampil di daftar, bisa dibuka & dihapus; klinik lain tertutup", async () => {
    const adm = await staff("admin@drmetz.test");
    const h = { authorization: `Bearer ${adm}` };
    const reg = (await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: h, payload: { branch: "bhayangkara", name: "Analisa Kulit", phone: "0813 7777 8888" } })).json();
    const png = TEST_PNG;
    const up = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "image/png" }, payload: png });
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({ content_type: "image/png", bytes: png.length });
    const pdf = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "application/pdf" }, payload: TEST_PDF });
    expect(pdf.statusCode).toBe(201);
    // isi bukan gambar/PDF walau header mengaku PNG → 415
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "image/png" }, payload: Buffer.from("<svg></svg>") })).statusCode).toBe(415);
    // polyglot: kepala JPEG lalu HTML tanpa EOI → ditolak sebagai berkas rusak; PDF tanpa %%EOF juga
    const poly = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0<html><script>alert(1)</script></html>")]);
    const bad = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "image/jpeg" }, payload: poly });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error).toBe("corrupt_file");
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "application/pdf" }, payload: Buffer.from("%PDF-1.4 hasil tanpa penutup, terpotong di tengah jalan") })).statusCode).toBe(422);

    const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations?branch=bhayangkara", headers: h })).json();
    const item = list.items.find((x: { id: string }) => x.id === reg.id);
    expect(item.files.map((f: { content_type: string }) => f.content_type).sort()).toEqual(["application/pdf", "image/png"]);

    const fileId = up.json().id;
    const get = await app.inject({ method: "GET", url: `/v1/staff/quick-registration-files/${fileId}`, headers: h });
    expect(get.statusCode).toBe(200);
    expect(get.headers["content-type"]).toContain("image/png");
    const lumina = await staff("admin@demo-partner.test");
    expect((await app.inject({ method: "GET", url: `/v1/staff/quick-registration-files/${fileId}`, headers: { authorization: `Bearer ${lumina}` } })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { authorization: `Bearer ${lumina}`, "content-type": "image/png" }, payload: png })).statusCode).toBe(404);

    expect((await app.inject({ method: "DELETE", url: `/v1/staff/quick-registration-files/${fileId}`, headers: h })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: `/v1/staff/quick-registration-files/${fileId}`, headers: h })).statusCode).toBe(404);
  });

  it("seri analisa: keterangan + anotasi per foto, catatan & rekomendasi, batas foto, tautan laporan, template per klinik", async () => {
    const adm = await staff("admin@drmetz.test");
    const dr = await staff("dr.metz@drmetz.test");
    const h = { authorization: `Bearer ${adm}` };
    const regRes = await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: h, payload: { branch: "bhayangkara", name: "Seri Foto", phone: "0813 9999 0000" } });
    expect(regRes.statusCode, regRes.body).toBe(201);
    const reg = regRes.json();
    const png = TEST_PNG;
    const ids: string[] = [];
    for (let i = 0; i < MAX_QUICK_FILES; i++) {
      const r = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "image/png" }, payload: png });
      expect(r.statusCode, r.body).toBe(201);
      ids.push(r.json().id);
    }
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/files`, headers: { ...h, "content-type": "image/png" }, payload: png })).statusCode).toBe(409);

    // dokter memberi keterangan & anotasi
    const up = await app.inject({
      method: "PATCH",
      url: `/v1/staff/quick-registration-files/${ids[0]}`,
      headers: { authorization: `Bearer ${dr}` },
      payload: { caption: "Depan · UV", annotations: [{ type: "point", x: 0.4, y: 0.3, label: "Flek", severity: "medium" }, { type: "area", x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: "Kemerahan", severity: "low" }] },
    });
    expect(up.statusCode).toBe(200);
    expect(up.json()).toMatchObject({ caption: "Depan · UV", annotations: [{ label: "Flek" }, { label: "Kemerahan" }] });
    expect((await app.inject({ method: "PATCH", url: `/v1/staff/quick-registration-files/${ids[0]}`, headers: h, payload: { annotations: [{ type: "area", x: 0.9, y: 0.9, w: 0.5, h: 0.5, label: "x", severity: "low" }] } })).statusCode).toBe(400);

    const note = await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${reg.id}`, headers: { authorization: `Bearer ${dr}` }, payload: { analysis_note: "Hiperpigmentasi ringan.", recommendations: ["Sunscreen SPF 50", "Sunscreen SPF 50", "Kontrol 4 minggu"] } });
    expect(note.statusCode).toBe(200);
    expect(note.json()).toMatchObject({ analysis_note: "Hiperpigmentasi ringan.", recommendations: ["Sunscreen SPF 50", "Kontrol 4 minggu"] });
    expect(note.json().files.find((f: { id: string }) => f.id === ids[0])).toMatchObject({ caption: "Depan · UV" });

    // tautan laporan: bisa banyak, tidak digandakan, nama bawaan dari host, hanya http(s), terisolasi per klinik
    const L = `/v1/staff/quick-registrations/${reg.id}/links`;
    const more = "https://share.metis.imoreme.com/detectorReport?device=0&cgid=1&language=en";
    const l1 = await app.inject({ method: "POST", url: L, headers: h, payload: { url: more, label: "MoreMe AI+ · CGID 1" } });
    expect(l1.statusCode, l1.body).toBe(200);
    await app.inject({ method: "POST", url: L, headers: h, payload: { url: more } });
    const l2 = await app.inject({ method: "POST", url: L, headers: { authorization: `Bearer ${dr}` }, payload: { url: "https://www.contoh.id/hasil.pdf" } });
    expect(l2.json().links).toEqual([{ label: "MoreMe AI+ · CGID 1", url: more }, { label: "contoh.id", url: "https://www.contoh.id/hasil.pdf" }]);
    expect((await app.inject({ method: "POST", url: L, headers: h, payload: { url: "javascript:alert(1)" } })).statusCode).toBe(400);
    const del = await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${reg.id}`, headers: h, payload: { links: [{ label: "contoh.id", url: "https://www.contoh.id/hasil.pdf" }] } });
    expect(del.json().links).toHaveLength(1);
    expect(del.json().analysis_note).toBe("Hiperpigmentasi ringan.");

    // template: bawaan → diatur admin klinik; dokter tidak boleh mengubah; klinik lain tetap bawaan
    const t0 = (await app.inject({ method: "GET", url: "/v1/staff/recommendation-templates", headers: h })).json();
    expect(t0.is_default).toBe(true);
    expect(t0.items.length).toBeGreaterThan(3);
    const put = await app.inject({ method: "PUT", url: "/v1/staff/recommendation-templates", headers: h, payload: { items: ["Facial brightening", "Sunscreen SPF 50", "Facial brightening"] } });
    expect(put.json()).toEqual({ items: ["Facial brightening", "Sunscreen SPF 50"], is_default: false });
    expect((await app.inject({ method: "PUT", url: "/v1/staff/recommendation-templates", headers: { authorization: `Bearer ${dr}` }, payload: { items: ["x y"] } })).statusCode).toBe(403);
    const lumina = await staff("admin@demo-partner.test");
    expect((await app.inject({ method: "GET", url: "/v1/staff/recommendation-templates", headers: { authorization: `Bearer ${lumina}` } })).json().is_default).toBe(true);
    expect((await app.inject({ method: "PATCH", url: `/v1/staff/quick-registration-files/${ids[0]}`, headers: { authorization: `Bearer ${lumina}` }, payload: { caption: "x" } })).statusCode).toBe(404);
  });

  it("QR unggah dari HP: tautan per pendaftaran, unggah tanpa login, nama disingkat, kedaluwarsa 2 jam, klinik lain tertutup", async () => {
    const adm = await staff("admin@drmetz.test");
    const h = { authorization: `Bearer ${adm}` };
    const reg = (await app.inject({ method: "POST", url: "/v1/staff/quick-registrations", headers: h, payload: { branch: "cibadak", name: "Rina Ayu Lestari", phone: "0813 4444 5555" } })).json();
    // tanpa login tidak bisa membuat tautan; klinik lain tidak menemukan pendaftaran ini
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/upload-link` })).statusCode).toBe(401);
    const lumina = await staff("admin@demo-partner.test");
    expect((await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/upload-link`, headers: { authorization: `Bearer ${lumina}` } })).statusCode).toBe(404);
    const link = await app.inject({ method: "POST", url: `/v1/staff/quick-registrations/${reg.id}/upload-link`, headers: h });
    expect(link.statusCode, link.body).toBe(201);
    const { token, expires_at } = link.json();
    expect(new Date(expires_at).getTime() - clock.getTime()).toBe(120 * 60_000);
    // token disimpan sebagai hash, bukan mentah
    const rows = await db.rows<{ token_hash: string }>(sql`select token_hash from quick_upload_links where registration_id = ${reg.id}`);
    expect(rows[0]!.token_hash).not.toBe(token);
    const info = await app.inject({ method: "GET", url: `/v1/upload-links/${token}` });
    expect(info.statusCode).toBe(200);
    expect(info.json()).toMatchObject({ patient: "Rina A. L.", branch_name: "DrMetz Cibadak", ticket: reg.ticket, files_count: 0, max_files: MAX_QUICK_FILES });
    const png = TEST_PNG;
    const up = await app.inject({ method: "POST", url: `/v1/upload-links/${token}/files`, headers: { "content-type": "image/png" }, payload: png });
    expect(up.statusCode, up.body).toBe(201);
    expect(up.json()).toEqual({ files_count: 1, max_files: MAX_QUICK_FILES });
    expect((await app.inject({ method: "POST", url: `/v1/upload-links/${token}/files`, headers: { "content-type": "image/png" }, payload: Buffer.from("<svg/>") })).statusCode).toBe(415);
    // berkas tampil di kartu pendaftaran staf
    const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations?branch=cibadak", headers: h })).json();
    expect(list.items.find((r: { id: string }) => r.id === reg.id).files).toHaveLength(1);
    // token salah → 404; lewat 2 jam → 410
    expect((await app.inject({ method: "GET", url: `/v1/upload-links/${"x".repeat(32)}` })).statusCode).toBe(404);
    const t0 = clock.getTime();
    clock.setTime(t0 + 121 * 60_000);
    try {
      expect((await app.inject({ method: "GET", url: `/v1/upload-links/${token}` })).statusCode).toBe(410);
      expect((await app.inject({ method: "POST", url: `/v1/upload-links/${token}/files`, headers: { "content-type": "image/png" }, payload: png })).statusCode).toBe(410);
    } finally {
      clock.setTime(t0);
    }
  });
});
