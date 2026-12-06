import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, type Db } from "./client";
import { clinics, patients, programs } from "./schema";
import { seed } from "./seed";
import { TenantGuardError, assertTenantQuery, tenantTablesIn } from "./tenant";

let db: Db;
let a: string;
let b: string;

beforeAll(async () => {
  db = await createDb();
  await db.migrate();
  await seed(db);
  const rows = await db.db.select().from(clinics);
  a = rows.find((c) => c.slug === "drmetz")!.id;
  b = rows.find((c) => c.slug === "demo-partner")!.id;
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("migrasi D1", () => {
  it("idempoten dan tercatat", async () => {
    await db.migrate();
    const r = await db.rows<{ n: number }>(sql`SELECT count(*) AS n FROM _migrations`);
    expect(r[0]!.n).toBeGreaterThanOrEqual(1);
  });
  it("seed membuat dua klinik dan program milik masing-masing", async () => {
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    const progA = await db.withTenant(a, (tx) => tx.select().from(programs).where(eq(programs.clinicId, a)));
    expect(progA.length).toBeGreaterThan(0);
  });
});

describe("penjaga isolasi klinik (pengganti RLS)", () => {
  it("menolak query tabel klinik tanpa filter clinic_id", async () => {
    await expect(db.withTenant(a, (tx) => tx.select().from(programs))).rejects.toThrow(TenantGuardError);
  });
  it("menolak query yang menyaring clinic_id klinik lain", async () => {
    await expect(db.withTenant(a, (tx) => tx.select().from(programs).where(eq(programs.clinicId, b)))).rejects.toThrow(TenantGuardError);
  });
  it("menolak INSERT ke klinik lain", async () => {
    await expect(db.withTenant(a, (tx) => tx.insert(patients).values({ clinicId: b, email: "x@contoh.test" }))).rejects.toThrow(TenantGuardError);
    const leaked = await db.db.select().from(patients).where(eq(patients.email, "x@contoh.test"));
    expect(leaked).toHaveLength(0);
  });
  it("mengizinkan INSERT/SELECT klinik sendiri", async () => {
    await db.withTenant(a, (tx) => tx.insert(patients).values({ clinicId: a, email: "y@contoh.test" }));
    const r = await db.withTenant(a, (tx) => tx.select().from(patients).where(eq(patients.clinicId, a)));
    expect(r.map((p) => p.email)).toContain("y@contoh.test");
  });
  it("tabel non-klinik (clinics) bebas", async () => {
    const r = await db.withTenant(a, (tx) => tx.select().from(clinics));
    expect(r.length).toBe(2);
  });
  it("mendeteksi tabel dari FROM/JOIN/INTO/UPDATE", () => {
    expect(tenantTablesIn('select * from "patients" left join "consents" on 1')).toEqual(["patients", "consents"]);
    expect(tenantTablesIn('insert into "audit_logs" ("clinic_id") values (?)')).toEqual(["audit_logs"]);
    expect(() => assertTenantQuery(a, 'update "contacts" set "name" = ? where "id" = ?', ["n", "1"])).toThrow(TenantGuardError);
  });
});

describe("trigger kekekalan", () => {
  it("audit log tidak bisa diubah", async () => {
    await db.db.run(sql`INSERT INTO audit_logs (id, clinic_id, actor_type, entity, entity_id, action, at) VALUES ('t1', ${a}, 'system', 'x', 'x', 'test', ${Date.now()})`);
    const err = await db.db.run(sql`UPDATE audit_logs SET action = 'ubah' WHERE id = 't1'`).catch((e: Error & { cause?: unknown }) => e);
    expect(String((err as { cause?: unknown }).cause ?? err)).toMatch(/tidak dapat diubah/);
  });
});
