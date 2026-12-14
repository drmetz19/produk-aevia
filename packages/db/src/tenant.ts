/**
 * Penjaga isolasi antarklinik untuk D1 (pengganti Row-Level Security Postgres).
 * Dipasang sebagai logger drizzle pada koneksi withTenant: dipanggil SEBELUM pernyataan dijalankan, dan melempar
 * galat bila pernyataan menyentuh tabel ber-clinic_id tanpa menyebut kolom clinic_id dengan nilai klinik ini.
 * Aturan ini sengaja ketat: SELECT/UPDATE/DELETE wajib menyaring clinic_id, INSERT wajib mengisinya.
 */

/** Tabel yang barisnya milik satu klinik (punya kolom clinic_id wajib). */
export const TENANT_TABLES = new Set([
  "clinic_settings",
  "patients",
  "consents",
  "staff",
  "assessments",
  "assessment_answers",
  "events",
  "programs",
  "consultation_requests",
  "consultations",
  "soap_notes",
  "skin_analyses",
  "skin_photos",
  "audit_logs",
  "prescriptions",
  "care_plans",
  "checkins",
  "reminders",
  "api_keys",
  "oauth_clients",
  "webhook_endpoints",
  "webhook_deliveries",
  "clinic_connectors",
  "connector_deliveries",
  "inbound_events",
  "external_context",
  "llm_calls",
  "contacts",
  "contact_stage_history",
  "vouchers",
  "voucher_redemptions",
  "clinic_branches",
  "quick_registrations",
  "quick_registration_files",
  "clinic_recommendation_templates",
]);

export class TenantGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantGuardError";
  }
}

const TABLE_RE = /\b(?:from|join|into|update)\s+"([a-z_]+)"/gi;

export function tenantTablesIn(query: string): string[] {
  const out = new Set<string>();
  for (const m of query.matchAll(TABLE_RE)) if (TENANT_TABLES.has(m[1]!)) out.add(m[1]!);
  return [...out];
}

export function assertTenantQuery(clinicId: string, query: string, params: unknown[]): void {
  const tables = tenantTablesIn(query);
  if (tables.length === 0) return;
  if (!/"clinic_id"/.test(query) || !params.includes(clinicId)) {
    throw new TenantGuardError(`Pernyataan ke ${tables.join(", ")} tidak menyaring clinic_id klinik aktif: ${query.slice(0, 160)}`);
  }
}
