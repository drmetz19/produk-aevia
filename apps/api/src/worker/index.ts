import { AsyncLocalStorage } from "node:async_hooks";
import { httpServerHandler } from "cloudflare:node";
import { createDb, type Db } from "@aevia/db";
import { buildApp } from "../app";
import { resolveSecret } from "../modules/auth/tokens";
import { createR2Storage, type R2BucketLike } from "../storage";

/**
 * Cloudflare Worker untuk seluruh API (pengganti Vercel Function).
 * - Fastify berjalan sebagai server node:http di dalam Worker (httpServerHandler dari cloudflare:node).
 * - Postgres lewat Hyperdrive (binding HYPERDRIVE). Workers melarang memakai koneksi lintas permintaan, jadi setiap
 *   permintaan membuka Db sendiri (Hyperdrive yang menampung koneksinya), dititipkan lewat AsyncLocalStorage.
 * - Foto & aset merek di R2 (binding FILES), dilayani lewat URL bertanda tangan API seperti driver lokal.
 * - Cron Trigger tiap menit menggantikan Vercel Cron untuk dispatcher webhook + tarik Beauty Code.
 * Variabel & secret Worker (JWT_SECRET, ENCRYPTION_KEY, CRON_SECRET, Mailketing, ANTHROPIC_API_KEY, CONSOLE_URL, …)
 * terbaca sebagai process.env (flag nodejs_compat_populate_process_env).
 */
export interface Env {
  /** Hyperdrive (disarankan). Tanpa binding ini, dipakai secret DATABASE_URL (mis. endpoint -pooler Neon). */
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
  FILES: R2BucketLike;
  CRON_SECRET?: string;
}
interface ExecCtx {
  waitUntil(p: Promise<unknown>): void;
}

const current = new AsyncLocalStorage<{ db: Db; env: Env }>();
const cur = () => {
  const s = current.getStore();
  if (!s) throw new Error("Db dipakai di luar permintaan.");
  return s;
};

/** Db yang meneruskan setiap panggilan ke koneksi milik permintaan yang sedang berjalan. */
const requestDb: Db = {
  get db() {
    return cur().db.db;
  },
  get driver() {
    return cur().db.driver;
  },
  withTenant: (clinicId, fn) => cur().db.withTenant(clinicId, fn),
  ownerTx: (clinicId, fn) => cur().db.ownerTx(clinicId, fn),
  migrate: () => Promise.reject(new Error("Migrasi tidak dijalankan dari Worker. Jalankan pnpm db:migrate.")),
  close: async () => {},
};

/** R2 binding baru tersedia per permintaan (env), jadi bucket juga diteruskan lewat konteks permintaan. */
const requestBucket: R2BucketLike = {
  put: (k, v, o) => cur().env.FILES.put(k, v, o),
  get: (k) => cur().env.FILES.get(k),
  delete: (k) => cur().env.FILES.delete(k),
};

const PORT = 8080;
const app = await buildApp({
  db: requestDb,
  swaggerUi: false,
  pluginTimeout: 0,
  startupDataMigration: false,
  storage: createR2Storage({ bucket: requestBucket, secret: resolveSecret() }),
});
await app.listen({ port: PORT, host: "0.0.0.0" });
const handler = httpServerHandler({ port: PORT });

async function withDb<T>(env: Env, ctx: ExecCtx, fn: () => Promise<T>): Promise<T> {
  const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Isi binding HYPERDRIVE atau secret DATABASE_URL.");
  const db = await createDb({ url });
  try {
    return await current.run({ db, env }, fn);
  } finally {
    ctx.waitUntil(db.close().catch(() => {}));
  }
}

export default {
  fetch(request: Request, env: Env, ctx: ExecCtx): Promise<Response> {
    return withDb(env, ctx, () => handler.fetch(request, env, ctx));
  },

  async scheduled(_event: unknown, env: Env, ctx: ExecCtx): Promise<void> {
    const secret = env.CRON_SECRET ?? process.env.CRON_SECRET;
    if (!secret) return;
    await withDb(env, ctx, () => handler.fetch(new Request("http://localhost/v1/internal/dispatch", { method: "POST", headers: { authorization: `Bearer ${secret}` } }), env, ctx)).then((r) => r.text());
  },
};
