"use server";

import { headers } from "next/headers";
import { guestQuestions, type AssessmentResult, type PublicBranch } from "@aevia/core";
import { API_URL, SLUG_RE, getToken } from "@/lib/session";

export interface QuickFormState {
  error?: string;
  /** Nilai isian dipulihkan saat galat (tidak lewat URL karena berisi data pribadi). */
  values?: Record<string, string>;
  done?: { ticket: string; branch: PublicBranch; name: string };
}

const GENERIC = "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.";
const FIELDS = ["branch", "name", "phone", "email", "service", "complaint", "preferred_date", "preferred_time", "source"] as const;

export async function submitQuickForm(_prev: QuickFormState, fd: FormData): Promise<QuickFormState> {
  const slug = String(fd.get("slug") ?? "");
  if (!SLUG_RE.test(slug)) return { error: GENERIC };
  const values = Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "").trim()])) as Record<(typeof FIELDS)[number], string>;
  if (!values.branch) return { error: "Silakan pilih cabang terlebih dahulu.", values };
  if (!values.name || !values.phone || !values.service) return { error: "Mohon lengkapi nama, nomor WhatsApp, dan layanan.", values };
  if (fd.get("consent_contact") !== "on") return { error: "Mohon setujui agar tim klinik boleh menghubungi Anda.", values };

  const utm = Object.fromEntries(["utm_source", "utm_medium", "utm_campaign"].map((k) => [k, String(fd.get(k) ?? "")]).filter(([, v]) => v));
  const body = {
    branch: values.branch,
    name: values.name,
    phone: values.phone,
    service: values.service,
    consent_contact: true,
    source: values.source === "qr" ? "qr" : "form",
    ...(values.email ? { email: values.email } : {}),
    ...(values.complaint ? { complaint: values.complaint } : {}),
    ...(values.preferred_date ? { preferred_date: values.preferred_date } : {}),
    ...(values.preferred_time ? { preferred_time: values.preferred_time } : {}),
    ...(Object.keys(utm).length ? { utm } : {}),
    ...(fd.get("website") ? { website: String(fd.get("website")) } : {}),
  };
  const r = await send(slug, body);
  return "error" in r ? { error: r.error, values } : { done: { ticket: r.ticket, branch: r.branch, name: values.name } };
}

type Receipt = { ticket: string; branch: PublicBranch; result: AssessmentResult | null; emergency_message: string | null };

async function send(slug: string, body: object): Promise<Receipt | { error: string }> {
  const h = await headers();
  const clientIp = (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0]!.trim();
  const token = await getToken(slug);
  try {
    const res = await fetch(`${API_URL}/v1/clinics/${slug}/quick-registrations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(clientIp && process.env.CLIENT_IP_SECRET ? { "x-aevia-client-ip": clientIp, "x-aevia-client-ip-secret": process.env.CLIENT_IP_SECRET } : {}),
        // pasien yang sedang login: kunjungan tertaut ke akunnya (API memeriksa token dan klinik)
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const data = (await res.json()) as Receipt & { message?: string; details?: { problems?: string[] } };
    return res.ok ? data : { error: data.details?.problems?.join(" ") || data.message || GENERIC };
  } catch {
    return { error: GENERIC };
  }
}

export interface GuestFormState {
  error?: string;
  values?: Record<string, string>;
  done?: Receipt & { name: string };
}

/** Assessment tanpa login: jawaban + kontak dikirim sekali, hasil langsung kembali ke layar yang sama. */
export async function submitGuestAssessment(_prev: GuestFormState, fd: FormData): Promise<GuestFormState> {
  const slug = String(fd.get("slug") ?? "");
  if (!SLUG_RE.test(slug)) return { error: GENERIC };
  const get = (k: string) => String(fd.get(k) ?? "").trim();
  const values = { branch: get("branch"), name: get("name"), phone: get("phone"), complaint: get("complaint") };
  if (!values.branch) return { error: "Silakan pilih cabang terlebih dahulu.", values };
  if (!values.name || !values.phone) return { error: "Mohon isi nama dan nomor WhatsApp.", values };
  if (fd.get("consent") !== "on") return { error: "Mohon centang persetujuan untuk melihat hasil.", values };
  const r = await send(slug, {
    branch: values.branch,
    name: values.name,
    phone: values.phone,
    service: "lainnya",
    source: get("source") === "qr" ? "qr" : "form",
    ...(values.complaint ? { complaint: values.complaint } : {}),
    ...(fd.get("website") ? { website: get("website") } : {}),
    assessment: guestQuestions.map((q) => ({ question_id: q.id, value: Number(fd.get(`q:${q.id}`)) })),
    consent_contact: true,
    consent_assessment: true,
  });
  return "error" in r ? { error: r.error, values } : { done: { ...r, name: values.name } };
}
