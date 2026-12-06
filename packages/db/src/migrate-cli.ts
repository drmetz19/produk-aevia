import { createDb, defaultD1Dir } from "./client";

/**
 * pnpm db:migrate — D1 LOKAL (folder .data/d1) untuk dev.
 * Produksi: `wrangler d1 migrations apply aevia --remote` dari apps/api (folder migrations-d1 yang sama).
 */
const d = await createDb({ persistDir: defaultD1Dir() });
try {
  await d.migrate();
  const applied = await d.rows<{ name: string }>((await import("drizzle-orm")).sql`SELECT name FROM _migrations ORDER BY name`);
  console.log(`Migrasi D1 lokal selesai. ${applied.length} migrasi tercatat; terakhir: ${applied.at(-1)?.name ?? "-"}.`);
} catch (e) {
  console.error("Migrasi gagal:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await d.close();
}
