import { auditLogs } from "./schema";
import type { Tenant } from "./tenant";

export interface AuditEntry {
  actorType: "staff" | "patient" | "system" | "api" | "mcp";
  actorId: string | null;
  entity: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
  at?: Date;
}

/** Builder insert audit (belum dieksekusi) — kirim dalam `t.batch([...])` yang sama dengan perubahannya. */
export const auditInsert = (t: Tenant, e: AuditEntry) =>
  t.insert(auditLogs, { actorType: e.actorType, actorId: e.actorId, entity: e.entity, entityId: e.entityId, action: e.action, before: e.before ?? null, after: e.after ?? null, at: e.at ?? new Date() });
