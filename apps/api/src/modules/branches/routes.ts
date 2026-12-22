import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  MAX_QUICK_FILE_BYTES,
  QUICK_FILE_TYPES,
  errorSchema,
  quickFileSchema,
  publicUploadInfoSchema,
  publicUploadReceiptSchema,
  uploadLinkSchema,
  quickFileUpdateSchema,
  quickLinkInputSchema,
  recommendationTemplatesSchema,
  recommendationTemplatesViewSchema,
  staffQuickIntakeSchema,
  publicBranchListSchema,
  quickRegistrationInputSchema,
  quickRegistrationListQuerySchema,
  quickRegistrationReceiptSchema,
  quickRegistrationUpdateSchema,
  staffQuickRegistrationListSchema,
  patientAnalysisListSchema,
  staffQuickRegistrationSchema,
  patientAccountSearchQuerySchema,
  patientAccountListSchema,
  quickAccountLinkSchema,
  activeBodySchema,
  branchInputSchema,
  staffBranchListSchema,
  staffBranchSchema,
} from "@aevia/core";
import { timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { requireRole } from "../auth/guard";
import { verifyToken } from "../auth/tokens";
import { AuthError } from "../auth/otp";
import type { AuthCtx } from "../auth/service";
import type { StorageProvider } from "../../storage";
import { TokenBucketLimiter } from "../integrations/rate-limit";
import * as svc from "./service";
import * as admin from "./admin";

/**
 * IP klien untuk pembatas laju. Header x-aevia-client-ip (diteruskan web/console) HANYA dipercaya bila disertai
 * x-aevia-client-ip-secret yang sama dengan env CLIENT_IP_SECRET. Tanpa itu: cf-connecting-ip, lalu req.ip.
 * `trusted` = IP berasal dari web/console yang terbukti (secret cocok), jadi mewakili satu pengunjung.
 * Tanpa secret, panggilan web→API (Worker ke Worker) tiba dari alamat keluar yang sama untuk SEMUA pengunjung, jadi
 * IP itu tidak mewakili pengunjung: pembatas IP dilonggarkan (hanya pagar banjir) dan pagar per nomor tetap berlaku.
 */
function clientIp(req: FastifyRequest): { ip: string; trusted: boolean } {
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
const slugParam = z.object({ slug: z.string().min(1).max(64) });
const idParam = z.object({ id: z.uuid() });
const fileParam = z.object({ fileId: z.uuid() });
const tokenParam = z.object({ token: z.string().min(20).max(64) });

/** Cabang klinik + Form Cepat. Publik: daftar cabang & kirim pendaftaran. Staf: daftar & ubah status. */
export const branchRoutes: FastifyPluginAsyncZod<{ ctx: AuthCtx; storage: StorageProvider }> = async (app, { ctx, storage }) => {
  const guard = requireRole(ctx.secret, ctx.now, "professional", "clinic_admin");
  // Pagar kasar anti-spam per IP (memori proses; lihat catatan di rate-limit.ts): 10 kiriman, isi ulang 1/menit.
  const limiter = new TokenBucketLimiter({ capacity: 10, perSecond: 1 / 60 });
  // IP tak terbukti mewakili pengunjung (CLIENT_IP_SECRET kosong/tidak cocok): longgar agar pengunjung sah tidak saling mengunci.
  const looseLimiter = new TokenBucketLimiter({ capacity: 60, perSecond: 1 });
  // Pagar per nomor WhatsApp (tidak bergantung IP): 5 kiriman, isi ulang 1 per 5 menit.
  // Pencarian akun pasien per staf (mencegah penelusuran email massal): 30, isi ulang 1 per 2 detik.
  const searchLimiter = new TokenBucketLimiter({ capacity: 30, perSecond: 0.5 });
  const phoneLimiter = new TokenBucketLimiter({ capacity: 5, perSecond: 1 / 300 });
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
      const { ip, trusted } = clientIp(req);
      const nowMs = ctx.now().getTime();
      const lim = (trusted ? limiter : looseLimiter).take(`${ip}:${req.params.slug}`, nowMs);
      const limPhone = lim.ok ? phoneLimiter.take(`${req.params.slug}:${req.body.phone}`, nowMs) : lim;
      const blocked = !lim.ok ? lim : !limPhone.ok ? limPhone : null;
      if (blocked && !blocked.ok) {
        reply.header("retry-after", String(blocked.retryAfterSeconds));
        throw new AuthError(429, "too_many_requests", !lim.ok ? "Terlalu banyak pendaftaran dari jaringan ini. Silakan coba lagi beberapa menit lagi." : "Nomor ini sudah beberapa kali didaftarkan. Silakan coba lagi beberapa menit lagi.");
      }
      // Token pasien opsional: pendaftar yang login boleh menautkan kunjungan ke akunnya sendiri (lihat linkContact).
      const h = req.headers.authorization;
      const pr = h?.startsWith("Bearer ") ? await verifyToken(ctx.secret, h.slice(7), ctx.now()) : null;
      const patient = pr && pr.role === "patient" && pr.clinic_id ? { id: pr.sub, clinicId: pr.clinic_id } : null;
      return reply.code(201).send(await svc.submitQuickRegistration(ctx.db, req.params.slug, req.body, ctx.now(), false, patient));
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
    "/v1/staff/quick-registrations/:id/links",
    { schema: { tags: ["cabang"], summary: "Tambah tautan laporan (mis. dari QR alat skin analyzer).", params: idParam, body: quickLinkInputSchema, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.addQuickLink(sc(req), req.params.id, req.body),
  );
  app.post(
    "/v1/staff/quick-registrations/:id/share",
    { schema: { tags: ["cabang"], summary: "Bagikan hasil analisa ke pasien (pasien baru bisa melihatnya sesudah ini). Dicatat siapa dan kapan.", params: idParam, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.setQuickShared(sc(req), req.params.id, true),
  );
  app.delete(
    "/v1/staff/quick-registrations/:id/share",
    { schema: { tags: ["cabang"], summary: "Tarik kembali hasil yang sudah dibagikan; pasien tidak melihatnya lagi.", params: idParam, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.setQuickShared(sc(req), req.params.id, false),
  );
  app.get(
    "/v1/staff/patient-accounts",
    { schema: { tags: ["cabang"], summary: "Cari akun pasien klinik ini lewat email (untuk menautkan kunjungan).", querystring: patientAccountSearchQuerySchema, response: { 200: patientAccountListSchema } }, preHandler: guard },
    async (req, reply) => {
      const lim = searchLimiter.take(req.principal!.sub, ctx.now().getTime());
      if (!lim.ok) {
        reply.header("retry-after", String(lim.retryAfterSeconds));
        throw new AuthError(429, "too_many_requests", "Terlalu banyak pencarian akun. Coba lagi sebentar lagi.");
      }
      return svc.searchPatientAccounts(sc(req), req.query.q);
    },
  );
  app.put(
    "/v1/staff/quick-registrations/:id/account",
    { schema: { tags: ["cabang"], summary: "Tautkan kunjungan ke akun pasien. Tidak membagikan hasil; kunjungan yang sudah tertaut ke akun lain ditolak (409).", params: idParam, body: quickAccountLinkSchema, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.linkQuickAccount(sc(req), req.params.id, req.body.patient_id),
  );
  app.delete(
    "/v1/staff/quick-registrations/:id/account",
    { schema: { tags: ["cabang"], summary: "Lepas tautan kunjungan dari akun pasien.", params: idParam, response: { 200: staffQuickRegistrationSchema } }, preHandler: guard },
    async (req) => svc.unlinkQuickAccount(sc(req), req.params.id),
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
  // Tautan/QR unggah dari HP: staf membuat tautan; siapa pun yang memegang tautan (mis. tablet analyzer) bisa mengunggah sampai kedaluwarsa.
  const upLimiter = new TokenBucketLimiter({ capacity: 30, perSecond: 1 / 10 });
  const upLooseLimiter = new TokenBucketLimiter({ capacity: 200, perSecond: 2 });
  app.post(
    "/v1/staff/quick-registrations/:id/upload-link",
    { schema: { tags: ["cabang"], summary: "Buat tautan/QR unggah hasil analisa dari HP (berlaku 2 jam).", params: idParam, response: { 201: uploadLinkSchema, 404: errorSchema } }, preHandler: guard },
    async (req, reply) => reply.code(201).send(await svc.createUploadLink({ ...sc(req), secret: ctx.secret }, req.params.id)),
  );
  app.get(
    "/v1/upload-links/:token",
    { schema: { tags: ["cabang"], summary: "Info tautan unggah (publik, tanpa login).", params: tokenParam, response: { 200: publicUploadInfoSchema, 404: errorSchema, 410: errorSchema } } },
    async (req, reply) => {
      reply.header("cache-control", "no-store");
      return svc.uploadLinkInfo(ctx.db, ctx.secret, req.params.token, ctx.now());
    },
  );
  app.post(
    "/v1/upload-links/:token/files",
    { schema: { tags: ["cabang"], summary: "Unggah satu berkas lewat tautan (publik, tanpa login).", params: tokenParam, response: { 201: publicUploadReceiptSchema, 404: errorSchema, 410: errorSchema } }, bodyLimit: MAX_QUICK_FILE_BYTES + 1024 },
    async (req, reply) => {
      const { ip, trusted } = clientIp(req);
      const lim = (trusted ? upLimiter : upLooseLimiter).take(`${ip}:upload`, ctx.now().getTime());
      if (!lim.ok) {
        reply.header("retry-after", String(lim.retryAfterSeconds));
        throw new AuthError(429, "too_many_requests", "Terlalu banyak unggahan dari perangkat ini. Coba lagi sebentar lagi.");
      }
      if (!(req.body instanceof Uint8Array)) throw new AuthError(415, "unsupported_type", "Kirim berkas sebagai isi permintaan dengan content-type gambar atau PDF.");
      return reply.code(201).send(await svc.uploadViaLink(ctx.db, ctx.secret, storage, req.params.token, req.body, ctx.now()));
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
  // ---- Admin klinik: kelola cabang (tanpa hapus; nonaktifkan saja). Slug dibuat dari nama lalu tetap. ----
  const clinicAdmin = requireRole(ctx.secret, ctx.now, "clinic_admin");
  const ac = (req: { principal?: { sub: string; clinic_id: string | null } }) => ({ db: ctx.db, clinicId: req.principal!.clinic_id!, actorId: req.principal!.sub, now: ctx.now() });
  app.get(
    "/v1/staff/branches",
    { schema: { tags: ["cabang"], summary: "Semua cabang klinik, termasuk yang nonaktif (admin klinik).", response: { 200: staffBranchListSchema } }, preHandler: clinicAdmin },
    async (req) => ({ branches: await admin.listBranches(ac(req)) }),
  );
  app.post(
    "/v1/staff/branches",
    { schema: { tags: ["cabang"], summary: "Tambah cabang (admin klinik). Slug dibuat dari nama dan tidak berubah sesudahnya.", body: branchInputSchema, response: { 201: staffBranchSchema, 409: errorSchema } }, preHandler: clinicAdmin },
    async (req, reply) => reply.code(201).send(await admin.createBranch(ac(req), req.body)),
  );
  app.put(
    "/v1/staff/branches/:id",
    { schema: { tags: ["cabang"], summary: "Ubah isian cabang (admin klinik). Slug tetap agar QR yang sudah dicetak tetap berlaku.", params: idParam, body: branchInputSchema, response: { 200: staffBranchSchema, 404: errorSchema } }, preHandler: clinicAdmin },
    async (req) => admin.updateBranch(ac(req), req.params.id, req.body),
  );
  app.patch(
    "/v1/staff/branches/:id",
    { schema: { tags: ["cabang"], summary: "Aktifkan/nonaktifkan cabang (admin klinik). Cabang nonaktif tidak tampil di Form Cepat.", params: idParam, body: activeBodySchema, response: { 200: staffBranchSchema, 404: errorSchema } }, preHandler: clinicAdmin },
    async (req) => admin.setBranchActive(ac(req), req.params.id, req.body.active),
  );
  // Pasien: hasil analisa miliknya sendiri, hanya-baca. clinic_id dan patient_id selalu dari token, bukan dari permintaan.
  const patientGuard = requireRole(ctx.secret, ctx.now, "patient");
  const pc = (req: { principal?: { sub: string; clinic_id: string | null } }) => ({ db: ctx.db, clinicId: req.principal!.clinic_id!, patientId: req.principal!.sub });
  app.get(
    "/v1/me/analysis-results",
    { schema: { tags: ["cabang"], summary: "Hasil analisa kulit milik pasien yang login (foto, catatan, rekomendasi dokter). Hanya-baca.", response: { 200: patientAnalysisListSchema } }, preHandler: patientGuard },
    async (req, reply) => {
      reply.header("cache-control", "private, no-store");
      return { results: await svc.listPatientAnalyses(pc(req)) };
    },
  );
  app.get(
    "/v1/me/analysis-files/:fileId",
    { schema: { tags: ["cabang"], summary: "Buka satu foto/berkas hasil analisa milik pasien yang login; berkas orang lain → 404.", params: fileParam }, preHandler: patientGuard },
    async (req, reply) => {
      const f = await svc.readPatientAnalysisFile({ ...pc(req), storage }, req.params.fileId);
      return reply
        .header("content-type", f.contentType)
        .header("cache-control", "private, no-store")
        .header("x-content-type-options", "nosniff")
        .header("content-disposition", "inline")
        .send(Buffer.from(f.data));
    },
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
