import { cookies } from "next/headers";
import { API_URL } from "@/lib/api";
import { STAFF_COOKIE } from "@/lib/cookie";

/** Buka hasil analisa kulit lewat console (sesi staf), tanpa membuka API ke browser. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Tidak ditemukan", { status: 404 });
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) return Response.redirect(new URL("/masuk?sesi=berakhir", _req.url), 303);
  const res = await fetch(`${API_URL}/v1/staff/quick-registration-files/${id}`, { cache: "no-store", headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) return new Response(res.status === 401 ? "Sesi berakhir" : "Berkas tidak ditemukan", { status: res.status === 401 ? 401 : 404 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
    },
  });
}

/** Simpan keterangan / anotasi foto. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ message: "Berkas tidak dikenal." }, { status: 404 });
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) return Response.json({ message: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  const res = await fetch(`${API_URL}/v1/staff/quick-registration-files/${id}`, { method: "PATCH", cache: "no-store", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: await req.text() });
  return Response.json(await res.json().catch(() => ({})), { status: res.status });
}
