export * from "./client";
export * from "./schema";
export { seed } from "./seed";
export { SIGNUP_PENDING_KEY, clearSignupPending, clinicNotSignupPending, findClinicBySlug } from "./queries";
export { writeAudit, type AuditEntry } from "./audit";
export { emitEvent, onPatientCreated, contactForPatient, patientLeadStage } from "./crm-sync";
export { TenantGuardError, TENANT_TABLES } from "./tenant";
