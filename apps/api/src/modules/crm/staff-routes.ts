import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { newPatientIntakeSchema, staffContactCreatedSchema, staffContactListQuerySchema, staffContactListSchema, staffStageBodySchema } from "@aevia/core";
import { requireRole } from "../auth/guard";
import type { AuthCtx } from "../auth/service";
import * as svc from "./staff";

const idParam = z.object({ id: z.uuid() });
const one = z.object({ contact: staffContactCreatedSchema.shape.contact });
const maybe = z.object({ contact: staffContactCreatedSchema.shape.contact.nullable() });

/** Form Pasien Baru + daftarnya untuk staf klinik di console (admin klinik & profesional). */
export const crmStaffRoutes: FastifyPluginAsyncZod<{ ctx: AuthCtx }> = async (app, { ctx }) => {
  const guard = requireRole(ctx.secret, ctx.now, "professional", "clinic_admin");
  const sc = (req: { principal?: { sub: string; clinic_id: string | null } }) => ({ db: ctx.db, clinicId: req.principal!.clinic_id!, staffId: req.principal!.sub, now: ctx.now() });

  app.get("/v1/staff/contacts", { schema: { querystring: staffContactListQuerySchema, response: { 200: staffContactListSchema } }, preHandler: guard }, async (req) => svc.listRecent(sc(req), req.query));
  app.post("/v1/staff/contacts", { schema: { body: newPatientIntakeSchema, response: { 201: staffContactCreatedSchema } }, preHandler: guard }, async (req, reply) =>
    reply.code(201).send(await svc.createFromIntake(sc(req), req.body)),
  );
  app.get("/v1/staff/contacts/:id", { schema: { params: idParam, response: { 200: one } }, preHandler: guard }, async (req) => svc.getOne(sc(req), req.params.id));
  app.post("/v1/staff/contacts/:id/stage", { schema: { params: idParam, body: staffStageBodySchema, response: { 200: one } }, preHandler: guard }, async (req) => svc.setStage(sc(req), req.params.id, req.body));
  app.get("/v1/staff/patients/:id/intake", { schema: { params: idParam, response: { 200: maybe } }, preHandler: guard }, async (req) => svc.forPatient(sc(req), req.params.id));
};
