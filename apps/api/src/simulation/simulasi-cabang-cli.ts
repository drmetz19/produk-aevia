/**
 * Simulasi uji cabang (DrMetz Bhayangkara, Cibadak, DrMetz & Go) di database sementara (D1 lokal di memori).
 * Aman: tidak menyentuh database produksi. Jalankan: pnpm --filter @aevia/api simulasi:cabang [jumlah-per-cabang]
 */
import { createDb, seed } from "@aevia/db";
import { buildApp } from "../app";
import { runBranchSimulation } from "./branches";

const SECRET = "simulasi-secret-simulasi-secret-123456";
const codes = new Map<string, string>();
const db = await createDb();
await db.migrate();
await seed(db);
const app = await buildApp({ db, jwtSecret: SECRET, anthropicApiKey: "", otpSender: { send: async (m) => void (m.code && codes.set(m.email, m.code)) } });
const email = "admin@drmetz.test";
await app.inject({ method: "POST", url: "/v1/staff/auth/otp", payload: { email } });
const token = (await app.inject({ method: "POST", url: "/v1/staff/auth/verify", payload: { email, code: codes.get(email) } })).json().token as string;

const per = Number(process.argv[2] ?? 5);
const t0 = Date.now();
const r = await runBranchSimulation(app, { clinic: "drmetz", staffToken: token, perBranch: per });
console.log(`\nSimulasi Form Cepat — DrMetz (${per} pendaftar per cabang, ${Date.now() - t0} ms)\n`);
console.table(r.perBranch.map((b) => ({ Cabang: b.name, Total: b.total, "Belum dihubungi": b.new })));
console.log(`Terkirim: ${r.submitted} · ditindaklanjuti staf: ${r.followedUp} · kontak CRM: ${r.crmContacts} (pendaftaran ganda digabung: ${r.duplicatesMerged})`);
console.log("Ditolak dengan benar:");
for (const x of r.rejected) console.log(`  - ${x.reason} → HTTP ${x.status}`);
await app.close();
await db.close();
