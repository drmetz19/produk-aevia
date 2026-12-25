"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { consentScopes } from "@aevia/core";
import { API_URL, SLUG_RE, apiAuthed, cookieName } from "@/lib/session";

export interface FormState {
  email?: string;
  error?: string;
  info?: string;
}

const GENERIC = "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.";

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

export async function requestCode(_prev: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("slug") ?? "");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!SLUG_RE.test(slug)) return { error: GENERIC };
  if (!email) return { error: "Ada satu bagian yang belum terisi." };
  const r = await post(`/v1/clinics/${slug}/auth/otp`, { email });
  if (!r.ok) return { error: String(r.data.message ?? GENERIC) };
  return { email, info: String(r.data.message ?? "") };
}

export async function verifyCode(prev: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("slug") ?? "");
  const email = String(fd.get("email") ?? "");
  const code = String(fd.get("code") ?? "").trim();
  if (!SLUG_RE.test(slug)) return { error: GENERIC };
  if (!code) return { email, error: "Ada satu bagian yang belum terisi." };
  const r = await post(`/v1/clinics/${slug}/auth/verify`, { email, code });
  if (!r.ok) return { email, error: String(r.data.message ?? GENERIC) };
  (await cookies()).set(cookieName(slug), String(r.data.token), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Number(r.data.expires_in ?? 43200),
  });
  redirect(`/c/${slug}/beranda`);
}

export async function logout(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  if (SLUG_RE.test(slug)) (await cookies()).delete(cookieName(slug));
  redirect(`/c/${slug}`);
}

export async function saveConsents(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  if (!SLUG_RE.test(slug)) redirect("/");
  // Paralel: tiap scope baris & transaksi sendiri; berurutan butuh ±8 dtk di produksi (4× bolak-balik ke DB).
  const results = await Promise.all(
    consentScopes.map((scope) =>
      apiAuthed(slug, "/v1/me/consents", {
        method: "PUT",
        body: JSON.stringify({ scope, granted: fd.get(scope) === "on" }),
      }),
    ),
  );
  if (results.some((res) => !res || !res.ok)) redirect(`/c/${slug}/masuk?sesi=berakhir`);
  redirect(fd.get("dari") === "assessment" ? `/c/${slug}/assessment` : `/c/${slug}/beranda`);
}

const sessionEnded = (slug: string) => `/c/${slug}/masuk?sesi=berakhir`;

export async function startAssessmentAction(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  if (!SLUG_RE.test(slug)) redirect("/");
  const res = await apiAuthed(slug, "/v1/assessments", { method: "POST" });
  if (!res || !res.ok) redirect(sessionEnded(slug));
  redirect(`/c/${slug}/assessment`);
}

export async function answerAction(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  const id = String(fd.get("assessment_id") ?? "");
  const questionId = String(fd.get("question_id") ?? "");
  if (!SLUG_RE.test(slug) || !/^[0-9a-f-]{36}$/.test(id)) redirect("/");
  const skipped = fd.get("skip") !== null;
  const raw = fd.get("value");
  const body: { question_id: string; value?: number; text?: string } = { question_id: questionId };
  if (raw !== null && String(raw) !== "") body.value = Number(raw);
  if (fd.get("text") !== null && !skipped) body.text = String(fd.get("text")).slice(0, 500);
  const res = await apiAuthed(slug, `/v1/assessments/${id}/answers`, { method: "POST", body: JSON.stringify(body) });
  if (!res) redirect(sessionEnded(slug));
  if (res.status === 401 || res.status === 403) redirect(sessionEnded(slug));
  if (res.status === 400) redirect(`/c/${slug}/assessment?pesan=${encodeURIComponent("Ada satu bagian yang belum terisi. Silakan pilih salah satu jawaban.")}`);
  redirect(`/c/${slug}/assessment`);
}

export async function completeAction(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  const id = String(fd.get("assessment_id") ?? "");
  if (!SLUG_RE.test(slug) || !/^[0-9a-f-]{36}$/.test(id)) redirect("/");
  // Centang di langkah terakhir = persetujuan cakupan "assessment" saja; cakupan lain tetap diatur di halaman Persetujuan.
  if (fd.get("consent") === "on") await apiAuthed(slug, "/v1/me/consents", { method: "PUT", body: JSON.stringify({ scope: "assessment", granted: true }) });
  const res = await apiAuthed(slug, `/v1/assessments/${id}/complete`, { method: "POST" });
  if (!res) redirect(sessionEnded(slug));
  if (res.status === 403) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error === "consent_required") redirect(`/c/${slug}/consent?dari=assessment`);
    redirect(sessionEnded(slug));
  }
  if (res.status === 401) redirect(sessionEnded(slug));
  if (!res.ok) redirect(`/c/${slug}/assessment?pesan=${encodeURIComponent("Ada beberapa pertanyaan yang belum terisi. Silakan lengkapi dulu ya.")}`);
  redirect(`/c/${slug}/assessment/hasil`);
}

export interface RequestFormState {
  error?: string;
  /** Galat kode voucher: tampil di dekat kolom kode. */
  voucherError?: string;
  /** Isian terakhir, dipulihkan ketika kirim gagal agar tidak hilang. */
  values?: { tujuan: string; keluhan: string; pertanyaan: string; konteks_assessment: string; voucher_code: string };
}

export async function submitRequestAction(_prev: RequestFormState, fd: FormData): Promise<RequestFormState> {
  const slug = String(fd.get("slug") ?? "");
  const programId = String(fd.get("program_id") ?? "");
  if (!SLUG_RE.test(slug) || !/^[0-9a-f-]{36}$/.test(programId)) redirect("/");
  const text = (k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max);
  const values = {
    tujuan: text("tujuan", 600),
    keluhan: text("keluhan", 1200),
    pertanyaan: String(fd.get("pertanyaan") ?? "").slice(0, 3000),
    konteks_assessment: text("konteks_assessment", 1200),
    voucher_code: text("voucher_code", 64),
  };
  const lines = values.pertanyaan
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((l) => l.slice(0, 300));
  const prep = { tujuan: values.tujuan, keluhan: values.keluhan, pertanyaan: lines, konteks_assessment: values.konteks_assessment };
  if (!prep.tujuan) return { error: "Ada satu bagian yang belum terisi. Mohon tuliskan tujuan Anda.", values };
  const res = await apiAuthed(slug, "/v1/consultation-requests", {
    method: "POST",
    body: JSON.stringify({ program_id: programId, prep, ...(values.voucher_code ? { voucher_code: values.voucher_code } : {}) }),
  });
  if (!res || res.status === 401 || res.status === 403) redirect(sessionEnded(slug));
  if (res.ok) redirect(`/c/${slug}/beranda?info=terkirim`);
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (body.error?.startsWith("voucher_")) return { voucherError: body.message ?? "Kode voucher belum dapat dipakai. Periksa kembali atau hubungi klinik.", values };
  if (res.status === 409) redirect(`/c/${slug}/beranda?info=ada`);
  return { error: "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.", values };
}

export async function submitCheckinAction(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  if (!SLUG_RE.test(slug)) redirect("/");
  const values: Record<string, number> = {};
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("v:") || String(v).trim() === "") continue;
    const n = Number(String(v).replace(",", "."));
    if (Number.isFinite(n)) values[k.slice(2)] = n;
  }
  if (!Object.keys(values).length) {
    redirect(`/c/${slug}/checkin?pesan=${encodeURIComponent("Ada satu bagian yang belum terisi.")}`);
  }
  const note = String(fd.get("note") ?? "").trim().slice(0, 500);
  const res = await apiAuthed(slug, "/v1/checkins", { method: "POST", body: JSON.stringify({ values, ...(note ? { note } : {}) }) });
  if (!res || res.status === 401 || res.status === 403) redirect(sessionEnded(slug));
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as { message?: string };
    redirect(`/c/${slug}/checkin?pesan=${encodeURIComponent(b.message ?? "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.")}`);
  }
  redirect(`/c/${slug}/progres?info=tersimpan`);
}

export async function markReminderReadAction(fd: FormData) {
  const slug = String(fd.get("slug") ?? "");
  const id = String(fd.get("reminder_id") ?? "");
  if (!SLUG_RE.test(slug) || !/^[0-9a-f-]{36}$/.test(id)) redirect("/");
  await apiAuthed(slug, `/v1/reminders/${id}/read`, { method: "POST" });
  const next = String(fd.get("next") ?? "");
  redirect(["checkin", "rencana", "progres"].includes(next) ? `/c/${slug}/${next}` : `/c/${slug}/beranda`);
}
