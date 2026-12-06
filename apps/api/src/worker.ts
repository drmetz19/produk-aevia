import { AsyncLocalStorage } from "node:async_hooks";
import { createDb, type Db } from "@aevia/db";
import type { Kernel } from "./http/kernel";
import { buildApp } from "./app";
import { resolveSecret } from "./modules/auth/tokens";
import { createR2Storage, type R2BucketLike } from "./storage";

/**
 * Entry Cloudflare Workers untuk seluruh API.
 *
 * - Database: Neon lewat Hyperdrive (driver pg). Workers melarang objek I/O dipakai lintas request, jadi koneksi dibuat
 *   per request dan app memakai `scopedDb` yang meneruskan ke koneksi request yang sedang berjalan (AsyncLocalStorage).
 * - Foto: bucket R2 privat (binding PHOTOS); URL bertanda tangan menunjuk ke /v1/files/:id di API ini.
 * - Cron Triggers: memanggil /v1/internal/dispatch (webhook keluar + tarik BeautyCode) dengan CRON_SECRET.
 * Migrasi TIDAK dijalankan di sini (jalankan terpisah terhadap koneksi langsung Neon).
 */
export interface Env {
  HYPERDRIVE: { connectionString: string };
  PHOTOS?: R2BucketLike;
  JWT_SECRET?: string;
  CRON_SECRET?: string;
  [key: string]: unknown;
}

interface ExecutionContext {
  waitUntil(p: Promise<unknown>): void;
}

const store = new AsyncLocalStorage<Db>();

function current(): Db {
  const d = store.getStore();
  if (!d) throw new Error("Tidak ada koneksi database untuk request ini.");
  return d;
}

/** Db yang selalu meneruskan ke koneksi milik request aktif. */
export const scopedDb: Db = {
  get db() {
    return current().db;
  },
  ownerTx: (clinicId, fn) => current().ownerTx(clinicId, fn),
  withTenant: (clinicId, fn) => current().withTenant(clinicId, fn),
  migrate: () => current().migrate(),
  close: async () => {},
  driver: "pg",
};

/** Salin binding string (vars/secrets) ke process.env untuk kode yang membacanya dari sana. */
function syncEnv(env: Env) {
  for (const [k, v] of Object.entries(env)) if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
}

let ready: Promise<Kernel> | null = null;
function app(env: Env): Promise<Kernel> {
  ready ??= (async () => {
    syncEnv(env);
    const storage = env.PHOTOS ? createR2Storage({ bucket: env.PHOTOS, secret: resolveSecret(env.JWT_SECRET) }) : undefined;
    const a = await buildApp({ db: scopedDb, storage, docsUi: false });
    await a.ready();
    return a;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

async function withRequestDb<T>(env: Env, ctx: ExecutionContext, fn: () => Promise<T>): Promise<T> {
  const db = await createDb({ url: env.HYPERDRIVE.connectionString });
  try {
    return await store.run(db, fn);
  } finally {
    ctx.waitUntil(db.close().catch(() => {}));
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return withRequestDb(env, ctx, async () => (await app(env)).fetch(request));
  },

  async scheduled(_event: unknown, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.CRON_SECRET) throw new Error("CRON_SECRET belum diisi: dispatcher terjadwal tidak dijalankan.");
    const res = await withRequestDb(env, ctx, async () =>
      (await app(env)).inject({ method: "POST", url: "/v1/internal/dispatch", headers: { authorization: `Bearer ${env.CRON_SECRET}` } }),
    );
    if (res.statusCode >= 400) throw new Error(`Dispatcher gagal: ${res.statusCode} ${res.body.slice(0, 200)}`);
  },
};
