"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { API_URL } from "@/lib/api";
import { STAFF_COOKIE } from "@/lib/cookie";

const GENERIC = "Terjadi kendala di sisi kami. Silakan coba lagi sebentar lagi.";

export interface IntakeState {
  error?: string;
  problems?: string[];
  /** Kontak yang sudah ada (nomor/email sama) — form menautkannya. */
  existingId?: string;
  /** Isian terakhir, supaya form tidak kosong lagi saat ada yang perlu dibetulkan. */
  values?: Record<string, string | string[]>;
  attempt?: number;
}
export interface RowState {
  ok?: string;
  error?: string;
}

async function call(method: string, path: string, body?: unknown) {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) redirect("/masuk?sesi=berakhir");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      cache: "no-store",
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false as const, status: 0, error: GENERIC };
  }
  if (res.status === 401) redirect("/masuk?sesi=berakhir");
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return { ok: true as const, status: res.status, data: json };
  const d = json.details as { problems?: string[]; contact_id?: string } | undefined;
  return { ok: false as const, status: res.status, error: (json.message as string) ?? GENERIC, problems: d?.problems, existingId: d?.contact_id };
}

const one = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const many = (fd: FormData, k: string) => fd.getAll(k).map(String).filter(Boolean);

export async function saveIntake(prev: IntakeState, fd: FormData): Promise<IntakeState> {
  const values: Record<string, string | string[]> = {
    name: one(fd, "name"),
    phone: one(fd, "phone"),
    email: one(fd, "email"),
    source: one(fd, "source"),
    concerns: many(fd, "concerns"),
    duration: one(fd, "duration"),
    severity: one(fd, "severity"),
    treatments: many(fd, "treatments"),
    goals: many(fd, "goals"),
    program_id: one(fd, "program_id"),
    notes: one(fd, "notes"),
    consent: fd.get("consent") ? "1" : "",
  };
  const attempt = (prev.attempt ?? 0) + 1;
  const problems: string[] = [];
  if (!values.source) problems.push("Pilih dari mana pasien datang.");
  if (!(values.concerns as string[]).length) problems.push("Pilih setidaknya satu keluhan utama.");
  if (!values.consent) problems.push("Centang persetujuan pasien sebelum menyimpan.");
  if (problems.length) return { error: "Ada isian yang belum lengkap.", problems, values, attempt };

  const r = await call("POST", "/v1/staff/contacts", {
    name: values.name,
    phone: values.phone,
    email: values.email || undefined,
    source: values.source,
    concerns: values.concerns,
    duration: values.duration || null,
    severity: values.severity ? Number(values.severity) : null,
    treatments: values.treatments,
    goals: values.goals,
    program_id: values.program_id || null,
    notes: values.notes || undefined,
    consent: true,
  });
  if (!r.ok) return { error: r.error, problems: r.problems, existingId: r.existingId, values, attempt };
  const id = (r.data.contact as { id: string }).id;
  revalidatePath("/pasien-baru");
  redirect(`/pasien-baru?tersimpan=${id}`);
}

export async function setContactStage(_p: RowState, fd: FormData): Promise<RowState> {
  const id = one(fd, "id");
  const stage = one(fd, "stage");
  const lost_reason = one(fd, "lost_reason");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Data pasien tidak dikenali. Muat ulang halaman." };
  if (stage === "lost" && lost_reason.length < 2) return { error: "Tulis alasan singkat kenapa pasien tidak lanjut." };
  const r = await call("POST", `/v1/staff/contacts/${id}/stage`, stage === "lost" ? { stage, lost_reason } : { stage });
  if (!r.ok) return { error: r.error };
  revalidatePath("/pasien-baru");
  return { ok: stage === "contacted" ? "Ditandai sudah dihubungi." : stage === "lost" ? "Ditandai tidak lanjut." : "Dikembalikan ke baru." };
}
