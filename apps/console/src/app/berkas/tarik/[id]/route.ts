import { cookies } from "next/headers";
import { API_URL } from "@/lib/api";
import { STAFF_COOKIE } from "@/lib/cookie";

const IMG = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_HTML = 3 * 1024 * 1024;
const MAX_PULL = 30;
/** Gambar di bawah ukuran ini dianggap ikon/logo halaman, bukan foto hasil. */
const MIN_PHOTO = 20 * 1024;
/** Hanya untuk uji lokal (tidak pernah aktif di produksi). */
const LOCAL_OK = process.env.NODE_ENV !== "production" && process.env.QR_PULL_ALLOW_LOCAL === "1";

/** Hanya alamat web publik: tolak localhost, IP privat/lokal, dan nama internal. */
function safeUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (LOCAL_OK) return u;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h.includes(".") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost")) return null;
  if (h.includes(":")) return null; // IPv6 literal
  if (/^\d+(\.\d+){3}$/.test(h)) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return null;
  }
  return u;
}

/** Ambil satu alamat dengan batas waktu & ukuran; pengalihan diikuti manual agar tiap lompatan tetap diperiksa. */
async function grab(start: URL, limit: number): Promise<{ type: string; body: Uint8Array; url: URL } | null> {
  let u = start;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(u, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(12_000), headers: { "user-agent": "Mozilla/5.0 (compatible; AEVIA-Consult/1.0)", accept: "text/html,image/*,application/pdf;q=0.9,*/*;q=0.5" } });
    if (res.status >= 300 && res.status < 400) {
      const next = safeUrl(res.headers.get("location") ?? "", u.href);
      if (!next) return null;
      u = next;
      continue;
    }
    if (!res.ok || !res.body) return null;
    if (Number(res.headers.get("content-length") ?? 0) > limit) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const body = new Uint8Array(size);
    let o = 0;
    for (const c of chunks) {
      body.set(c, o);
      o += c.byteLength;
    }
    return { type: (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase(), body, url: u };
  }
  return null;
}

/** Kumpulkan alamat gambar dari halaman hasil: tag img, og:image, dan alamat gambar yang tertanam di skrip/JSON. */
function imageLinks(html: string, base: URL): URL[] {
  const found: string[] = [];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/gi)) found.push(m[1]!);
  for (const m of html.matchAll(/<img[^>]+?(?:data-src|data-original|src)=["']([^"']+)["']/gi)) found.push(m[1]!);
  for (const m of html.matchAll(/["'(]((?:https?:)?\\?\/\\?\/[^"'()\s<>]+?\.(?:jpe?g|png|webp)(?:\?[^"'()\s<>]*)?)["')]/gi)) found.push(m[1]!.replace(/\\\//g, "/"));
  const out: URL[] = [];
  const seen = new Set<string>();
  for (const raw of found) {
    if (raw.startsWith("data:")) continue;
    const u = safeUrl(raw.replace(/&amp;/g, "&"), base.href);
    if (!u || seen.has(u.href) || /\.(svg|gif|ico)(\?|$)/i.test(u.pathname)) continue;
    seen.add(u.href);
    out.push(u);
  }
  return out.slice(0, 40);
}

/** Nama tautan yang mudah dikenali dokter, mis. "MoreMe AI+ · CGID 1605052". */
function reportLabel(u: URL): string {
  const host = u.hostname.replace(/^www\./, "");
  const id = u.searchParams.get("cgid") ?? u.searchParams.get("id") ?? u.searchParams.get("reportId");
  const name = /imoreme\.com$/i.test(host) ? "MoreMe AI+" : host;
  return `${name}${id ? ` · ${u.searchParams.has("cgid") ? "CGID " : ""}${id}` : ""}`.slice(0, 60);
}

/** Tarik foto hasil analisa dari tautan yang terbaca di QR alat skin analyzer → tempel ke pendaftaran. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ message: "Pendaftaran tidak dikenal." }, { status: 404 });
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token) return Response.json({ message: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  const input = (await req.json().catch(() => ({}))) as { url?: unknown };
  const start = typeof input.url === "string" && input.url.length <= 2000 ? safeUrl(input.url.trim()) : null;
  if (!start) return Response.json({ message: "Isi QR bukan tautan web yang bisa dibuka." }, { status: 422 });

  /** null = tersimpan; selain itu status & pesan galat dari API (422 = berkas dinilai rusak). */
  const attach = async (type: string, body: Uint8Array) => {
    const res = await fetch(`${API_URL}/v1/staff/quick-registrations/${id}/files`, { method: "POST", cache: "no-store", headers: { authorization: `Bearer ${token}`, "content-type": type }, body: body as BodyInit });
    if (res.ok) return null;
    return { status: res.status, message: ((await res.json().catch(() => ({}))) as { message?: string }).message ?? "Berkas belum tersimpan." };
  };

  // Tautan dari QR selalu dicatat di data pasien, berhasil atau tidak fotonya ditarik.
  await fetch(`${API_URL}/v1/staff/quick-registrations/${id}/links`, { method: "POST", cache: "no-store", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ url: start.href, label: reportLabel(start) }) }).catch(() => null);

  try {
    const first = await grab(start, MAX_BYTES);
    if (!first) return Response.json({ added: 0, link: start.href, message: "Tautan terbaca, tetapi halamannya tidak bisa dibuka dari AEVIA." });
    if (IMG.has(first.type) || first.type === "application/pdf") {
      const err = await attach(first.type, first.body);
      return Response.json({ added: err ? 0 : 1, link: start.href, message: err?.message });
    }
    if (first.body.byteLength > MAX_HTML) return Response.json({ added: 0, link: start.href, message: "Halaman hasil terlalu besar untuk dibaca." });
    const links = imageLinks(new TextDecoder().decode(first.body), first.url);
    let added = 0;
    /** Gambar yang dinilai rusak (422) dilewati agar sisa foto tetap ditarik. */
    let skipped = 0;
    let err: string | null = null;
    for (const u of links) {
      if (added >= MAX_PULL) break;
      const img = await grab(u, MAX_BYTES).catch(() => null);
      if (!img || !IMG.has(img.type) || img.body.byteLength < MIN_PHOTO) continue;
      const fail = await attach(img.type, img.body);
      if (fail?.status === 422) {
        skipped++;
        continue;
      }
      if (fail) {
        err = fail.message;
        break;
      }
      added++;
    }
    const skipNote = skipped ? `${skipped} gambar dari halaman hasil dilewati karena tampak rusak.` : null;
    const message = [err ?? (added ? null : "Tautan terbaca, tetapi foto di halaman itu belum bisa ditarik otomatis."), skipNote].filter((s): s is string => Boolean(s)).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(" ");
    return Response.json({ added, skipped, link: start.href, message: message || undefined });
  } catch {
    return Response.json({ added: 0, link: start.href, message: "Tautan terbaca, tetapi halamannya tidak merespons." });
  }
}
