import { createDb, defaultD1Dir } from "./client";
import { seed } from "./seed";

/** pnpm db:seed — data demo ke D1 LOKAL. Jangan dipakai di produksi. */
const d = await createDb({ persistDir: defaultD1Dir() });
await d.migrate();
await seed(d);
console.log("Seed selesai (D1 lokal).");
await d.close();
