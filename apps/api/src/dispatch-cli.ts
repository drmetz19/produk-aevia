import { createDb, defaultD1Dir } from "@aevia/db";
import { resolveEncryptionKey } from "./modules/integrations/crypto";
import { dispatchOnce } from "./modules/integrations/dispatcher";

/** pnpm --filter @aevia/api dispatch [--watch] — kirim webhook yang jatuh tempo di D1 lokal (satu putaran, atau tiap 5 detik). Produksi: Cron Trigger Worker. */
const db = await createDb({ persistDir: defaultD1Dir() });
await db.migrate();
const encryptionKey = resolveEncryptionKey();
const watch = process.argv.includes("--watch");
do {
  const r = await dispatchOnce({ db, now: () => new Date(), encryptionKey });
  console.log(`[dispatch] ${new Date().toISOString()} ${JSON.stringify(r)}`);
  if (watch) await new Promise((res) => setTimeout(res, 5000));
} while (watch);
await db.close();
