import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql, type SQL } from "drizzle-orm";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";
import { assertTenantQuery } from "./tenant";

/** Bagian binding D1 Cloudflare yang dipakai (ditulis sendiri agar paket ini tidak butuh tipe Workers). */
export interface D1Like {
  prepare(query: string): unknown;
  batch(statements: unknown[]): Promise<unknown>;
  exec(query: string): Promise<unknown>;
}

export type DrizzleDb = DrizzleD1Database<typeof schema>;
/**
 * D1 tidak mendukung transaksi interaktif (BEGIN/COMMIT). `Tx` adalah koneksi biasa; penulisan yang harus atomik
 * memakai `tx.batch([...])` atau satu pernyataan bersyarat (UPDATE … WHERE … RETURNING).
 */
export type Tx = DrizzleDb;

export interface Db {
  /** Koneksi tanpa penjaga klinik: migrasi, seed, lookup publik (brand, domain), admin platform. */
  db: DrizzleDb;
  /** Operasi lintas-klinik yang sah (admin platform, kredensial integrasi). Tanpa penjaga. */
  ownerTx<T>(clinicId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /**
   * Jalankan fn dengan koneksi BERPENJAGA klinik: setiap pernyataan yang menyentuh tabel ber-clinic_id wajib
   * menyaring/menulis clinic_id klinik ini; bila tidak, pernyataan ditolak sebelum dijalankan (pengganti RLS Postgres).
   */
  withTenant<T>(clinicId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Jalankan SQL mentah dan kembalikan barisnya. */
  rows<T = Record<string, unknown>>(q: SQL): Promise<T[]>;
  migrate(): Promise<void>;
  close(): Promise<void>;
  driver: "d1";
}

export interface CreateDbOptions {
  /** Binding D1 (Worker). Kosong → D1 lokal lewat Miniflare (dev/test). */
  d1?: D1Like;
  /** Folder data D1 lokal; undefined → di memori (test). */
  persistDir?: string;
}

const migrationsDir = () => fileURLToPath(new URL("../migrations-d1/", import.meta.url));

export function loadMigrations(): { name: string; sql: string }[] {
  const dir = migrationsDir();
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(dir + name, "utf8") }));
}

export function defaultD1Dir(): string {
  return process.env.D1_DIR ?? fileURLToPath(new URL("../../../.data/d1", import.meta.url));
}

/** Pecah berkas migrasi menjadi pernyataan (penanda drizzle-kit `--> statement-breakpoint`). */
export function splitStatements(text: string): string[] {
  return text
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.replace(/--[^\n]*/g, "").trim().length > 0);
}

export async function createDb(opts: CreateDbOptions = {}): Promise<Db> {
  let d1 = opts.d1;
  let dispose = async () => {};
  if (!d1) {
    // Miniflare = D1 yang sama dengan produksi (SQLite workerd), dijalankan di Node untuk dev/test.
    const { Miniflare } = await import("miniflare");
    const mf = new Miniflare({
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
      d1Databases: { DB: "aevia" },
      ...(opts.persistDir ? { d1Persist: opts.persistDir } : {}),
    });
    d1 = (await mf.getD1Database("DB")) as unknown as D1Like;
    dispose = () => mf.dispose();
  }
  const client = d1;
  const db = drizzle(client as never, { schema }) as DrizzleDb;

  const guarded = (clinicId: string) =>
    drizzle(client as never, { schema, logger: { logQuery: (q: string, params: unknown[]) => assertTenantQuery(clinicId, q, params) } }) as DrizzleDb;

  async function migrate() {
    await db.run(sql`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at integer NOT NULL)`);
    const done = await db.all<{ name: string }>(sql`SELECT name FROM _migrations`);
    const applied = new Set(done.map((r) => r.name));
    for (const m of loadMigrations()) {
      if (applied.has(m.name)) continue;
      for (const s of splitStatements(m.sql)) await db.run(sql.raw(s));
      await db.run(sql`INSERT INTO _migrations (name, applied_at) VALUES (${m.name}, ${Date.now()})`);
    }
  }

  return {
    db,
    driver: "d1",
    withTenant: (clinicId, fn) => fn(guarded(clinicId)),
    ownerTx: (_clinicId, fn) => fn(db),
    rows: (q) => db.all(q),
    migrate,
    close: dispose,
  };
}
