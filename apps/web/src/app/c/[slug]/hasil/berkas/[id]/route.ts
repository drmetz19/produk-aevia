import { API_URL, SLUG_RE, getToken } from "@/lib/session";

/**
 * Buka satu foto hasil analisa milik pasien yang login. Token sesi ada di cookie httpOnly, jadi browser tidak bisa
 * memanggil API langsung; rute ini meneruskan dengan bearer dan API-lah yang memastikan berkas itu milik pasien ini.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!SLUG_RE.test(slug) || !/^[0-9a-f-]{36}$/i.test(id)) return new Response("Tidak ditemukan", { status: 404 });
  const token = await getToken(slug);
  if (!token) return Response.redirect(new URL(`/c/${slug}/masuk`, req.url), 303);
  const res = await fetch(`${API_URL}/v1/me/analysis-files/${id}`, { cache: "no-store", headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401) return Response.redirect(new URL(`/c/${slug}/masuk?sesi=berakhir`, req.url), 303);
  if (!res.ok) return new Response("Berkas tidak ditemukan", { status: 404 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
    },
  });
}
