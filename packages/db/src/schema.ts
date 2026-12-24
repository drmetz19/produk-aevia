/**
 * Skema Cloudflare D1 (SQLite). Nama tabel/kolom mengikuti migrasi di migrations-d1.
 * - id uuid → text, diisi crypto.randomUUID() oleh aplikasi
 * - timestamptz → integer milidetik (Date di aplikasi)
 * - jsonb & text[] → text JSON
 * - boolean → integer 0/1
 * Isolasi antarklinik TIDAK lagi lewat RLS: setiap query wajib menyaring clinic_id (lihat tenant.ts).
 */
import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const clinics = sqliteTable("clinics", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline"),
  brandMode: text("brand_mode", { enum: ["cobrand", "whitelabel"] }).notNull().default("cobrand"),
  logoUrl: text("logo_url"),
  colors: text("colors", { mode: "json" }).$type<Record<string, string>>().notNull().$defaultFn(() => ({})),
  font: text("font"),
  assistantName: text("assistant_name").notNull().default("Sovia"),
  assistantNameStatus: text("assistant_name_status", { enum: ["pending", "approved", "rejected"] })
    .notNull()
    .default("approved"),
  avatarUrl: text("avatar_url"),
  customDomain: text("custom_domain").unique(),
  customDomainVerified: integer("custom_domain_verified", { mode: "boolean" }).notNull().default(false),
  logoKey: text("logo_key"),
  avatarKey: text("avatar_key"),
  pendingAssistantName: text("pending_assistant_name"),
  pendingAvatarKey: text("pending_avatar_key"),
  assistantReviewNote: text("assistant_review_note"),
  assistantSubmittedAt: integer("assistant_submitted_at", { mode: "timestamp_ms" }),
  llmEnabled: integer("llm_enabled", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const clinicSettings = sqliteTable(
  "clinic_settings",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value", { mode: "json" }).$type<unknown>().notNull().$defaultFn(() => ({})),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.key)],
);

export const patients = sqliteTable(
  "patients",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    globalSubjectId: text("global_subject_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.email)],
);

export const consents = sqliteTable(
  "consents",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
    scope: text("scope", { enum: ["assessment", "medical_record", "photos", "external_context"] }).notNull(),
    grantedAt: integer("granted_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.patientId, t.scope)],
);

export const staff = sqliteTable("staff", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["professional", "clinic_admin"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const platformAdmins = sqliteTable("platform_admins", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const otpCodes = sqliteTable("otp_codes", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  subjectType: text("subject_type", { enum: ["patient", "staff"] }).notNull(),
  clinicId: text("clinic_id").references(() => clinics.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** Password staf & admin platform (dipisah dari staff; hanya koneksi pemilik). */
export const staffCredentials = sqliteTable("staff_credentials", {
  email: text("email").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** Link sekali pakai untuk membuat/mengganti password (hanya hash yang disimpan). */
export const passwordTokens = sqliteTable("password_tokens", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text("email").notNull(),
  purpose: text("purpose", { enum: ["set", "reset"] }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const assessments = sqliteTable("assessments", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["in_progress", "completed"] }).notNull().default("in_progress"),
  flagged: integer("flagged", { mode: "boolean" }).notNull().default(false),
  result: text("result", { mode: "json" }).$type<unknown>(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

export const assessmentAnswers = sqliteTable(
  "assessment_answers",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    assessmentId: text("assessment_id").notNull().references(() => assessments.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    value: integer("value"),
    text: text("text"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.assessmentId, t.questionId)],
);

export const events = sqliteTable("events", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull().$defaultFn(() => ({})),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
});

export const programs = sqliteTable(
  "programs",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    summary: text("summary").notNull().default(""),
    durationWeeks: integer("duration_weeks"),
    priceIdr: integer("price_idr"),
    priceMode: text("price_mode", { enum: ["amount", "coming_soon"] }).notNull().default("amount"),
    access: text("access", { enum: ["open", "voucher"] }).notNull().default("open"),
    includes: text("includes", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => ([])),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.slug)],
);

export const consultationRequests = sqliteTable("consultation_requests", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  programId: text("program_id").notNull().references(() => programs.id),
  assessmentId: text("assessment_id").references(() => assessments.id),
  prep: text("prep", { mode: "json" }).$type<Record<string, unknown>>().notNull().$defaultFn(() => ({})),
  status: text("status", { enum: ["submitted", "accepted", "declined"] }).notNull().default("submitted"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
});

export const consultations = sqliteTable("consultations", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  requestId: text("request_id").notNull().unique().references(() => consultationRequests.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  professionalId: text("professional_id").notNull().references(() => staff.id),
  scheduledAt: integer("scheduled_at", { mode: "timestamp_ms" }).notNull(),
  meetingUrl: text("meeting_url").notNull(),
  status: text("status", { enum: ["scheduled", "completed", "no_show", "cancelled"] }).notNull().default("scheduled"),
  externalRef: text("external_ref"),
  paymentStatus: text("payment_status", { enum: ["paid", "unpaid"] }),
  externalUpdatedAt: integer("external_updated_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const soapNotes = sqliteTable("soap_notes", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  consultationId: text("consultation_id").notNull().unique().references(() => consultations.id, { onDelete: "cascade" }),
  subjective: text("subjective").notNull().default(""),
  objective: text("objective").notNull().default(""),
  assessment: text("assessment").notNull().default(""),
  plan: text("plan").notNull().default(""),
  updatedBy: text("updated_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const skinAnalyses = sqliteTable("skin_analyses", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  consultationId: text("consultation_id").notNull().unique().references(() => consultations.id, { onDelete: "cascade" }),
  scores: text("scores", { mode: "json" }).$type<Record<string, number>>().notNull().$defaultFn(() => ({})),
  notes: text("notes").notNull().default(""),
  updatedBy: text("updated_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const skinPhotos = sqliteTable("skin_photos", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  consultationId: text("consultation_id").notNull().references(() => consultations.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  contentType: text("content_type").notNull(),
  angle: text("angle", { enum: ["front", "left", "right", "other"] }).notNull().default("front"),
  takenAt: integer("taken_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  annotations: text("annotations", { mode: "json" }).$type<unknown[]>().notNull().$defaultFn(() => ([])),
  createdBy: text("created_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  actorType: text("actor_type", { enum: ["staff", "patient", "system", "api", "mcp"] }).notNull(),
  actorId: text("actor_id"),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  before: text("before", { mode: "json" }).$type<unknown>(),
  after: text("after", { mode: "json" }).$type<unknown>(),
  at: integer("at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const prescriptions = sqliteTable("prescriptions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  consultationId: text("consultation_id").notNull().references(() => consultations.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(1),
  status: text("status", { enum: ["draft", "issued", "superseded"] }).notNull().default("draft"),
  items: text("items", { mode: "json" }).$type<unknown[]>().notNull().$defaultFn(() => ([])),
  issuedBy: text("issued_by").references(() => staff.id),
  issuedAt: integer("issued_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const carePlans = sqliteTable("care_plans", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  consultationId: text("consultation_id").notNull().references(() => consultations.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(1),
  status: text("status", { enum: ["draft", "signed", "superseded"] }).notNull().default("draft"),
  content: text("content", { mode: "json" }).$type<unknown>().notNull().$defaultFn(() => ({})),
  summary: text("summary", { mode: "json" }).$type<unknown>().notNull().$defaultFn(() => ({})),
  signedBy: text("signed_by").references(() => staff.id),
  signedAt: integer("signed_at", { mode: "timestamp_ms" }),
  signatureHash: text("signature_hash"),
  createdBy: text("created_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const checkins = sqliteTable("checkins", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  carePlanId: text("care_plan_id").references(() => carePlans.id),
  values: text("values", { mode: "json" }).$type<Record<string, number>>().notNull().$defaultFn(() => ({})),
  note: text("note"),
  mood: integer("mood"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const reminders = sqliteTable("reminders", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["checkin", "review", "plan"] }).notNull(),
  message: text("message").notNull(),
  dueAt: integer("due_at", { mode: "timestamp_ms" }).notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const apiKeys = sqliteTable("api_keys", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mode: text("mode", { enum: ["live", "test"] }).notNull().default("live"),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  createdBy: text("created_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
});

export const oauthClients = sqliteTable("oauth_clients", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  clientId: text("client_id").notNull().unique(),
  secretHash: text("secret_hash").notNull(),
  scopes: text("scopes", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  createdBy: text("created_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
});

export const webhookEndpoints = sqliteTable("webhook_endpoints", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  secret: text("secret").notNull(),
  events: text("events", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdBy: text("created_by"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const webhookDeliveries = sqliteTable("webhook_deliveries", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  eventId: text("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  endpointId: text("endpoint_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "delivered", "failed"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastStatusCode: integer("last_status_code"),
  lastError: text("last_error"),
  nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
});

export const clinicConnectors = sqliteTable(
  "clinic_connectors",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["kliniksistem", "beautycode"] }).notNull(),
    config: text("config", { mode: "json" }).$type<Record<string, unknown>>().notNull().$defaultFn(() => ({})),
    lastSyncAt: integer("last_sync_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.kind)],
);

export const connectorDeliveries = sqliteTable(
  "connector_deliveries",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    connectorId: text("connector_id").notNull().references(() => clinicConnectors.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "delivered", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    externalRef: text("external_ref"),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
  },
  (t) => [unique().on(t.eventId, t.connectorId)],
);

export const inboundEvents = sqliteTable(
  "inbound_events",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    eventId: text("event_id").notNull(),
    result: text("result", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.source, t.eventId)],
);

export const externalContext = sqliteTable("external_context", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  source: text("source", { enum: ["beautycode"] }).notNull(),
  data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const llmCalls = sqliteTable("llm_calls", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  purpose: text("purpose", { enum: ["prep_narrative", "plan_explanation"] }).notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  fallback: integer("fallback", { mode: "boolean" }).notNull().default(false),
  fallbackReason: text("fallback_reason"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** CRM: kontak + fase lead per klinik (migrasi 0015). Fase otomatis maju lewat trigger DB dari kejadian perjalanan pasien. */
export const contacts = sqliteTable("contacts", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  patientId: text("patient_id").unique().references(() => patients.id, { onDelete: "set null" }),
  name: text("name"),
  email: text("email"),
  phone: text("phone"),
  source: text("source", { enum: ["website", "whatsapp", "phone", "email", "referral", "social", "ads", "event", "walk_in", "aevia", "other"] }).notNull().default("other"),
  sourceDetail: text("source_detail"),
  utm: text("utm", { mode: "json" }).$type<Record<string, string>>().notNull().$defaultFn(() => ({})),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  notes: text("notes"),
  ownerStaffId: text("owner_staff_id").references(() => staff.id, { onDelete: "set null" }),
  valueIdr: integer("value_idr"),
  externalSource: text("external_source"),
  externalRef: text("external_ref"),
  stage: text("stage", { enum: ["new", "contacted", "registered", "assessed", "consultation_requested", "consultation_scheduled", "consulted", "won", "lost"] }).notNull().default("new"),
  stageChangedAt: integer("stage_changed_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  lostReason: text("lost_reason"),
  /** Form Pasien Baru (0019): intake terstruktur dari staf; bentuknya contactIntakeSchema di @aevia/core. */
  intake: text("intake", { mode: "json" }).$type<Record<string, unknown>>(),
  createdByStaffId: text("created_by_staff_id").references(() => staff.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const contactStageHistory = sqliteTable("contact_stage_history", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  contactId: text("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  fromStage: text("from_stage"),
  toStage: text("to_stage").notNull(),
  mode: text("mode", { enum: ["auto", "manual"] }).notNull(),
  trigger: text("trigger"),
  reason: text("reason"),
  actorType: text("actor_type", { enum: ["staff", "system", "api", "mcp"] }).notNull().default("system"),
  actorId: text("actor_id"),
  at: integer("at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** Voucher akses program per klinik (migrasi 0018). program_id null = semua program. */
export const vouchers = sqliteTable(
  "vouchers",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    programId: text("program_id").references(() => programs.id),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.code)],
);

export const voucherRedemptions = sqliteTable(
  "voucher_redemptions",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    voucherId: text("voucher_id").notNull().references(() => vouchers.id),
    patientId: text("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
    requestId: text("request_id").notNull().references(() => consultationRequests.id, { onDelete: "cascade" }),
    at: integer("at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.voucherId, t.patientId)],
);

/** Cabang/lokasi layanan di bawah satu klinik (mis. DrMetz Bhayangkara, Cibadak, DrMetz & Go online). */
export const clinicBranches = sqliteTable(
  "clinic_branches",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["offline", "online"] }).notNull().default("offline"),
    address: text("address"),
    whatsapp: text("whatsapp"),
    mapsUrl: text("maps_url"),
    hours: text("hours"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [unique().on(t.clinicId, t.slug)],
);

/** Form Cepat: pendaftaran singkat per cabang (publik tanpa login, atau diisi admin). Ditautkan ke kontak CRM lewat nomor WhatsApp. */
export const quickRegistrations = sqliteTable("quick_registrations", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  branchId: text("branch_id").notNull().references(() => clinicBranches.id),
  contactId: text("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  service: text("service").notNull(),
  complaint: text("complaint"),
  /** Tanggal pilihan pasien, teks YYYY-MM-DD. */
  preferredDate: text("preferred_date"),
  preferredTime: text("preferred_time", { enum: ["pagi", "siang", "sore", "malam"] }),
  status: text("status", { enum: ["new", "contacted", "booked", "done", "cancelled"] }).notNull().default("new"),
  staffNote: text("staff_note"),
  analysisNote: text("analysis_note"),
  /** Tautan laporan (mis. dari QR alat skin analyzer): [{ label, url }]. */
  links: text("links", { mode: "json" }).$type<{ label: string; url: string }[]>().notNull().$defaultFn(() => []),
  recommendations: text("recommendations", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  /** Assessment yang diisi tanpa login (halaman /cek), sudah disetujui dibagikan ke klinik. NULL = pendaftaran biasa. */
  assessment: text("assessment", { mode: "json" }).$type<unknown>(),
  source: text("source", { enum: ["form", "qr", "staff", "simulation"] }).notNull().default("form"),
  utm: text("utm", { mode: "json" }).$type<Record<string, string>>().notNull().$defaultFn(() => ({})),
  /** Kapan dan oleh siapa dokter membagikan hasil ke pasien. NULL = belum dibagikan (pasien tidak melihat apa pun). */
  sharedAt: integer("shared_at", { mode: "timestamp_ms" }),
  sharedBy: text("shared_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/**
 * Tautan/QR unggah dari HP tanpa login (hanya hash token). Bukan tabel berpenjaga klinik: dicari lewat hash token
 * sebelum klinik diketahui, seperti password_tokens.
 */
export const quickUploadLinks = sqliteTable("quick_upload_links", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  registrationId: text("registration_id").notNull().references(() => quickRegistrations.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: text("created_by").notNull().references(() => staff.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** Berkas hasil analisa kulit (gambar/PDF) yang ditempel ke pendaftaran Form Cepat. Isi berkas di R2 (key per klinik). */
export const quickRegistrationFiles = sqliteTable("quick_registration_files", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  clinicId: text("clinic_id").notNull().references(() => clinics.id, { onDelete: "cascade" }),
  registrationId: text("registration_id").notNull().references(() => quickRegistrations.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  contentType: text("content_type").notNull(),
  bytes: integer("bytes").notNull(),
  caption: text("caption"),
  annotations: text("annotations", { mode: "json" }).$type<unknown[]>().notNull().$defaultFn(() => []),
  /** Kapan berkas ini dibagikan ke pasien. NULL = belum: berkas baru (unggahan staf atau tautan QR) tertutup sampai dokter membagikan lagi. */
  sharedAt: integer("shared_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").references(() => staff.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** Template rekomendasi hasil analisa per klinik (satu baris per klinik). */
export const clinicRecommendationTemplates = sqliteTable("clinic_recommendation_templates", {
  clinicId: text("clinic_id").primaryKey().references(() => clinics.id, { onDelete: "cascade" }),
  items: text("items", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  updatedBy: text("updated_by").references(() => staff.id),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
