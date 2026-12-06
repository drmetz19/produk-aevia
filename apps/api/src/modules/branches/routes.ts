import type { RoutePlugin } from "../../http/kernel";
import { z } from "zod";
import {
  MAX_QUICK_FILE_BYTES,
  QUICK_FILE_TYPES,
  errorSchema,
  quickFileSchema,
  quickFileUpdateSchema,
  recommendationTemplatesSchema,
  recommendationTemplatesViewSchema,
  staffQuickIntakeSchema,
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
import type { StorageProvider } from "../../storage";
import { TokenBucketLimiter } from "../integrations/rate-limit";
import * as svc from "./service";

const slugParam = z.object({ slug: z.string().min(1).max(64) });
const idParam = z.object({ id: z.uuid() });
const fileParam = z.object({ fileId: z.uuid() });

/** Cabang klinik + Form Cepat. Publik: daftar cabang & kirim pendaftaran. Staf: daftar & ubah status. */
export const branchRoutes: RoutePlugin<{ ctx: AuthCtx; storage: StorageProvider }> = async (app, { ctx, storage }) => {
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
  app.post(
    "/v1/staff/quick-registrations",
    { schema: { tags: ["cabang"], summary: "Form Cepat versi admin: nama, nomor WhatsApp, keluhan, cabang.", body: staffQuickIntakeSchema, response: { 201: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req, reply) => reply.code(201).send(await svc.staffQuickIntake(sc(req), req.body)),
  );

  // Hasil analisa kulit: badan permintaan = isi berkas mentah (bukan multipart). Jenis dicek ulang dari magic bytes.
  app.addContentTypeParser(Object.keys(QUICK_FILE_TYPES), { parseAs: "buffer", bodyLimit: MAX_QUICK_FILE_BYTES + 1024 }, (_req, body, done) => done(null, body));
  app.post(
    "/v1/staff/quick-registrations/:id/files",
    { schema: { tags: ["cabang"], summary: "Tempel hasil analisa kulit (JPG/PNG/WebP/PDF ≤ 10 MB).", params: idParam, response: { 201: quickFileSchema, 404: errorSchema } }, bodyLimit: MAX_QUICK_FILE_BYTES + 1024, preHandler: guard },
    async (req, reply) => {
      if (!(req.body instanceof Uint8Array)) throw new AuthError(415, "unsupported_type", "Kirim berkas sebagai isi permintaan dengan content-type gambar atau PDF.");
      return reply.code(201).send(await svc.attachQuickFile({ ...sc(req), storage }, req.params.id, req.body));
    },
  );
  app.get(
    "/v1/staff/quick-registration-files/:fileId",
    { schema: { tags: ["cabang"], params: fileParam }, preHandler: guard },
    async (req, reply) => {
      const f = await svc.readQuickFile({ ...sc(req), storage }, req.params.fileId);
      return reply
        .header("content-type", f.contentType)
        .header("cache-control", "private, no-store")
        .header("x-content-type-options", "nosniff")
        .header("content-disposition", "inline")
        .send(Buffer.from(f.data));
    },
  );
  app.patch(
    "/v1/staff/quick-registration-files/:fileId",
    { schema: { tags: ["cabang"], summary: "Ubah keterangan / anotasi foto hasil analisa.", params: fileParam, body: quickFileUpdateSchema, response: { 200: quickFileSchema } }, preHandler: guard },
    async (req) => svc.updateQuickFile(sc(req), req.params.fileId, req.body),
  );
  app.get(
    "/v1/staff/recommendation-templates",
    { schema: { tags: ["cabang"], summary: "Template rekomendasi hasil analisa milik klinik (bawaan bila belum diatur).", response: { 200: recommendationTemplatesViewSchema } }, preHandler: guard },
    async (req) => svc.getRecommendationTemplates(sc(req)),
  );
  app.put(
    "/v1/staff/recommendation-templates",
    { schema: { tags: ["cabang"], summary: "Atur template rekomendasi (admin klinik).", body: recommendationTemplatesSchema, response: { 200: recommendationTemplatesViewSchema } }, preHandler: requireRole(ctx.secret, ctx.now, "clinic_admin") },
    async (req) => svc.saveRecommendationTemplates(sc(req), req.body.items),
  );
  app.delete(
    "/v1/staff/quick-registration-files/:fileId",
    { schema: { tags: ["cabang"], params: fileParam }, preHandler: guard },
    async (req, reply) => {
      await svc.removeQuickFile({ ...sc(req), storage }, req.params.fileId);
      return reply.code(204).send();
    },
  );
};
