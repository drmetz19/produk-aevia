"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const API_URL = process.env.API_URL ?? "http://localhost:4000";
import { STAFF_COOKIE } from "@/lib/cookie";
import { PASSWORD_MIN } from "@aevia/core";
const GENERIC = "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.";

export interface AcceptState {
  error?: string;
}

export interface FormState {
  email?: string;
  error?: string;
}

async function post(path: string, body: unknown) {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return { ok: res.ok, data: (await res.json()) as Record<string, unknown> };
  } catch {
    return { ok: false, data: { message: GENERIC } };
  }
}

export async function requestStaffCode(_p: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!email) return { error: "Ada satu bagian yang belum terisi." };
  const r = await post("/v1/staff/auth/otp", { email });
  return r.ok ? { email } : { error: String(r.data.message ?? GENERIC) };
}

export async function verifyStaffCode(_p: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "");
  const code = String(fd.get("code") ?? "").trim();
  if (!code) return { email, error: "Ada satu bagian yang belum terisi." };
  const r = await post("/v1/staff/auth/verify", { email, code });
  if (!r.ok) return { email, error: String(r.data.message ?? GENERIC) };
  await setSession(r.data);
  redirect("/beranda");
}

async function setSession(data: Record<string, unknown>) {
  (await cookies()).set(STAFF_COOKIE, String(data.token), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Number(data.expires_in ?? 43200),
  });
}

export interface PasswordState {
  email?: string;
  error?: string;
  sent?: string;
}

const firstIssue = (d: Record<string, unknown>) => {
  const issues = (d as { details?: { message?: string }[] }).details;
  return Array.isArray(issues) && issues[0]?.message ? issues[0].message : undefined;
};

/** Tujuan setelah masuk (tautan langsung, mis. /pendaftaran?cabang=bhayangkara). Hanya jalur internal. */
export async function safeNext(v: unknown): Promise<string> {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") && !s.includes("\\") ? s : "/beranda";
}

export async function passwordLogin(_p: PasswordState, fd: FormData): Promise<PasswordState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!email || !password) return { email, error: "Ada satu bagian yang belum terisi." };
  const r = await post("/v1/staff/auth/login", { email, password });
  if (!r.ok) return { email, error: String(r.data.message ?? GENERIC) };
  await setSession(r.data);
  redirect(await safeNext(fd.get("ke")));
}

export async function requestPasswordLinkAction(_p: PasswordState, fd: FormData): Promise<PasswordState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!email) return { error: "Ada satu bagian yang belum terisi." };
  const r = await post("/v1/staff/auth/password/request", { email });
  return r.ok ? { email, sent: String(r.data.message) } : { email, error: String(r.data.message ?? GENERIC) };
}

export async function setPasswordAction(_p: PasswordState, fd: FormData): Promise<PasswordState> {
  const token = String(fd.get("token") ?? "");
  const password = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (!password || !confirm) return { error: "Ada satu bagian yang belum terisi." };
  if (password.length < PASSWORD_MIN) return { error: `Password minimal ${PASSWORD_MIN} karakter.` };
  if (password !== confirm) return { error: "Kedua password belum sama. Ketik ulang ya." };
  const r = await post("/v1/staff/auth/password/set", { token, password });
  if (!r.ok) return { error: firstIssue(r.data) ?? String(r.data.message ?? GENERIC) };
  await setSession(r.data);
  redirect("/beranda");
}

export async function staffLogout() {
  (await cookies()).delete(STAFF_COOKIE);
  redirect("/masuk");
}

export async function acceptRequestAction(_p: AcceptState, fd: FormData): Promise<AcceptState> {
  const id = String(fd.get("request_id") ?? "");
  const patientId = String(fd.get("patient_id") ?? "");
  const local = String(fd.get("scheduled_local") ?? "");
  const url = String(fd.get("meeting_url") ?? "").trim();
  const professionalId = String(fd.get("professional_id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(patientId)) return { error: GENERIC };
  if (professionalId && !/^[0-9a-f-]{36}$/.test(professionalId)) return { error: "Pilih staf yang ditugaskan dari daftar ya." };
  if (!local || !url) return { error: "Ada satu bagian yang belum terisi." };
  const when = new Date(`${local}:00+07:00`); // input datetime-local ditafsirkan sebagai WIB
  if (Number.isNaN(when.getTime())) return { error: "Tanggal dan jam konsultasi belum sesuai." };
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) redirect("/masuk?sesi=berakhir");
  const res = await fetch(`${API_URL}/v1/staff/consultation-requests/${id}/accept`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ scheduled_at: when.toISOString(), meeting_url: url, ...(professionalId ? { professional_id: professionalId } : {}) }),
    cache: "no-store",
  });
  if (res.status === 401) redirect("/masuk?sesi=berakhir");
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as { message?: string };
    return { error: b.message ?? GENERIC };
  }
  redirect(`/pasien/${patientId}?info=diterima`);
}

/**
 * Ubah staf yang ditugaskan, jadwal, atau tautan konsultasi. Hanya isian yang berbeda dari nilai semula yang dikirim,
 * jadi mengganti staf saja tidak ikut menyentuh jadwal.
 */
export async function updateConsultationAction(_p: AcceptState, fd: FormData): Promise<AcceptState> {
  const id = String(fd.get("consultation_id") ?? "");
  const back = String(fd.get("back") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^\/(pasien|konsultasi)\/[0-9a-f-]{36}$/.test(back)) return { error: GENERIC };
  const field = (k: string) => String(fd.get(k) ?? "").trim();
  const body: Record<string, string> = {};
  const pro = field("professional_id");
  if (pro && pro !== field("orig_professional_id")) {
    if (!/^[0-9a-f-]{36}$/.test(pro)) return { error: "Pilih staf yang ditugaskan dari daftar ya." };
    body.professional_id = pro;
  }
  const local = field("scheduled_local");
  if (!local) return { error: "Ada satu bagian yang belum terisi." };
  if (local !== field("orig_scheduled_local")) {
    const when = new Date(`${local}:00+07:00`); // input datetime-local ditafsirkan sebagai WIB
    if (Number.isNaN(when.getTime())) return { error: "Tanggal dan jam konsultasi belum sesuai." };
    body.scheduled_at = when.toISOString();
  }
  const url = field("meeting_url");
  if (!url) return { error: "Ada satu bagian yang belum terisi." };
  if (url !== field("orig_meeting_url")) body.meeting_url = url;
  if (!Object.keys(body).length) return { error: "Belum ada yang diubah." };
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) redirect("/masuk?sesi=berakhir");
  const res = await fetch(`${API_URL}/v1/staff/consultations/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 401) redirect("/masuk?sesi=berakhir");
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as { message?: string; details?: { problems?: string[] } };
    return { error: b.details?.problems?.[0] ?? b.message ?? GENERIC };
  }
  redirect(`${back}?info=diubah`);
}
