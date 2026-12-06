/** Pesan galat asli dari D1/SQLite (Drizzle membungkusnya sebagai "Failed query: …" dengan `cause`). */
export function dbErrorMessage(e: unknown): string {
  const parts: string[] = [];
  for (let x = e as { message?: string; cause?: unknown } | undefined, i = 0; x && i < 5; x = x.cause as typeof x, i++) if (x.message) parts.push(x.message);
  return parts.join(" | ");
}
/** Pelanggaran UNIQUE (padanan kode Postgres 23505). */
export const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(dbErrorMessage(e));
/** Penolakan trigger penjaga (RAISE(ABORT, …)) → pesan Bahasa Indonesia untuk pengguna, atau null. */
export function guardMessage(e: unknown): string | null {
  const m = dbErrorMessage(e).match(/(Resep yang sudah[^|]*?versi baru\.|Rencana yang sudah[^|]*?versi baru\.|[A-Z][^|:]*? bersifat append-only\.)/);
  return m ? m[1]! : null;
}
