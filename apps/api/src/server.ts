import { createDb, defaultD1Dir, seed } from "@aevia/db";
import { buildApp } from "./app";

// Dev lokal: D1 lewat Miniflare, disimpan di .data/d1 (atau D1_DIR). Produksi jalan di Worker (src/worker).
const db = await createDb({ persistDir: defaultD1Dir() });
await db.migrate();
await seed(db); // dev: selalu berisi klinik demo (seed aman diulang)

const app = await buildApp({ db });
const port = Number(process.env.PORT ?? 4000);
await app.listen({ port, host: "0.0.0.0" });
console.log(`AEVIA API siap di http://localhost:${port}`);
