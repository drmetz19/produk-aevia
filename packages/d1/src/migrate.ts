/**
 * Pemecah & penerap migrasi untuk tes/dev lokal (Miniflare). Produksi memakai `wrangler d1 migrations apply`.
 * Pernyataan dipisah di `;` akhir baris, kecuali di dalam badan trigger (BEGIN … END;).
 */
export function splitStatements(sqlText: string): string[] {
  const out: string[] = [];
  let buf: string[] = [];
  let inTrigger = false;
  for (const raw of sqlText.split("\n")) {
    const line = raw.replace(/--.*$/, "");
    if (!line.trim() && !buf.length) continue;
    buf.push(line);
    if (/^\s*CREATE\s+TRIGGER/i.test(line)) inTrigger = true;
    const ends = inTrigger ? /^\s*END\s*;\s*$/i.test(line) : /;\s*$/.test(line);
    if (ends) {
      const stmt = buf.join("\n").trim();
      if (stmt) out.push(stmt);
      buf = [];
      inTrigger = false;
    }
  }
  if (buf.join("").trim()) out.push(buf.join("\n").trim());
  return out;
}

export async function applyMigrations(d1: D1Database, files: { name: string; sql: string }[]): Promise<void> {
  await d1.prepare("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();
  const done = new Set((await d1.prepare("SELECT name FROM _migrations").all<{ name: string }>()).results.map((r) => r.name));
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(f.name)) continue;
    const stmts = splitStatements(f.sql).map((s) => d1.prepare(s));
    stmts.push(d1.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").bind(f.name, Date.now()));
    await d1.batch(stmts);
  }
}
