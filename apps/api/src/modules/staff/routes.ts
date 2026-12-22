import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  acceptBodySchema,
  assignableStaffSchema,
  consultationUpdateBodySchema,
  patientDetailSchema,
  queueSchema,
  requestSchema,
  staffConsultationSchema,
} from "@aevia/core";
import { requireRole } from "../auth/guard";
import type { AuthCtx } from "../auth/service";
import { acceptRequest, assignableStaff, patientDetail, queue, updateConsultation } from "./service";

const idParam = z.object({ id: z.uuid() });

export const staffRoutes: FastifyPluginAsyncZod<{ ctx: AuthCtx }> = async (app, { ctx }) => {
  const guard = requireRole(ctx.secret, ctx.now, "professional", "clinic_admin");
  const c = (req: { principal?: { sub: string; clinic_id: string | null; role: string } }) => ({
    db: ctx.db,
    clinicId: req.principal!.clinic_id!,
    staffId: req.principal!.sub,
    role: req.principal!.role,
    now: ctx.now(),
  });

  app.get("/v1/staff/queue", { schema: { response: { 200: queueSchema } }, preHandler: guard }, async (req) => ({
    items: await queue(c(req)),
  }));
  app.get(
    "/v1/staff/patients/:id",
    { schema: { params: idParam, response: { 200: patientDetailSchema } }, preHandler: guard },
    async (req) => patientDetail(c(req), req.params.id),
  );
  app.post(
    "/v1/staff/consultation-requests/:id/accept",
    { schema: { params: idParam, body: acceptBodySchema, response: { 200: requestSchema } }, preHandler: guard },
    async (req) => acceptRequest(c(req), req.params.id, req.body),
  );
  app.get(
    "/v1/staff/assignable-staff",
    { schema: { summary: "Daftar staf yang dapat ditugaskan menjalankan konsultasi (profesional aktif).", response: { 200: assignableStaffSchema } }, preHandler: guard },
    async (req) => ({ staff: await assignableStaff(c(req)) }),
  );
  // Admin klinik, atau profesional yang sedang ditugaskan, dapat mengganti staf/jadwal/tautan. Tercatat di audit.
  app.patch(
    "/v1/staff/consultations/:id",
    {
      schema: {
        summary: "Ubah staf yang ditugaskan, jadwal, atau tautan pertemuan. Hanya isian yang dikirim yang berubah.",
        params: idParam,
        body: consultationUpdateBodySchema,
        response: { 200: staffConsultationSchema },
      },
      preHandler: guard,
    },
    async (req) => updateConsultation(c(req), req.params.id, req.body),
  );
};
