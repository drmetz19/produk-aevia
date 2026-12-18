"use server";

import { headers } from "next/headers";
import type { PublicBranch } from "@aevia/core";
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
  const h = await headers();
  const clientIp = (h.get("cf-connecting-ip") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0]!.trim();
  try {
    const res = await fetch(`${API_URL}/v1/clinics/${slug}/quick-registrations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(clientIp && process.env.CLIENT_IP_SECRET ? { "x-aevia-client-ip": clientIp, "x-aevia-client-ip-secret": process.env.CLIENT_IP_SECRET } : {}),
        // pasien yang sedang login: kunjungan tertaut ke akunnya (API memeriksa token dan klinik)
        ...((await getToken(slug)) ? { authorization: `Bearer ${await getToken(slug)}` } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const data = (await res.json()) as { ticket?: string; branch?: PublicBranch; message?: string };
    if (!res.ok) return { error: data.message ?? GENERIC, values };
    return { done: { ticket: data.ticket!, branch: data.branch!, name: values.name } };
  } catch {
    return { error: GENERIC, values };
  }
}
