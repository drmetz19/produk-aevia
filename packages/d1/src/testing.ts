import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { applyMigrations } from "./migrate";
import { createD1Db } from "./tenant";

const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
export const migrationFiles = () => readdirSync(dir).filter((f) => f.endsWith(".sql")).map((name) => ({ name, sql: readFileSync(dir + name, "utf8") }));

/** D1 sungguhan (workerd lokal, in-memory) + migrasi. Untuk tes. */
export async function createTestD1() {
  const mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response('ok') } }", d1Databases: { DB: crypto.randomUUID() }, d1Persist: false });
  const binding = await mf.getD1Database("DB");
  await applyMigrations(binding, migrationFiles());
  return { mf, binding, db: createD1Db(binding), close: () => mf.dispose() };
}
