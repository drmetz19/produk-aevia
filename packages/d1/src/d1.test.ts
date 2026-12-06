import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { auditInsert } from "./audit";
import { auditLogs, carePlans, clinics, consultationRequests, consultations, contacts, patients, prescriptions, programs, staff, vouchers } from "./schema";
import { tenant } from "./tenant";
import { splitStatements } from "./migrate";
import { dbErrorMessage, guardMessage, isUniqueViolation } from "./errors";
import { createTestD1, migrationFiles } from "./testing";

/** Tunggu penolakan dan kembalikan pesan galat asli (bukan pembungkus Drizzle). */
const failMsg = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { return dbErrorMessage(e); } throw new Error("seharusnya ditolak"); };

let env: Awaited<ReturnType<typeof createTestD1>>;
const A = crypto.randomUUID();
const B = crypto.randomUUID();
let consultationId = "";

beforeAll(async () => {
  env = await createTestD1();
  await env.db.insert(clinics).values([
    { id: A, slug: "klinik-a", name: "Klinik A" },
    { id: B, slug: "klinik-b", name: "Klinik B" },
  ]);
  // rantai minimal untuk resep/rencana
  const a = tenant(env.db, A);
  const [p] = await a.insert(patients, { email: "p@a.test" }).returning();
  const [s] = await a.insert(staff, { email: "dr@a.test", name: "dr. A", role: "professional" }).returning();
  const [prog] = await a.insert(programs, { slug: "x", name: "Program X" }).returning();
  const [req] = await a.insert(consultationRequests, { patientId: p!.id, programId: prog!.id }).returning();
  const [c] = await a.insert(consultations, { requestId: req!.id, patientId: p!.id, professionalId: s!.id, scheduledAt: new Date(), meetingUrl: "https://meet.example/x" }).returning();
  consultationId = c!.id;
}, 60_000);
afterAll(async () => env?.close());

describe("migrasi D1", () => {
  it("membuat 38 tabel + trigger penjaga", async () => {
    const t = await env.binding.prepare("SELECT type, count(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' GROUP BY type").all<{ type: string; n: number }>();
    const m = Object.fromEntries(t.results.map((r) => [r.type, r.n]));
    expect(m.table).toBe(39); // 38 + _migrations
    expect(m.trigger).toBe(8);
  });
  it("pemecah pernyataan menjaga badan trigger utuh", () => {
    const stmts = splitStatements(migrationFiles()[0]!.sql);
    const trig = stmts.filter((s) => s.startsWith("CREATE TRIGGER"));
    expect(trig).toHaveLength(8);
    expect(trig.every((s) => /END;$/.test(s))).toBe(true);
  });
});

describe("tenant(): pengganti RLS", () => {
  it("klinik B tidak bisa membaca, mengubah, atau menghapus data klinik A", async () => {
    const a = tenant(env.db, A);
    const b = tenant(env.db, B);
    const [p] = await a.insert(patients, { email: "rahasia@a.test", name: "Pasien A" }).returning();
    expect(await b.select(patients, eq(patients.id, p!.id))).toHaveLength(0);
    expect(await b.update(patients, { name: "diubah" }, eq(patients.id, p!.id)).returning()).toHaveLength(0);
    expect(await b.delete(patients, eq(patients.id, p!.id)).returning()).toHaveLength(0);
    const [still] = await a.select(patients, eq(patients.id, p!.id));
    expect(still!.name).toBe("Pasien A");
  });
  it("insert selalu memakai clinic_id klinik aktif; update tidak bisa memindah klinik", async () => {
    const b = tenant(env.db, B);
    const [row] = await b.insert(patients, { email: "x@b.test", clinicId: A } as never).returning();
    expect(row!.clinicId).toBe(B);
    const [u] = await b.update(patients, { clinicId: A, name: "N" } as never, eq(patients.id, row!.id)).returning();
    expect(u!.clinicId).toBe(B);
  });
  it("join: tabel kedua ikut disaring lewat scope()", async () => {
    const a = tenant(env.db, A);
    const b = tenant(env.db, B);
    const rows = await b.selectFields({ id: consultations.id, email: patients.email }, consultations, b.scope(patients)).innerJoin(patients, eq(patients.id, consultations.patientId));
    expect(rows).toHaveLength(0);
    expect(await a.selectFields({ id: consultations.id }, consultations, a.scope(patients)).innerJoin(patients, eq(patients.id, consultations.patientId))).toHaveLength(1);
  });
  it("tipe data: JSON, boolean, waktu (ms) kembali utuh", async () => {
    const a = tenant(env.db, A);
    const when = new Date("2026-12-06T03:00:00.123Z");
    const [pr] = await a.insert(programs, { slug: "json", name: "J", includes: ["satu", "dua"], active: false, createdAt: when }).returning();
    expect(pr).toMatchObject({ includes: ["satu", "dua"], active: false, priceMode: "amount" });
    expect(pr!.createdAt.toISOString()).toBe(when.toISOString());
  });
});

describe("penjaga di level database", () => {
  it("resep terbit tidak dapat diubah; hanya boleh menjadi superseded", async () => {
    const a = tenant(env.db, A);
    const [rx] = await a.insert(prescriptions, { consultationId, patientId: (await a.select(patients))[0]!.id, status: "issued", items: [{ n: 1 }], issuedAt: new Date() }).returning();
    expect(await failMsg(a.update(prescriptions, { items: [{ n: 2 }] }, eq(prescriptions.id, rx!.id)))).toMatch(/tidak dapat diubah/);
    expect(await failMsg(a.update(prescriptions, { status: "draft" }, eq(prescriptions.id, rx!.id)))).toMatch(/tidak dapat diubah/);
    const [ok] = await a.update(prescriptions, { status: "superseded" }, eq(prescriptions.id, rx!.id)).returning();
    expect(ok!.status).toBe("superseded");
  });
  it("rencana bertanda tangan tidak dapat diubah", async () => {
    const a = tenant(env.db, A);
    const [cp] = await a.insert(carePlans, { consultationId, patientId: (await a.select(patients))[0]!.id, status: "signed", content: { a: 1 }, signedAt: new Date(), signatureHash: "h" }).returning();
    expect(await failMsg(a.update(carePlans, { content: { a: 2 } }, eq(carePlans.id, cp!.id)))).toMatch(/ditandatangani/);
    // draf tetap bebas diubah
    const [d] = await a.insert(carePlans, { consultationId, patientId: cp!.patientId, content: {} }).returning();
    await a.update(carePlans, { content: { b: 1 } }, eq(carePlans.id, d!.id));
  });
  it("audit log append-only (pemilik pun tidak bisa ubah/hapus)", async () => {
    const a = tenant(env.db, A);
    await auditInsert(a, { actorType: "system", actorId: null, entity: "x", entityId: crypto.randomUUID(), action: "x.create" });
    expect(await failMsg(env.db.update(auditLogs).set({ action: "palsu" }))).toMatch(/append-only/);
    let err: unknown;
    await env.db.delete(auditLogs).catch((e) => (err = e));
    expect(guardMessage(err)).toBe("Audit log bersifat append-only.");
  });
});

describe("atomisitas tanpa transaksi interaktif", () => {
  it("batch: satu pernyataan gagal → semua batal", async () => {
    const a = tenant(env.db, A);
    const before = (await a.select(patients)).length;
    await expect(a.batch([a.insert(patients, { email: "batch1@a.test" }), a.insert(patients, { email: "batch1@a.test" })])).rejects.toThrow();
    expect((await a.select(patients)).length).toBe(before);
  });
  it("kuota voucher: penambahan bersyarat tidak pernah melampaui kuota walau serentak", async () => {
    const a = tenant(env.db, A);
    const [v] = await a.insert(vouchers, { code: "KUOTA-2", maxUses: 2 }).returning();
    const take = () => a.update(vouchers, { usedCount: sql`${vouchers.usedCount} + 1` as never }, sql`${vouchers.id} = ${v!.id} AND (${vouchers.maxUses} IS NULL OR ${vouchers.usedCount} < ${vouchers.maxUses})`).returning();
    const results = await Promise.all(Array.from({ length: 5 }, take));
    expect(results.filter((r) => r.length === 1)).toHaveLength(2);
    expect((await a.select(vouchers, eq(vouchers.id, v!.id)))[0]!.usedCount).toBe(2);
  });
  it("kontak: email & telepon unik per klinik (indeks parsial), boleh sama di klinik lain", async () => {
    const a = tenant(env.db, A);
    const b = tenant(env.db, B);
    await a.insert(contacts, { phone: "6281200000001", tags: ["x"] });
    let dup: unknown;
    await a.insert(contacts, { phone: "6281200000001" }).catch((e) => (dup = e));
    expect(isUniqueViolation(dup)).toBe(true);
    await b.insert(contacts, { phone: "6281200000001" });
    await a.insert(contacts, { name: "tanpa telp" });
    await a.insert(contacts, { name: "tanpa telp 2" });
  });
});

describe("seed D1", () => {
  it("klinik demo, staf, program, voucher, 3 cabang DrMetz; idempoten", async () => {
    const { seed } = await import("./seed");
    const { clinicBranches } = await import("./schema");
    const fresh = await createTestD1();
    try {
      const r = await seed(fresh.db);
      await seed(fresh.db);
      const t = tenant(fresh.db, r.drmetz);
      expect((await t.select(clinicBranches)).map((b) => b.address).sort()).toEqual(["Bhayangkara", "Cibadak", "DrMetz & Go"]);
      expect(await t.select(programs)).toHaveLength(3);
      expect(await t.select(staff)).toHaveLength(2);
      expect((await t.select(vouchers))[0]!.code).toBe("COBA-AEVIA");
    } finally {
      await fresh.close();
    }
  });
});
