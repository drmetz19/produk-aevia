import { QUICK_SERVICES, PREFERRED_TIMES, type QuickRegistrationInput } from "@aevia/core";
import type { buildApp } from "../app";

type App = Awaited<ReturnType<typeof buildApp>>;

export interface BranchSimulationResult {
  submitted: number;
  rejected: { reason: string; status: number }[];
  perBranch: { branch: string; name: string; total: number; new: number }[];
  followedUp: number;
  crmContacts: number;
  duplicatesMerged: number;
}

const NAMES = ["Siti Rahma", "Dewi Lestari", "Andi Pratama", "Rina Marlina", "Budi Santoso", "Nur Aisyah", "Yuli Anggraini", "Fajar Nugraha", "Intan Permata", "Rudi Hartono", "Maya Sari", "Agus Setiawan"];

/** Data deterministik (tanpa Math.random) agar hasil simulasi bisa dibandingkan antar-run. */
function fakeForm(i: number, branch: string): QuickRegistrationInput {
  return {
    branch,
    name: `${NAMES[i % NAMES.length]} (SIMULASI)`,
    phone: `0812${String(70000000 + i * 7919).slice(0, 8)}`,
    service: QUICK_SERVICES[i % QUICK_SERVICES.length]!,
    complaint: i % 3 === 0 ? "Ingin konsultasi flek dan kulit kusam." : undefined,
    preferred_date: `2026-12-${String(8 + (i % 14)).padStart(2, "0")}`,
    preferred_time: PREFERRED_TIMES[i % PREFERRED_TIMES.length],
    consent_contact: true,
    source: i % 2 === 0 ? "qr" : "form",
    utm: i % 4 === 0 ? { utm_source: "instagram", utm_campaign: "simulasi-cabang" } : undefined,
  };
}

/**
 * Simulasi uji Form Cepat untuk semua cabang klinik:
 *  1. pasien mengisi form di tiap cabang (sebagian lewat QR di lokasi),
 *  2. satu pasien mendaftar dua kali (nomor sama) → digabung ke satu kontak CRM,
 *  3. isian salah (nomor, cabang, tanpa persetujuan, honeypot bot) ditolak,
 *  4. staf melihat daftar per cabang lalu menindaklanjuti (status "Sudah dihubungi" → lead CRM maju ke contacted).
 */
export async function runBranchSimulation(app: App, o: { clinic: string; staffToken: string; perBranch?: number }): Promise<BranchSimulationResult> {
  const per = o.perBranch ?? 5;
  const auth = { authorization: `Bearer ${o.staffToken}` };
  const branches = (await app.inject({ method: "GET", url: `/v1/clinics/${o.clinic}/branches` })).json().branches as { slug: string; name: string }[];
  if (!branches.length) throw new Error(`Klinik ${o.clinic} belum punya cabang aktif.`);

  let submitted = 0;
  let i = 0;
  const ids: string[] = [];
  for (const b of branches) {
    for (let k = 0; k < per; k++, i++) {
      const r = await app.inject({ method: "POST", url: `/v1/clinics/${o.clinic}/quick-registrations`, payload: fakeForm(i, b.slug), remoteAddress: `10.0.${i % 250}.1` });
      if (r.statusCode !== 201) throw new Error(`Kiriman ${i} ke ${b.slug} gagal: ${r.statusCode} ${r.body}`);
      ids.push(r.json().id);
      submitted++;
    }
  }
  // pasien yang sama daftar lagi di cabang lain (format nomor berbeda) → kontak CRM tetap satu
  const again = { ...fakeForm(0, branches[branches.length - 1]!.slug), phone: `+62 ${fakeForm(0, "x").phone.slice(1)}` };
  const dup = await app.inject({ method: "POST", url: `/v1/clinics/${o.clinic}/quick-registrations`, payload: again, remoteAddress: "10.1.0.1" });
  if (dup.statusCode !== 201) throw new Error(`Kiriman ulang gagal: ${dup.statusCode} ${dup.body}`);
  submitted++;

  const bad: [string, object][] = [
    ["nomor WA salah", { ...fakeForm(99, branches[0]!.slug), phone: "12" }],
    ["cabang tidak ada", { ...fakeForm(98, "cabang-fiktif") }],
    ["tanpa persetujuan dihubungi", { ...fakeForm(97, branches[0]!.slug), consent_contact: false }],
    ["bot (honeypot terisi)", { ...fakeForm(96, branches[0]!.slug), website: "http://spam" }],
  ];
  const rejected: BranchSimulationResult["rejected"] = [];
  for (const [reason, payload] of bad) {
    const r = await app.inject({ method: "POST", url: `/v1/clinics/${o.clinic}/quick-registrations`, payload, remoteAddress: "10.2.0.1" });
    if (r.statusCode < 400) throw new Error(`Isian "${reason}" seharusnya ditolak, malah ${r.statusCode}`);
    rejected.push({ reason, status: r.statusCode });
  }

  // staf menindaklanjuti setengah pendaftaran pertama tiap cabang
  let followedUp = 0;
  for (const id of ids.filter((_, n) => n % 2 === 0)) {
    const r = await app.inject({ method: "PATCH", url: `/v1/staff/quick-registrations/${id}`, headers: auth, payload: { status: "contacted", staff_note: "Dihubungi via WA (simulasi)" } });
    if (r.statusCode !== 200) throw new Error(`Tindak lanjut ${id} gagal: ${r.statusCode} ${r.body}`);
    followedUp++;
  }

  const list = (await app.inject({ method: "GET", url: "/v1/staff/quick-registrations?limit=200", headers: auth })).json() as {
    items: { contact_id: string | null }[];
    summary: { branch_slug: string; branch_name: string; total: number; new: number }[];
  };
  const contactsSet = new Set(list.items.map((x) => x.contact_id).filter(Boolean));
  return {
    submitted,
    rejected,
    perBranch: list.summary.map((s) => ({ branch: s.branch_slug, name: s.branch_name, total: s.total, new: s.new })),
    followedUp,
    crmContacts: contactsSet.size,
    duplicatesMerged: list.items.length - contactsSet.size,
  };
}
