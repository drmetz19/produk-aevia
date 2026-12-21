import { timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";

/**
 * IP klien untuk pembatas laju. Header x-aevia-client-ip (diteruskan web/console) HANYA dipercaya bila disertai
 * x-aevia-client-ip-secret yang sama dengan env CLIENT_IP_SECRET. Tanpa itu: cf-connecting-ip, lalu req.ip.
 * `trusted` = IP berasal dari web/console yang terbukti (secret cocok), jadi mewakili satu pengunjung.
 * Tanpa secret, panggilan web→API (Worker ke Worker) tiba dari alamat keluar yang sama untuk SEMUA pengunjung, jadi
 * IP itu tidak mewakili pengunjung: pembatas IP dilonggarkan (hanya pagar banjir) dan pagar per nomor tetap berlaku.
 */
export function clientIp(req: FastifyRequest): { ip: string; trusted: boolean } {
  const secret = process.env.CLIENT_IP_SECRET;
  const given = req.headers["x-aevia-client-ip-secret"];
  const fwd = req.headers["x-aevia-client-ip"];
  if (secret && typeof given === "string" && typeof fwd === "string" && fwd.length <= 64) {
    const a = Buffer.from(secret);
    const b = Buffer.from(given);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      const ip = fwd.split(",")[0]!.trim();
      if (ip) return { ip, trusted: true };
    }
  }
  const cf = req.headers["cf-connecting-ip"];
  return { ip: (typeof cf === "string" && cf.length <= 64 ? cf.trim() : "") || req.ip, trusted: false };
}
