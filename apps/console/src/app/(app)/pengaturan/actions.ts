"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { API_URL } from "@/lib/api";
import { STAFF_COOKIE } from "@/lib/cookie";

export interface SettingsState {
  ok?: string;
  /** Rahasia yang hanya tampil sekali (kunci API, rahasia klien, rahasia webhook). */
  secrets?: { label: string; value: string }[];
  error?: string;
  problems?: string[];
}
const GENERIC = "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.";

async function call(method: string, path: string, body?: unknown, raw?: { data: ArrayBuffer; type: string }) {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) redirect("/masuk?sesi=berakhir");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      cache: "no-store",
      headers: { authorization: `Bearer ${token}`, ...(raw ? { "content-type": raw.type } : body !== undefined ? { "content-type": "application/json" } : {}) },
      body: raw ? raw.data : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false as const, error: GENERIC, problems: undefined };
  }
  if (res.status === 401) redirect("/masuk?sesi=berakhir");
  if (res.ok) return { ok: true as const, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  const b = (await res.json().catch(() => ({}))) as { message?: string; details?: { problems?: string[] } };
  return { ok: false as const, error: b.message ?? GENERIC, problems: b.details?.problems };
}

function done(r: Awaited<ReturnType<typeof call>>, ok: string, path: string): SettingsState {
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath(path);
  return { ok };
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function saveBrand(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const domain = str(fd, "custom_domain");
  const r = await call("PUT", "/v1/staff/brand", {
    brand_mode: str(fd, "brand_mode"),
    colors: { primary: str(fd, "primary"), accent: str(fd, "accent"), background: str(fd, "background"), surface: str(fd, "surface") },
    font: str(fd, "font") || null,
    custom_domain: domain || null,
  });
  return done(r, "Pengaturan merek tersimpan.", "/pengaturan/brand");
}

async function fileOf(fd: FormData, k: string) {
  const f = fd.get(k);
  if (!(f instanceof File) || f.size === 0) return null;
  return { data: await f.arrayBuffer(), type: f.type || "application/octet-stream" };
}

export async function uploadLogo(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const f = await fileOf(fd, "file");
  if (!f) return { error: "Pilih berkas logo terlebih dahulu." };
  return done(await call("POST", "/v1/staff/brand/logo", undefined, f), "Logo tersimpan.", "/pengaturan/brand");
}
export async function removeLogo(): Promise<SettingsState> {
  return done(await call("DELETE", "/v1/staff/brand/logo"), "Logo dihapus.", "/pengaturan/brand");
}
export async function proposeAssistant(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const name = str(fd, "name");
  const f = await fileOf(fd, "file");
  if (!name && !f) return { error: "Isi nama asisten atau pilih gambar avatar." };
  if (name) {
    const r = await call("PUT", "/v1/staff/brand/assistant", { name });
    if (!r.ok) return { error: r.error };
  }
  if (f) {
    const r = await call("POST", "/v1/staff/brand/assistant-avatar", undefined, f);
    if (!r.ok) return { error: r.error };
  }
  revalidatePath("/pengaturan/brand");
  return { ok: "Usulan terkirim. Tim AEVIA akan meninjaunya; nama dan avatar baru tampil setelah disetujui." };
}
export async function setLlm(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  return done(await call("PUT", "/v1/staff/brand/llm", { enabled: str(fd, "enabled") === "true" }), "Pengaturan asisten diperbarui.", "/pengaturan/brand");
}

function programBody(fd: FormData) {
  const num = (k: string) => (str(fd, k) === "" ? null : Number(str(fd, k)));
  return {
    name: str(fd, "name"),
    summary: str(fd, "summary"),
    duration_weeks: num("duration_weeks"),
    price_idr: num("price_idr"),
    price_mode: str(fd, "price_mode") === "coming_soon" ? "coming_soon" : "amount",
    access: str(fd, "access") === "voucher" ? "voucher" : "open",
    includes: str(fd, "includes").split("\n").map((l) => l.trim()).filter(Boolean),
    active: str(fd, "active") === "on",
  };
}
export async function saveProgram(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const id = str(fd, "id");
  const r = id ? await call("PUT", `/v1/staff/programs/${id}`, programBody(fd)) : await call("POST", "/v1/staff/programs", programBody(fd));
  return done(r, id ? "Program diperbarui." : "Program ditambahkan.", "/pengaturan/program");
}
export async function deleteProgram(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  return done(await call("DELETE", `/v1/staff/programs/${str(fd, "id")}`), "Program dihapus.", "/pengaturan/program");
}

/** Cabang klinik: kosong → null (API menormalkan WhatsApp ke 62… dan memeriksa tautan peta). Slug tidak dikirim: dibuat API dari nama dan tetap. */
function branchBody(fd: FormData) {
  const opt = (k: string) => str(fd, k) || null;
  const sort = str(fd, "sort");
  return {
    name: str(fd, "name"),
    kind: str(fd, "kind") === "online" ? "online" : "offline",
    address: opt("address"),
    whatsapp: opt("whatsapp"),
    maps_url: opt("maps_url"),
    hours: opt("hours"),
    ...(sort === "" ? {} : { sort: Number(sort) }),
    active: str(fd, "active") === "on",
  };
}
export async function saveBranch(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const id = str(fd, "id");
  const r = id ? await call("PUT", `/v1/staff/branches/${encodeURIComponent(id)}`, branchBody(fd)) : await call("POST", "/v1/staff/branches", branchBody(fd));
  if (r.ok) revalidatePath("/pendaftaran");
  return done(r, id ? "Cabang diperbarui." : "Cabang ditambahkan dan langsung tampil di Form Cepat bila aktif.", "/pengaturan/cabang");
}
export async function setBranchActive(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const active = str(fd, "active") === "true";
  const r = await call("PATCH", `/v1/staff/branches/${encodeURIComponent(str(fd, "id"))}`, { active });
  if (r.ok) revalidatePath("/pendaftaran");
  return done(r, active ? "Cabang diaktifkan dan tampil lagi di Form Cepat." : "Cabang dinonaktifkan. Cabang ini tidak tampil di Form Cepat; data pendaftarannya tetap tersimpan.", "/pengaturan/cabang");
}

export async function createVoucher(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const quota = str(fd, "max_uses");
  const day = str(fd, "expires_on");
  const r = await call("POST", "/v1/staff/vouchers", {
    code: str(fd, "code"),
    program_id: str(fd, "program_id") || null,
    max_uses: quota === "" ? null : Number(quota),
    // Kedaluwarsa berlaku sampai akhir hari yang dipilih (WIB).
    expires_at: day === "" ? null : `${day}T23:59:59+07:00`,
  });
  return done(r, "Voucher dibuat.", "/pengaturan/voucher");
}
export async function setVoucherActive(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const [id, flag] = str(fd, "toggle").split(":");
  const active = flag === "true";
  return done(await call("PATCH", `/v1/staff/vouchers/${id}`, { active }), active ? "Voucher diaktifkan." : "Voucher dinonaktifkan.", "/pengaturan/voucher");
}

export async function inviteStaff(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/team", { email: str(fd, "email"), name: str(fd, "name"), role: str(fd, "role") });
  return done(r, "Undangan dibuat. Staf dapat masuk dengan kode yang dikirim ke emailnya.", "/pengaturan/staf");
}
export async function createJoinCode(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const role = str(fd, "role");
  const days = Number(str(fd, "days") || 7);
  const maxUses = Number(str(fd, "max_uses") || 20);
  // Kode Admin klinik: sekali pakai, maks. 3 hari (aturan API). Formulir menyesuaikan dan memberi tahu di pesan.
  const admin = role === "clinic_admin";
  const r = await call("POST", "/v1/staff/team/join-code", admin ? { role, days: Math.min(days, 3), max_uses: 1 } : { role, days, max_uses: maxUses });
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath("/pengaturan/staf");
  return {
    ok: `Kode undangan dibuat.${admin ? " Kode Admin klinik hanya bisa dipakai 1 kali dan berlaku maksimal 3 hari." : ""} Salin dan bagikan sekarang: kode ini hanya tampil sekali. Kode lama (bila ada) tidak berlaku lagi.`,
    secrets: [{ label: "Kode undangan", value: String(r.data.code) }],
  };
}
export async function revokeJoinCode(_p: SettingsState, _fd: FormData): Promise<SettingsState> {
  return done(await call("DELETE", "/v1/staff/team/join-code"), "Kode undangan dicabut. Kode itu tidak bisa dipakai lagi.", "/pengaturan/staf");
}
export async function setStaffActive(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const active = str(fd, "active") === "true";
  return done(await call("PUT", `/v1/staff/team/${str(fd, "id")}/active`, { active }), active ? "Akses staf diaktifkan." : "Akses staf dinonaktifkan.", "/pengaturan/staf");
}

export async function createClinic(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", "/v1/admin/clinics", {
    slug: str(fd, "slug"),
    name: str(fd, "name"),
    brand_mode: str(fd, "brand_mode"),
    admin_email: str(fd, "admin_email"),
    ...(str(fd, "admin_name") ? { admin_name: str(fd, "admin_name") } : {}),
  });
  return done(r, `Klinik dibuat. Halaman klinik dapat dibuka di /c/${str(fd, "slug").toLowerCase()}.`, "/admin/klinik");
}
export async function verifyDomain(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const v = str(fd, "verified") === "true";
  return done(await call("PUT", `/v1/admin/clinics/${str(fd, "id")}/domain`, { verified: v }), v ? "Domain diverifikasi." : "Verifikasi domain dicabut.", "/admin/klinik");
}
export async function reviewAssistant(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", `/v1/admin/assistants/${str(fd, "id")}/review`, { decision: str(fd, "decision"), note: str(fd, "note") });
  return done(r, str(fd, "decision") === "approve" ? "Usulan disetujui." : "Usulan ditolak.", "/admin/asisten");
}

// ---------- Integrasi ----------
const list = (fd: FormData, k: string) => fd.getAll(k).map(String).filter(Boolean);

export async function createApiKey(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/integrations/api-keys", { name: str(fd, "name"), mode: str(fd, "mode") || "live", scopes: list(fd, "scopes") });
  if (!r.ok) return { error: r.error };
  revalidatePath("/pengaturan/integrasi");
  return { ok: "Kunci API dibuat. Salin sekarang: rahasia ini tidak akan ditampilkan lagi.", secrets: [{ label: "Kunci API", value: String(r.data.secret) }] };
}
export async function revokeApiKey(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  return done(await call("DELETE", `/v1/staff/integrations/api-keys/${str(fd, "id")}`), "Kunci API dicabut.", "/pengaturan/integrasi");
}
export async function createOauthClient(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/integrations/oauth-clients", { name: str(fd, "name"), scopes: list(fd, "scopes") });
  if (!r.ok) return { error: r.error };
  revalidatePath("/pengaturan/integrasi");
  return {
    ok: "Klien OAuth dibuat. Salin rahasianya sekarang: rahasia ini tidak akan ditampilkan lagi.",
    secrets: [
      { label: "Client ID", value: String(r.data.client_id) },
      { label: "Client secret", value: String(r.data.client_secret) },
    ],
  };
}
export async function revokeOauthClient(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  return done(await call("DELETE", `/v1/staff/integrations/oauth-clients/${str(fd, "id")}`), "Klien OAuth dicabut.", "/pengaturan/integrasi");
}
export async function createWebhook(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/integrations/webhooks", { url: str(fd, "url"), events: list(fd, "events") });
  if (!r.ok) return { error: r.error };
  revalidatePath("/pengaturan/integrasi");
  return { ok: "Endpoint webhook dibuat. Salin rahasia penandatangan sekarang: rahasia ini tidak akan ditampilkan lagi.", secrets: [{ label: "Rahasia webhook", value: String(r.data.secret) }] };
}
export async function toggleWebhook(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const active = str(fd, "active") === "true";
  return done(await call("PUT", `/v1/staff/integrations/webhooks/${str(fd, "id")}`, { active }), active ? "Webhook diaktifkan." : "Webhook dinonaktifkan.", "/pengaturan/integrasi");
}
export async function deleteWebhook(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  return done(await call("DELETE", `/v1/staff/integrations/webhooks/${str(fd, "id")}`), "Endpoint webhook dihapus.", "/pengaturan/integrasi");
}
export async function testWebhook(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("POST", `/v1/staff/integrations/webhooks/${str(fd, "id")}/test`);
  if (!r.ok) return { error: r.error };
  revalidatePath("/pengaturan/integrasi");
  const d = r.data as { status?: string; last_status_code?: number | null; last_error?: string | null };
  return d.status === "delivered"
    ? { ok: `Uji berhasil: endpoint membalas HTTP ${d.last_status_code}.` }
    : { error: `Uji belum berhasil. ${d.last_error ?? ""} Periksa alamat dan pastikan endpoint membalas 2xx.`.trim() };
}

// ---------- Konektor ----------
export async function saveKliniksistem(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("PUT", "/v1/staff/connectors/kliniksistem", {
    base_url: str(fd, "base_url"),
    enabled: str(fd, "enabled") === "on",
    push_requested: str(fd, "push_requested") === "on",
    rotate_secret: str(fd, "rotate_secret") === "on",
  });
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath("/pengaturan/integrasi");
  const secret = r.data.secret ? String(r.data.secret) : null;
  return secret
    ? { ok: "Konektor tersimpan. Salin rahasia penandatangan sekarang dan pasang di KlinikSistem: rahasia ini tidak akan ditampilkan lagi.", secrets: [{ label: "Rahasia penandatangan", value: secret }] }
    : { ok: "Konektor KlinikSistem tersimpan." };
}
export async function testKliniksistem(): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/connectors/kliniksistem/test");
  if (!r.ok) return { error: r.error };
  const d = r.data as { ok?: boolean; message?: string };
  return d.ok ? { ok: d.message } : { error: d.message };
}
export async function saveBeautycode(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const key = str(fd, "api_key").trim();
  return done(
    await call("PUT", "/v1/staff/connectors/beautycode", {
      enabled: str(fd, "enabled") === "on",
      pull_base_url: str(fd, "pull_base_url").trim(),
      pull_clinic_id: str(fd, "pull_clinic_id").trim(),
      ...(key ? { api_key: key } : {}),
    }),
    "Pengaturan Beauty Code tersimpan.",
    "/pengaturan/integrasi",
  );
}
export async function syncBeautycode(): Promise<SettingsState> {
  const r = await call("POST", "/v1/staff/connectors/beautycode/sync");
  if (!r.ok) return { error: r.error };
  const d = r.data as { ok?: boolean; message?: string };
  revalidatePath("/pengaturan/integrasi");
  return d.ok ? { ok: d.message } : { error: d.message };
}

/** Form Cepat: ubah status/catatan pendaftaran (profesional & admin klinik). */
export async function updateQuickRegistration(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const note = str(fd, "staff_note");
  const r = await call("PATCH", `/v1/staff/quick-registrations/${str(fd, "id")}`, { status: str(fd, "status"), staff_note: note || null });
  return done(r, "Pendaftaran diperbarui.", "/pendaftaran");
}

/** Form Cepat versi admin: nama, nomor WhatsApp, keluhan, cabang. */
export async function staffQuickIntake(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const complaint = str(fd, "complaint");
  const r = await call("POST", "/v1/staff/quick-registrations", { branch: str(fd, "branch"), name: str(fd, "name"), phone: str(fd, "phone"), ...(complaint ? { complaint } : {}) });
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath("/pendaftaran");
  revalidatePath("/beranda");
  return { ok: `Tercatat: ${String(r.data.name ?? "")} (${String(r.data.ticket ?? "")}). Tempel hasil analisa kulit di kartunya di bawah.` };
}

/** Tempel hasil analisa kulit (gambar/PDF) ke pendaftaran. */
export async function attachQuickFile(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const f = await fileOf(fd, "file");
  if (!f) return { error: "Pilih berkas hasil analisa dulu (JPG, PNG, WebP, atau PDF)." };
  if (f.data.byteLength > 10 * 1024 * 1024) return { error: "Ukuran berkas melebihi 10 MB." };
  const r = await call("POST", `/v1/staff/quick-registrations/${str(fd, "id")}/files`, undefined, f);
  return done(r, "Hasil analisa terlampir.", "/pendaftaran");
}

export async function removeQuickFile(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("DELETE", `/v1/staff/quick-registration-files/${str(fd, "file_id")}`);
  return done(r, "Berkas dihapus.", "/pendaftaran");
}

/** Pasien mencabut persetujuan: hapus jawaban + hasil assessment tamu; pendaftarannya tetap ada. */
export async function removeGuestAssessment(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const r = await call("DELETE", `/v1/staff/quick-registrations/${str(fd, "id")}/assessment`);
  if (r.ok) revalidatePath("/konsul");
  return done(r, "Assessment dihapus.", "/pendaftaran");
}

/** Catatan dokter + rekomendasi hasil analisa pada pendaftaran. */
export async function saveAnalysis(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const note = str(fd, "analysis_note");
  const recommendations = fd.getAll("rec").map((x) => String(x).trim()).filter(Boolean);
  const r = await call("PATCH", `/v1/staff/quick-registrations/${str(fd, "id")}`, { analysis_note: note || null, recommendations });
  if (r.ok) revalidatePath("/konsul");
  return done(r, "Catatan & rekomendasi tersimpan.", "/pendaftaran");
}

/** Ruang konsul: bagikan hasil ke pasien, atau tarik kembali (unshare=1). Pasien tidak melihat hasil sebelum dibagikan. */
export async function shareResults(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const unshare = str(fd, "unshare") === "1";
  const r = await call(unshare ? "DELETE" : "POST", `/v1/staff/quick-registrations/${str(fd, "id")}/share`);
  if (r.ok) revalidatePath("/pendaftaran");
  return done(r, unshare ? "Hasil ditarik kembali; pasien tidak melihatnya lagi." : "Hasil dibagikan; pasien bisa melihatnya di web pasien.", "/konsul");
}

/** Ruang konsul: tambah satu tautan laporan (bisa banyak per pasien). */
export async function addQuickLink(input: { id: string; label: string; url: string }): Promise<{ error?: string; problems?: string[] }> {
  const r = await call("POST", `/v1/staff/quick-registrations/${encodeURIComponent(input.id)}/links`, { url: input.url.trim(), ...(input.label.trim() ? { label: input.label.trim() } : {}) });
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath("/konsul");
  revalidatePath("/pendaftaran");
  return {};
}

/** Ruang konsul: simpan ulang daftar tautan (dipakai untuk menghapus). */
export async function saveQuickLinks(input: { id: string; links: { label: string; url: string }[] }): Promise<{ error?: string }> {
  const r = await call("PATCH", `/v1/staff/quick-registrations/${encodeURIComponent(input.id)}`, { links: input.links });
  if (!r.ok) return { error: r.error };
  revalidatePath("/konsul");
  revalidatePath("/pendaftaran");
  return {};
}

/** Ruang konsul: tandai konsultasi pasien selesai (atau buka lagi). */
export async function setConsultDone(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const reopen = str(fd, "reopen") === "1";
  const r = await call("PATCH", `/v1/staff/quick-registrations/${str(fd, "id")}`, { status: reopen ? "contacted" : "done" });
  if (r.ok) revalidatePath("/pendaftaran");
  return done(r, reopen ? "Konsultasi dibuka lagi." : "Konsultasi ditandai selesai.", "/konsul");
}

/** Template rekomendasi klinik (satu per baris). */
export async function saveRecommendationTemplates(_p: SettingsState, fd: FormData): Promise<SettingsState> {
  const items = str(fd, "items").split("\n").map((x) => x.trim()).filter(Boolean);
  const r = await call("PUT", "/v1/staff/recommendation-templates", { items });
  return done(r, "Template rekomendasi tersimpan.", "/pengaturan/rekomendasi");
}

/** Form Cepat admin (dipanggil langsung dari komponen klien agar foto bisa diunggah sesudahnya). */
export async function createQuickIntake(input: { branch: string; name: string; phone: string; complaint: string }): Promise<{ id?: string; ticket?: string; name?: string; error?: string; problems?: string[] }> {
  const r = await call("POST", "/v1/staff/quick-registrations", { branch: input.branch, name: input.name.trim(), phone: input.phone.trim(), ...(input.complaint.trim() ? { complaint: input.complaint.trim() } : {}) });
  if (!r.ok) return { error: r.error, problems: r.problems };
  revalidatePath("/beranda");
  return { id: String(r.data.id), ticket: String(r.data.ticket ?? ""), name: String(r.data.name ?? "") };
}

/** Tautan/QR unggah dari HP untuk satu pendaftaran (berlaku 2 jam). */
export async function createUploadLink(id: string): Promise<{ token?: string; expires_at?: string; error?: string }> {
  const r = await call("POST", `/v1/staff/quick-registrations/${encodeURIComponent(id)}/upload-link`);
  if (!r.ok) return { error: r.error };
  return { token: String(r.data.token), expires_at: String(r.data.expires_at) };
}

/** Ruang konsul: cari akun pasien klinik ini lewat email, untuk menautkan kunjungan. */
export async function searchPatientAccounts(q: string): Promise<{ items: { id: string; name: string; email: string }[]; error?: string }> {
  const r = await call("GET", `/v1/staff/patient-accounts?q=${encodeURIComponent(q.trim())}`);
  if (!r.ok) return { items: [], error: r.problems?.[0] ?? r.error };
  return { items: (r.data.items as { id: string; name: string; email: string }[]) ?? [] };
}

/** Ruang konsul: tautkan kunjungan ke akun pasien (tidak membagikan hasil) atau lepas tautannya (patientId kosong). */
export async function setQuickAccount(input: { id: string; patientId: string | null }): Promise<{ error?: string }> {
  const id = encodeURIComponent(input.id);
  const r = input.patientId ? await call("PUT", `/v1/staff/quick-registrations/${id}/account`, { patient_id: input.patientId }) : await call("DELETE", `/v1/staff/quick-registrations/${id}/account`);
  if (!r.ok) return { error: r.error };
  revalidatePath("/konsul");
  revalidatePath("/pendaftaran");
  return {};
}
