import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffMeSchema, type Role } from "@aevia/core";
import { STAFF_COOKIE } from "./cookie";

export const API_URL = process.env.API_URL ?? "http://localhost:4000";
/** Alamat web pasien (Form Cepat publik). Diatur per lingkungan; bawaan = domain AEVIA. */
export const WEB_PUBLIC_URL = (process.env.WEB_PUBLIC_URL ?? "https://aevia.biz.id").replace(/\/$/, "");
/** Tautan Form Cepat satu cabang. `via=qr` menandai pendaftaran dari QR cetak. */
export const quickFormUrl = (clinicSlug: string, branchSlug: string, via?: "qr") =>
  `${WEB_PUBLIC_URL}/c/${encodeURIComponent(clinicSlug)}/daftar?cabang=${encodeURIComponent(branchSlug)}${via ? `&via=${via}` : ""}`;

export async function staffFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) redirect("/masuk?sesi=berakhir");
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    cache: "no-store",
    // content-type JSON hanya bila ada body: Fastify menolak (400) JSON kosong, mis. POST .../issue.
    headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, ...(init.body != null ? { "content-type": "application/json" } : {}) },
  });
  if (res.status === 401) redirect("/masuk?sesi=berakhir");
  return res;
}

export async function requireStaff(allowed?: Role[]) {
  const res = await staffFetch("/v1/staff/me");
  if (!res.ok) redirect("/masuk?sesi=berakhir");
  const me = staffMeSchema.parse(await res.json());
  if (allowed && !allowed.includes(me.role)) redirect("/beranda");
  return me;
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }) + " WIB";

/** ISO → nilai input datetime-local dalam WIB (UTC+7, tanpa musim panas). */
export const wibLocal = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16);

/** URL berkas yang bisa dijangkau browser (driver lokal mengembalikan path relatif ke API). */
export function publicFileUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  return `${process.env.API_PUBLIC_URL ?? API_URL}${url}`;
}
