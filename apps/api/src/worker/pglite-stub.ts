/** Pengganti @electric-sql/pglite di bundel Worker: produksi selalu memakai Postgres (Hyperdrive), PGlite hanya untuk dev/test. */
export class PGlite {
  constructor() {
    throw new Error("PGlite tidak tersedia di Cloudflare Workers. Isi binding HYPERDRIVE.");
  }
}
/** drizzle-orm/pglite hanya membaca konstanta OID ini saat memetakan tipe; tidak pernah dipanggil tanpa PGlite. */
export const types = { TIMESTAMP: 1114, TIMESTAMPTZ: 1184, INTERVAL: 1186, DATE: 1082 } as const;
export default { PGlite, types };
