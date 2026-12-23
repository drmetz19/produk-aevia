import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  MAX_BRAND_ASSET_BYTES,
  activeBodySchema,
  clinicSignupReceiptSchema,
  clinicSignupSchema,
  joinCodeCreateSchema,
  joinCodeCreatedSchema,
  joinCodeViewSchema,
  signupStatusSchema,
  staffJoinReceiptSchema,
  staffJoinSchema,
  adminClinicListSchema,
  adminClinicSchema,
  assistantNameSchema,
  assistantQueueSchema,
  assistantReviewSchema,
  brandSettingsSchema,
  brandUpdateSchema,
  createClinicSchema,
  domainVerifyBodySchema,
  hostnameSchema,
  inviteBodySchema,
  llmBodySchema,
  llmUsageSchema,
  programInputSchema,
  voucherInputSchema,
  resolveDomainSchema,
  staffProgramListSchema,
  staffProgramSchema,
  staffVoucherListSchema,
  staffVoucherSchema,
  teamListSchema,
  teamMemberSchema,
} from "@aevia/core";
import { AuthError } from "../auth/otp";
import { requireRole } from "../auth/guard";
import type { AuthCtx } from "../auth/service";
import { sendInviteLinkSafely } from "../auth/password";
import type { StorageProvider } from "../../storage";
import { llmUsage30d } from "../llm/engine";
import * as admin from "./admin";
import * as brand from "./brand";
import * as prog from "./programs";
import * as team from "./team";
import * as signup from "./signup";
import { TokenBucketLimiter } from "../integrations/rate-limit";
import { clientIp } from "../integrations/client-ip";
import * as vouch from "./vouchers";

const idParam = z.object({ id: z.uuid() });
const slugParam = z.object({ slug: z.string().min(1).max(64) });

export const settingsRoutes: FastifyPluginAsyncZod<{ ctx: AuthCtx; storage: StorageProvider; llmAvailable: () => boolean; selfSignup: () => boolean; staffJoinCode: () => boolean }> = async (app, { ctx, storage, llmAvailable, selfSignup, staffJoinCode }) => {
  const clinicAdmin = requireRole(ctx.secret, ctx.now, "clinic_admin");
  const platformAdmin = requireRole(ctx.secret, ctx.now, "aevia_admin");
  const sc = (req: { principal?: { sub: string; clinic_id: string | null } }) => ({
    db: ctx.db,
    storage,
    clinicId: req.principal!.clinic_id!,
    actorId: req.principal!.sub,
    now: ctx.now(),
    llmAvailable: llmAvailable(),
  });

  // Unggah aset merek: biner image/*, maks. 1 MB.
  app.addContentTypeParser(["image/jpeg", "image/png", "image/webp"], { parseAs: "buffer", bodyLimit: MAX_BRAND_ASSET_BYTES + 1024 }, (_req, body, done) => done(null, body));
  const bin = (req: { body: unknown }) => {
    if (!Buffer.isBuffer(req.body)) throw new AuthError(415, "unsupported_type", "Format gambar belum didukung. Gunakan PNG atau WebP.");
    return req.body;
  };
  const assetBody = { bodyLimit: MAX_BRAND_ASSET_BYTES + 1024 };

  // ---- Publik ----
  app.get("/v1/clinics/:slug/assets/:kind", { schema: { params: slugParam.extend({ kind: z.enum(["logo", "avatar"]) }) } }, async (req, reply) => {
    const a = await brand.publicAsset(ctx.db, storage, req.params.slug, req.params.kind);
    if (!a) throw new AuthError(404, "asset_not_found", "Gambar ini belum ditemukan.");
    return reply
      .header("content-type", a.contentType)
      .header("cache-control", "public, max-age=300")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; sandbox")
      .send(a.data);
  });
  app.get(
    "/v1/domains/resolve",
    { schema: { querystring: z.object({ host: hostnameSchema }), response: { 200: resolveDomainSchema } } },
    async (req) => {
      const hit = await admin.resolveDomain(ctx.db, req.query.host);
      if (!hit) throw new AuthError(404, "domain_unknown", "Domain ini belum terhubung ke klinik mana pun.");
      return hit;
    },
  );

  // ---- Publik: pendaftaran klinik mandiri & gabung dengan kode undangan ----
  // Pembatas laju di memori isolate (pagar kasar; lihat rate-limit.ts). Batas ketat per IP berlaku untuk IP pengunjung yang
  // diteruskan console dengan CLIENT_IP_SECRET DAN untuk panggilan langsung dari internet (cf-connecting-ip = IP penelepon).
  // Batas longgar hanya untuk Worker-ke-Worker tanpa secret (semua pengunjung console berbagi satu alamat keluar Workers).
  const HOUR = 3600;
  const limits = {
    // setiap percobaan (termasuk 409 slug/email terpakai) dihitung: membatasi penelusuran email terdaftar
    signupTry: new TokenBucketLimiter({ capacity: 10, perSecond: 10 / HOUR }),
    signupTryLoose: new TokenBucketLimiter({ capacity: 60, perSecond: 60 / HOUR }),
    // klinik yang benar-benar dibuat: 3 per IP per jam (token dikembalikan bila pendaftaran gagal)
    signupMade: new TokenBucketLimiter({ capacity: 3, perSecond: 3 / HOUR }),
    signupMadeLoose: new TokenBucketLimiter({ capacity: 20, perSecond: 20 / HOUR }),
    joinIp: new TokenBucketLimiter({ capacity: 10, perSecond: 10 / HOUR }),
    joinIpLoose: new TokenBucketLimiter({ capacity: 60, perSecond: 60 / HOUR }),
    joinCode: new TokenBucketLimiter({ capacity: 20, perSecond: 20 / HOUR }),
  };
  const tooMany = (reply: { header: (k: string, v: string) => unknown }, r: { ok: false; retryAfterSeconds: number }, message: string) => {
    reply.header("retry-after", String(r.retryAfterSeconds));
    return new AuthError(429, "too_many_requests", message);
  };
  const notFound = () => new AuthError(404, "not_found", "Halaman yang Anda cari belum ditemukan.");
  const SIGNUP_LIMIT = "Terlalu banyak pendaftaran dari jaringan ini. Silakan coba lagi dalam satu jam.";

  app.get("/v1/public/clinic-signup", { schema: { tags: ["daftar"], summary: "Apakah pendaftaran klinik mandiri dibuka (penanda SELF_SIGNUP).", response: { 200: signupStatusSchema } } }, async () => ({ open: selfSignup() }));
  app.post(
    "/v1/public/clinic-signup",
    { schema: { tags: ["daftar"], summary: "Daftarkan klinik baru (tanpa login). Pendaftar menjadi admin klinik; link atur password dikirim ke email.", body: clinicSignupSchema, response: { 201: clinicSignupReceiptSchema } } },
    async (req, reply) => {
      if (!selfSignup()) throw notFound();
      const { ip, source } = clientIp(req);
      const strict = source !== "worker";
      const nowMs = ctx.now().getTime();
      const tryLim = (strict ? limits.signupTry : limits.signupTryLoose).take(ip, nowMs);
      if (!tryLim.ok) throw tooMany(reply, tryLim, SIGNUP_LIMIT);
      const made = strict ? limits.signupMade : limits.signupMadeLoose;
      const madeLim = made.take(ip, nowMs);
      if (!madeLim.ok) throw tooMany(reply, madeLim, SIGNUP_LIMIT);
      let clinic;
      try {
        clinic = await signup.selfSignupClinic(ctx.db, ctx.now(), req.body);
      } catch (e) {
        made.refund(ip);
        throw e;
      }
      const sent = await sendInviteLinkSafely(ctx, req.body.email);
      return reply.code(201).send({
        slug: clinic.slug,
        name: clinic.name,
        email_sent: sent,
        message: sent
          ? "Klinik Anda sudah terdaftar. Cek email Anda untuk membuat password; halaman klinik tampil untuk pasien setelah password dibuat."
          : "Klinik Anda sudah terdaftar, tetapi email belum terkirim. Gunakan \"Lupa atau belum punya password?\" di halaman masuk untuk meminta link baru.",
      });
    },
  );
  app.get("/v1/public/staff-join", { schema: { tags: ["daftar"], summary: "Apakah gabung dengan kode undangan dibuka (penanda STAFF_JOIN_CODE).", response: { 200: signupStatusSchema } } }, async () => ({ open: staffJoinCode() }));
  app.post(
    "/v1/public/staff-join",
    { schema: { tags: ["daftar"], summary: "Bergabung ke klinik dengan kode undangan (tanpa login). Link atur password dikirim ke email.", body: staffJoinSchema, response: { 201: staffJoinReceiptSchema } } },
    async (req, reply) => {
      if (!staffJoinCode()) throw notFound();
      const { ip, source } = clientIp(req);
      const nowMs = ctx.now().getTime();
      const ipLim = (source !== "worker" ? limits.joinIp : limits.joinIpLoose).take(ip, nowMs);
      if (!ipLim.ok) throw tooMany(reply, ipLim, "Terlalu banyak percobaan dari jaringan ini. Silakan coba lagi nanti.");
      const codeLim = limits.joinCode.take(signup.joinCodeKey(ctx.secret, req.body.code), nowMs);
      if (!codeLim.ok) throw tooMany(reply, codeLim, "Kode ini sudah terlalu sering dipakai dalam waktu singkat. Silakan coba lagi nanti.");
      const joined = await signup.joinWithCode(ctx.db, ctx.secret, ctx.now(), req.body);
      const sent = await sendInviteLinkSafely(ctx, joined.email);
      return reply.code(201).send({
        clinic_name: joined.clinic_name,
        clinic_slug: joined.clinic_slug,
        role: joined.role,
        email_sent: sent,
        message: sent
          ? `Anda sudah tergabung di ${joined.clinic_name}. Cek email Anda untuk membuat password.`
          : `Anda sudah tergabung di ${joined.clinic_name}, tetapi email belum terkirim. Gunakan "Lupa atau belum punya password?" di halaman masuk untuk meminta link baru.`,
      });
    },
  );

  // ---- Admin klinik: brand ----
  app.get("/v1/staff/brand", { schema: { response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.getBrand(sc(req)));
  app.put("/v1/staff/brand", { schema: { body: brandUpdateSchema, response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.updateBrand(sc(req), req.body));
  app.post("/v1/staff/brand/logo", { ...assetBody, schema: { response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.uploadLogo(sc(req), bin(req)));
  app.delete("/v1/staff/brand/logo", { schema: { response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.removeLogo(sc(req)));
  app.put("/v1/staff/brand/assistant", { schema: { body: assistantNameSchema, response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.proposeAssistantName(sc(req), req.body.name));
  app.post("/v1/staff/brand/assistant-avatar", { ...assetBody, schema: { response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.proposeAssistantAvatar(sc(req), bin(req)));
  app.get("/v1/staff/brand/pending-avatar", { schema: { summary: "Berkas avatar usulan (admin klinik)." }, preHandler: clinicAdmin }, async (req, reply) => {
    const a = await brand.pendingAvatarBytes({ db: ctx.db, storage }, req.principal!.clinic_id!);
    return reply.header("content-type", a.contentType).header("cache-control", "private, no-store").header("x-content-type-options", "nosniff").send(a.data);
  });
  app.get("/v1/staff/brand/llm-usage", { schema: { summary: "Pemakaian LLM 30 hari terakhir (jumlah panggilan, fallback, token).", response: { 200: llmUsageSchema } }, preHandler: clinicAdmin }, async (req) => llmUsage30d(ctx.db, req.principal!.clinic_id!, ctx.now()));
  app.put("/v1/staff/brand/llm", { schema: { body: llmBodySchema, response: { 200: brandSettingsSchema } }, preHandler: clinicAdmin }, async (req) => brand.setLlm(sc(req), req.body.enabled));

  // ---- Admin klinik: program ----
  app.get("/v1/staff/programs", { schema: { response: { 200: staffProgramListSchema } }, preHandler: clinicAdmin }, async (req) => ({ programs: await prog.listPrograms(sc(req)) }));
  app.post("/v1/staff/programs", { schema: { body: programInputSchema, response: { 201: staffProgramSchema } }, preHandler: clinicAdmin }, async (req, reply) =>
    reply.code(201).send(await prog.createProgram(sc(req), req.body)),
  );
  app.put("/v1/staff/programs/:id", { schema: { params: idParam, body: programInputSchema, response: { 200: staffProgramSchema } }, preHandler: clinicAdmin }, async (req) =>
    prog.updateProgram(sc(req), req.params.id, req.body),
  );
  app.delete("/v1/staff/programs/:id", { schema: { params: idParam, response: { 200: z.object({ ok: z.literal(true) }) } }, preHandler: clinicAdmin }, async (req) => {
    await prog.deleteProgram(sc(req), req.params.id);
    return { ok: true as const };
  });

  // ---- Admin klinik: voucher ----
  app.get("/v1/staff/vouchers", { schema: { response: { 200: staffVoucherListSchema } }, preHandler: clinicAdmin }, async (req) => ({ vouchers: await vouch.listVouchers(sc(req)) }));
  app.post("/v1/staff/vouchers", { schema: { body: voucherInputSchema, response: { 201: staffVoucherSchema } }, preHandler: clinicAdmin }, async (req, reply) =>
    reply.code(201).send(await vouch.createVoucher(sc(req), req.body)),
  );
  app.patch("/v1/staff/vouchers/:id", { schema: { params: idParam, body: activeBodySchema, response: { 200: staffVoucherSchema } }, preHandler: clinicAdmin }, async (req) =>
    vouch.setVoucherActive(sc(req), req.params.id, req.body.active),
  );

  // ---- Admin klinik: tim ----
  app.get("/v1/staff/team", { schema: { response: { 200: teamListSchema } }, preHandler: clinicAdmin }, async (req) => ({ members: await team.listTeam(sc(req)) }));
  app.post("/v1/staff/team", { schema: { body: inviteBodySchema, response: { 201: teamMemberSchema } }, preHandler: clinicAdmin }, async (req, reply) =>
    reply.code(201).send(await team.inviteStaff(sc(req), req.body).then(async (m) => (await sendInviteLinkSafely(ctx, m.email), m))),
  );
  const jc = (req: { principal?: { sub: string; clinic_id: string | null } }) => {
    if (!staffJoinCode()) throw notFound();
    return { ...sc(req), secret: ctx.secret };
  };
  app.get("/v1/staff/team/join-code", { schema: { summary: "Status kode undangan staf klinik ini (kode asli tidak pernah ditampilkan ulang). 404 bila STAFF_JOIN_CODE mati.", response: { 200: joinCodeViewSchema } }, preHandler: clinicAdmin }, async (req) => signup.getJoinCode(jc(req)));
  app.post("/v1/staff/team/join-code", { schema: { summary: "Buat kode undangan baru (menggantikan kode lama). Kode hanya tampil di jawaban ini.", body: joinCodeCreateSchema, response: { 201: joinCodeCreatedSchema } }, preHandler: clinicAdmin }, async (req, reply) =>
    reply.code(201).send(await signup.createJoinCode(jc(req), req.body)),
  );
  app.delete("/v1/staff/team/join-code", { schema: { summary: "Cabut kode undangan klinik ini.", response: { 200: joinCodeViewSchema } }, preHandler: clinicAdmin }, async (req) => signup.revokeJoinCode(jc(req)));
  app.put("/v1/staff/team/:id/active", { schema: { params: idParam, body: activeBodySchema, response: { 200: teamMemberSchema } }, preHandler: clinicAdmin }, async (req) =>
    team.setStaffActive(sc(req), req.params.id, req.body.active),
  );

  // ---- Admin AEVIA ----
  const ac = (req: { principal?: { sub: string } }) => ({ db: ctx.db, adminId: req.principal!.sub, now: ctx.now(), storage });
  app.get("/v1/admin/clinics", { schema: { response: { 200: adminClinicListSchema } }, preHandler: platformAdmin }, async () => ({ clinics: await admin.listClinics(ctx.db) }));
  app.post("/v1/admin/clinics", { schema: { body: createClinicSchema, response: { 201: adminClinicSchema } }, preHandler: platformAdmin }, async (req, reply) =>
    reply.code(201).send(await admin.createClinic(ac(req), req.body).then(async (c) => (await sendInviteLinkSafely(ctx, req.body.admin_email), c))),
  );
  app.put("/v1/admin/clinics/:id/domain", { schema: { params: idParam, body: domainVerifyBodySchema, response: { 200: adminClinicSchema } }, preHandler: platformAdmin }, async (req) =>
    admin.verifyDomain(ac(req), req.params.id, req.body.verified),
  );
  app.get("/v1/admin/assistants", { schema: { response: { 200: assistantQueueSchema } }, preHandler: platformAdmin }, async () => ({ items: await admin.assistantQueue(ctx.db) }));
  app.get("/v1/admin/assistants/:id/avatar", { schema: { params: idParam, summary: "Berkas avatar usulan (admin platform)." }, preHandler: platformAdmin }, async (req, reply) => {
    const a = await brand.pendingAvatarBytes({ db: ctx.db, storage }, req.params.id);
    return reply.header("content-type", a.contentType).header("cache-control", "private, no-store").header("x-content-type-options", "nosniff").send(a.data);
  });
  app.post("/v1/admin/assistants/:id/review", { schema: { params: idParam, body: assistantReviewSchema, response: { 200: adminClinicSchema } }, preHandler: platformAdmin }, async (req) =>
    admin.reviewAssistant(ac(req), req.params.id, req.body.decision, req.body.note),
  );
};
