import { timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";

/**
 * Alamat keluar Cloudflare Workers. Subrequest fetch() dari Worker (mis. console/web → api.aevia.biz.id) tiba di
 * API dengan `cf-connecting-ip` = alamat ini, bukan IP pengunjung (dokumentasi Cloudflare, "Workers → Headers").
 * Header `cf-connecting-ip` diisi oleh tepi Cloudflare dan tidak bisa dipalsukan klien internet.
 */
export const WORKER_EGRESS_PREFIXES = ["2a06:98c0:3600:"];

/**
 * Asal IP klien untuk pembatas laju:
 * - `forwarded`: header x-aevia-client-ip dari web/console, dipercaya HANYA bila x-aevia-client-ip-secret sama dengan
 *   env CLIENT_IP_SECRET. Mewakili satu pengunjung.
 * - `worker`: permintaan Worker-ke-Worker tanpa secret yang cocok: `cf-connecting-ip` adalah alamat keluar Workers
 *   (atau tidak ada sama sekali: service binding/pemanggilan internal/uji lokal). IP ini dipakai bersama SEMUA
 *   pengunjung web/console (dan Worker lain), jadi hanya cocok untuk pagar banjir yang longgar.
 * - `direct`: dipanggil langsung dari internet; `cf-connecting-ip` adalah IP penelepon yang sebenarnya, jadi berlaku
 *   batas ketat per IP (sama dengan jalur console bertanda secret).
 * `trusted` dipertahankan untuk pemanggil lama (true hanya untuk `forwarded`).
 */
export type ClientIpSource = "forwarded" | "worker" | "direct";

export const isWorkerEgress = (ip: string) => {
  const v = ip.trim().toLowerCase();
  return WORKER_EGRESS_PREFIXES.some((p) => v.startsWith(p));
};

export function clientIp(req: FastifyRequest): { ip: string; trusted: boolean; source: ClientIpSource } {
  const secret = process.env.CLIENT_IP_SECRET;
  const given = req.headers["x-aevia-client-ip-secret"];
  const fwd = req.headers["x-aevia-client-ip"];
  if (secret && typeof given === "string" && typeof fwd === "string" && fwd.length <= 64) {
    const a = Buffer.from(secret);
    const b = Buffer.from(given);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      const ip = fwd.split(",")[0]!.trim();
      if (ip) return { ip, trusted: true, source: "forwarded" };
    }
  }
  const cfh = req.headers["cf-connecting-ip"];
  const cf = typeof cfh === "string" && cfh.length <= 64 ? cfh.trim() : "";
  // Di produksi setiap permintaan dari internet melewati tepi Cloudflare dan selalu membawa cf-connecting-ip.
  if (!cf) return { ip: req.ip, trusted: false, source: "worker" };
  return { ip: cf, trusted: false, source: isWorkerEgress(cf) ? "worker" : "direct" };
}
