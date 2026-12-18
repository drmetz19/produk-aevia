import { API_URL } from "@/lib/api";

const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Unggah lewat tautan/QR (tanpa login) → API publik. Badan = isi berkas mentah (sudah dikompres di browser). */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return Response.json({ message: "Tautan unggah tidak dikenal." }, { status: 404 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!TYPES.has(type)) return Response.json({ message: "Format belum didukung. Gunakan JPG, PNG, WebP, atau PDF." }, { status: 415 });
  const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim();
  const res = await fetch(`${API_URL}/v1/upload-links/${token}/files`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": type, ...(ip && process.env.CLIENT_IP_SECRET ? { "x-aevia-client-ip": ip, "x-aevia-client-ip-secret": process.env.CLIENT_IP_SECRET } : {}) },
    body: await req.arrayBuffer(),
  });
  return Response.json(await res.json().catch(() => ({})), { status: res.status });
}
