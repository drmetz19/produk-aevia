/** Miniflare hanya untuk dev/test di Node; di Worker database selalu binding D1, jadi modul ini tidak pernah dipanggil. */
export class Miniflare {
  constructor() {
    throw new Error("Miniflare tidak tersedia di Worker. Pakai binding D1 (env.DB).");
  }
}
