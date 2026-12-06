import { cookies } from "next/headers";
import { API_URL } from "@/lib/api";
import { STAFF_COOKIE } from "@/lib/cookie";

const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Unggah satu berkas hasil analisa (sudah dikompres di browser) → API. Badan = isi berkas mentah. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ message: "Pendaftaran tidak dikenal." }, { status: 404 });
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) return Response.json({ message: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!TYPES.has(type)) return Response.json({ message: "Format belum didukung. Gunakan JPG, PNG, WebP, atau PDF." }, { status: 415 });
  const body = await req.arrayBuffer();
  const res = await fetch(`${API_URL}/v1/staff/quick-registrations/${id}/files`, { method: "POST", cache: "no-store", headers: { authorization: `Bearer ${token}`, "content-type": type }, body });
  const data = await res.json().catch(() => ({}));
  return Response.json(data, { status: res.status });
}
