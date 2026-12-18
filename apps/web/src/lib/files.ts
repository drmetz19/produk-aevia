/**
 * URL berkas yang bisa dijangkau BROWSER. API mengembalikan path relatif (mis. /v1/clinics/…/logo) untuk driver
 * penyimpanan sendiri; tanpa awalan ini <img> mengarah ke host web, bukan API. Sama dengan publicFileUrl di console.
 */
export function publicFileUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  return `${process.env.API_PUBLIC_URL ?? process.env.API_URL ?? "http://localhost:4000"}${url}`;
}
