import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  errorSchema,
  publicBranchListSchema,
  quickRegistrationInputSchema,
  quickRegistrationListQuerySchema,
  quickRegistrationReceiptSchema,
  quickRegistrationUpdateSchema,
  staffQuickRegistrationListSchema,
  staffQuickRegistrationSchema,
} from "@aevia/core";
import { requireRole } from "../auth/guard";
import { AuthError } from "../auth/otp";
import type { AuthCtx } from "../auth/service";
import { TokenBucketLimiter } from "../integrations/rate-limit";
import * as svc from "./service";

const slugParam = z.object({ slug: z.string().min(1).max(64) });
const idParam = z.object({ id: z.uuid() });

/** Cabang klinik + Form Cepat. Publik: daftar cabang & kirim pendaftaran. Staf: daftar & ubah status. */
export const branchRoutes: FastifyPluginAsyncZod<{ ctx: AuthCtx }> = async (app, { ctx }) => {
  const guard = requireRole(ctx.secret, ctx.now, "professional", "clinic_admin");
  // Pagar kasar anti-spam per IP (memori proses; lihat catatan di rate-limit.ts): 10 kiriman, isi ulang 1/menit.
  const limiter = new TokenBucketLimiter({ capacity: 10, perSecond: 1 / 60 });
  const sc = (req: { principal?: { sub: string; clinic_id: string | null } }) => ({ db: ctx.db, clinicId: req.principal!.clinic_id!, staffId: req.principal!.sub, now: ctx.now() });

  app.get(
    "/v1/clinics/:slug/branches",
    { schema: { tags: ["cabang"], summary: "Daftar cabang aktif klinik (publik).", params: slugParam, response: { 200: publicBranchListSchema, 404: errorSchema } } },
    async (req) => ({ branches: await svc.listPublicBranches(ctx.db, req.params.slug) }),
  );
  app.post(
    "/v1/clinics/:slug/quick-registrations",
    { schema: { tags: ["cabang"], summary: "Kirim Form Cepat (tanpa login). Membuat/menautkan kontak CRM lewat nomor WhatsApp.", params: slugParam, body: quickRegistrationInputSchema, response: { 201: quickRegistrationReceiptSchema } } },
    async (req, reply) => {
      // Web pasien meneruskan IP pengunjung (server action Next memanggil API dari IP servernya sendiri).
      const fwd = req.headers["x-aevia-client-ip"];
      const ip = (typeof fwd === "string" && fwd.length <= 64 ? fwd.split(",")[0]!.trim() : "") || req.ip;
      const lim = limiter.take(`${ip}:${req.params.slug}`, ctx.now().getTime());
      if (!lim.ok) {
        reply.header("retry-after", String(lim.retryAfterSeconds));
        throw new AuthError(429, "too_many_requests", "Terlalu banyak pendaftaran dari perangkat ini. Silakan coba lagi beberapa menit lagi.");
      }
      return reply.code(201).send(await svc.submitQuickRegistration(ctx.db, req.params.slug, req.body, ctx.now()));
    },
  );
  app.get(
    "/v1/staff/quick-registrations",
    { schema: { tags: ["cabang"], querystring: quickRegistrationListQuerySchema, response: { 200: staffQuickRegistrationListSchema } }, preHandler: guard },
    async (req) => svc.listQuickRegistrations(sc(req), req.query),
  );
  app.patch(
    "/v1/staff/quick-registrations/:id",
    { schema: { tags: ["cabang"], params: idParam, body: quickRegistrationUpdateSchema, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.updateQuickRegistration(sc(req), req.params.id, req.body),
  );
};
