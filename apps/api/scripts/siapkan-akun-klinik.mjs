#!/usr/bin/env node
/**
 * Siapkan admin super (admin platform) + empat klinik terpisah, masing-masing dengan admin klinik,
 * lengkap dengan password acak. Password dibuat di mesin yang menjalankan skrip, tidak dikirim ke mana pun,
 * hanya dicetak ke layar dan disimpan ke berkas ber-izin 600.
 *
 * Isi yang ditulis sama dengan yang dibuat console (admin.createClinic + setPasswordWithToken):
 * clinics, staff (clinic_admin), clinic_settings.skin_parameters, audit_logs clinic.create, staff_credentials (scrypt).
 * Klinik atau email yang sudah ada dilewati (tidak ditimpa), kecuali password admin super yang selalu dibuat baru.
 *
 * Jalankan dari folder apps/api (wrangler sudah login):
 *   node scripts/siapkan-akun-klinik.mjs --email admin@contoh.id --remote
 * Satu password yang Anda ketik sendiri untuk semua akun (tidak tampil di layar):
 *   node scripts/siapkan-akun-klinik.mjs --email admin@contoh.id --remote --satu-password
 * Uji di D1 lokal dulu:
 *   node scripts/siapkan-akun-klinik.mjs --email admin@contoh.id --local [--persist-to <folder>]
 */
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, scrypt as scryptCb } from "node:crypto";
import { appendFileSync, chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
// Disalin dari packages/core (clinical.ts DEFAULT_SKIN_PARAMETERS, auth.ts PASSWORD_MIN) agar skrip jalan
// tanpa pnpm install. Test apps/api/src/scripts-siapkan-akun.test.ts memastikan nilainya tetap sama.
export const PASSWORD_MIN = 10;
export const DEFAULT_SKIN_PARAMETERS = [{"key": "melasma_hiperpigmentasi", "label": "Melasma & hiperpigmentasi"}, {"key": "eritema_vaskular", "label": "Eritema vaskular"}, {"key": "komedo_porfirin", "label": "Komedo & porfirin"}, {"key": "tewl_dehidrasi", "label": "TEWL & dehidrasi"}, {"key": "tekstur_pori", "label": "Tekstur & pori"}, {"key": "skor_keseluruhan", "label": "Skor kulit keseluruhan"}];

// Klinik yang dibuat: entitas usaha terpisah (data, staf, dan halaman /c/<slug> masing-masing).
const CLINICS = [
  { slug: "drmetz", name: "DRMETZ Clinic Sukabumi", tag: "drmetz" },
  { slug: "drmetz-jakarta", name: "DRMETZ Clinic Jakarta", tag: "drmetz-jakarta" },
  { slug: "sukhmaraga", name: "Sukhmaraga", tag: "sukhmaraga" },
  { slug: "aging-gracefully", name: "Aging Gracefully", tag: "aging-gracefully" },
];

// Sama persis dengan apps/api/src/modules/auth/password.ts (hashPassword).
const N = 131072, R = 8, P = 1, KEYLEN = 32, MAXMEM = 256 * 1024 * 1024;
const scrypt = promisify(scryptCb);
async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}
/** 16 karakter acak tanpa huruf yang mirip (0/O, 1/l/I). */
function newPassword() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const b = randomBytes(16);
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}

/** Baca teks tanpa menampilkannya di layar (mode mentah terminal). */
function askHidden(label) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(label);
    if (!stdin.isTTY) { console.error("\nJalankan dari terminal agar password bisa diketik."); process.exit(1); }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let v = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(v);
        }
        if (ch === "\u0003") { stdin.setRawMode(false); process.stdout.write("\n"); process.exit(130); }
        if (ch === "\u007f" || ch === "\b") { v = v.slice(0, -1); continue; }
        v += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const email = (arg("--email") ?? "").trim().toLowerCase();
const remote = args.includes("--remote");
const local = args.includes("--local");
const persistTo = arg("--persist-to");
const samePassword = args.includes("--satu-password");
if (!/^[^\s@+]+@[^\s@]+\.[^\s@]+$/.test(email) || remote === local) {
  console.error("Pakai: node scripts/siapkan-akun-klinik.mjs --email <email-admin-super> (--remote | --local [--persist-to <folder>])");
  console.error("Email tanpa tanda + (alamat admin klinik dibentuk dari email ini: nama+drmetz@domain).");
  process.exit(1);
}
const [user, domain] = email.split("@");
let shared = null;
if (samePassword) {
  // Satu password untuk semua akun, diketik pemilik (tidak tampil, tidak masuk riwayat shell). Aturan sama dengan aplikasi.
  shared = process.env.AEVIA_PASSWORD_UJI ?? (await askHidden(`Password untuk semua akun (minimal ${PASSWORD_MIN} karakter): `));
  const again = process.env.AEVIA_PASSWORD_UJI ?? (await askHidden("Ulangi password: "));
  if (shared !== again) { console.error("Password tidak sama. Tidak ada yang diubah."); process.exit(1); }
  if (shared.length < PASSWORD_MIN) { console.error(`Password minimal ${PASSWORD_MIN} karakter (aturan aplikasi). Tidak ada yang diubah.`); process.exit(1); }
  if (shared.trim().toLowerCase() === email) { console.error("Password tidak boleh sama dengan email. Tidak ada yang diubah."); process.exit(1); }
}
const pick = () => shared ?? newPassword();
const where = remote ? ["--remote"] : ["--local", ...(persistTo ? ["--persist-to", persistTo] : [])];

function d1(sqlOrFile, isFile = false) {
  const out = execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "aevia", ...where, "--json", isFile ? "--file" : "--command", sqlOrFile],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  // --remote --file mencetak baris kemajuan ("├ Checking if file needs uploading", …) sebelum JSON: ambil mulai "[" pertama di awal baris.
  const start = out.search(/^\[/m);
  if (start < 0) throw new Error("Keluaran wrangler tidak berisi JSON:\n" + out);
  return JSON.parse(out.slice(start));
}
const rows = (sql) => d1(sql)[0]?.results ?? [];
const q = (v) => (v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`);

console.log(`Target: D1 aevia ${remote ? "PRODUKSI (--remote)" : "lokal"}`);

// 1. Keadaan sekarang (hanya baca).
const slugs = new Set(rows("SELECT slug FROM clinics").map((r) => r.slug));
const staffEmails = new Set(rows("SELECT email FROM staff").map((r) => r.email.toLowerCase()));
const existingAdmin = rows(`SELECT id FROM platform_admins WHERE lower(email) = ${q(email)}`)[0];
if (staffEmails.has(email)) {
  console.error(`Email ${email} sudah dipakai staf klinik, jadi tidak bisa menjadi admin super. Pakai email lain.`);
  process.exit(1);
}

const now = Date.now();
const sql = [];
const accounts = [];

// 2. Admin super + password baru.
const adminId = existingAdmin?.id ?? randomUUID();
if (!existingAdmin) sql.push(`INSERT INTO platform_admins (id, email, name, created_at) VALUES (${q(adminId)}, ${q(email)}, 'Admin AEVIA', ${now});`);
const adminPw = pick();
sql.push(
  `INSERT INTO staff_credentials (email, password_hash, failed_attempts, locked_until, updated_at) VALUES (${q(email)}, ${q(await hashPassword(adminPw))}, 0, NULL, ${now})` +
    ` ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, failed_attempts = 0, locked_until = NULL, updated_at = excluded.updated_at;`,
);
accounts.push({ peran: "Admin super (semua klinik)", email, password: adminPw });

// 3. Empat klinik + admin klinik masing-masing.
const skipped = [];
for (const c of CLINICS) {
  if (slugs.has(c.slug)) { skipped.push(`klinik /c/${c.slug} sudah ada`); continue; }
  const adminEmail = `${user}+${c.tag}@${domain}`;
  if (staffEmails.has(adminEmail)) { skipped.push(`email ${adminEmail} sudah dipakai`); continue; }
  const clinicId = randomUUID(), staffId = randomUUID(), pw = pick();
  const adminName = `Admin ${c.name}`;
  sql.push(
    `INSERT INTO clinics (id, slug, name, brand_mode, colors, created_at) VALUES (${q(clinicId)}, ${q(c.slug)}, ${q(c.name)}, 'cobrand', '{}', ${now});`,
    `INSERT INTO staff (id, clinic_id, email, name, role, active, created_at) VALUES (${q(staffId)}, ${q(clinicId)}, ${q(adminEmail)}, ${q(adminName)}, 'clinic_admin', 1, ${now});`,
    `INSERT INTO clinic_settings (id, clinic_id, key, value, created_at) VALUES (${q(randomUUID())}, ${q(clinicId)}, 'skin_parameters', ${q(JSON.stringify(DEFAULT_SKIN_PARAMETERS))}, ${now});`,
    `INSERT INTO audit_logs (id, clinic_id, actor_type, actor_id, entity, entity_id, action, before, after, at) VALUES (${q(randomUUID())}, ${q(clinicId)}, 'staff', ${q(adminId)}, 'clinic', ${q(clinicId)}, 'clinic.create', NULL, ${q(JSON.stringify({ slug: c.slug, name: c.name, brand_mode: "cobrand", first_admin: { id: staffId, email: adminEmail }, via: "scripts/siapkan-akun-klinik.mjs" }))}, ${now});`,
    `INSERT INTO staff_credentials (email, password_hash, failed_attempts, locked_until, updated_at) VALUES (${q(adminEmail)}, ${q(await hashPassword(pw))}, 0, NULL, ${now});`,
  );
  accounts.push({ peran: `Admin klinik ${c.name} (/c/${c.slug})`, email: adminEmail, password: pw });
}

// 4. Tulis sekaligus (satu berkas, satu eksekusi).
const dir = mkdtempSync(join(tmpdir(), "aevia-akun-"));
const file = join(dir, "siapkan.sql");
writeFileSync(file, sql.join("\n") + "\n", { mode: 0o600 });
d1(file, true);

// 5. Periksa hasil (hanya baca).
const check = rows(
  `SELECT c.slug, c.name, s.email FROM clinics c JOIN staff s ON s.clinic_id = c.id AND s.role = 'clinic_admin' WHERE c.slug IN (${CLINICS.map((c) => q(c.slug)).join(", ")}) ORDER BY c.slug, s.email`,
);
const creds = rows(`SELECT count(*) AS n FROM staff_credentials WHERE email IN (${accounts.map((a) => q(a.email)).join(", ")})`)[0]?.n;

const text = [
  `Akun AEVIA (${new Date().toISOString()}, D1 ${remote ? "produksi" : "lokal"})`,
  `Masuk di https://console.aevia.biz.id/masuk dengan email + password.`,
  "",
  ...accounts.map((a) => `${a.peran}\n  email   : ${a.email}\n  password: ${a.password}\n`),
].join("\n");
const out = join(homedir(), `aevia-akun-${remote ? "produksi" : "lokal"}.txt`);
// Ditambahkan, bukan ditimpa: menjalankan ulang tidak menghapus password dari jalankan sebelumnya.
appendFileSync(out, text + "\n", { mode: 0o600 });
chmodSync(out, 0o600);

console.log("\n" + text);
if (skipped.length) console.log("Dilewati (tidak diubah): " + skipped.join("; "));
console.log("Semua klinik di database: " + rows("SELECT slug FROM clinics ORDER BY slug").map((r) => r.slug).join(", "));
console.log("Klinik dan admin di database:");
for (const r of check) console.log(`  /c/${r.slug}  ${r.name}  ${r.email}`);
console.log(`Password tersimpan: ${creds}/${accounts.length}. Salinan akun ditambahkan ke ${out} (hanya bisa dibaca Anda; bila dijalankan ulang, pakai catatan paling bawah).`);
console.log("Jangan kirim password ini ke siapa pun, termasuk ke chat. Ganti lewat 'Lupa password' bila perlu.");
