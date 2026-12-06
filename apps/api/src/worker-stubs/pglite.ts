// Pengganti @electric-sql/pglite di bundel Cloudflare Workers: PGlite hanya untuk dev/test lokal.
export const types = {};
export class PGlite {
  constructor() {
    throw new Error("PGlite tidak tersedia di Workers: koneksi database lewat binding HYPERDRIVE.");
  }
}
