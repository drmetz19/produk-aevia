import { and, asc, eq } from "drizzle-orm";
import { platformAdmins, staff, writeAudit, type Db } from "@aevia/db";
import { AuthError } from "../auth/otp";
import { releaseStalePending } from "./signup-pending";

type Ctx = { db: Db; clinicId: string; actorId: string; now: Date };
type Row = typeof staff.$inferSelect;
const view = (s: Row) => ({ id: s.id, email: s.email, name: s.name, role: s.role, active: s.active });

export async function listTeam(c: Ctx) {
  return c.db.withTenant(c.clinicId, async (tx) => (await tx.select().from(staff).where(eq(staff.clinicId, c.clinicId)).orderBy(asc(staff.createdAt))).map(view));
}

/** Email staf unik di seluruh platform (satu login per email; staf dan admin platform), jadi cek dilakukan dengan koneksi pemilik. */
export async function assertStaffEmailFree(db: Db, email: string, message = "Email ini sudah terdaftar sebagai staf. Gunakan email lain.") {
  const [a] = await db.db.select({ id: staff.id }).from(staff).where(eq(staff.email, email));
  const [b] = await db.db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, email));
  if (a || b) throw new AuthError(409, "email_taken", message);
}

export type StaffAdder = { type: "staff"; id: string } | { type: "system"; via: "join_code"; codeCreatedBy: string | null };
export type NewStaff = { email: string; name: string; role: "professional" | "clinic_admin" };

/** Tambah staf aktif ke klinik + audit `staff.invite`. Dipakai undangan admin dan kode undangan (pemanggil sudah cek email). */
export async function addStaffMember(db: Db, clinicId: string, now: Date, body: NewStaff, by: StaffAdder) {
  return db.withTenant(clinicId, async (tx) => {
    const [row] = await tx.insert(staff).values({ clinicId, email: body.email, name: body.name, role: body.role, createdAt: now }).returning();
    await writeAudit(tx, {
      clinicId,
      actorType: by.type,
      actorId: by.type === "staff" ? by.id : null,
      entity: "staff",
      entityId: row!.id,
      action: "staff.invite",
      before: null,
      after: { email: body.email, name: body.name, role: body.role, ...(by.type === "system" ? { via: by.via, code_created_by: by.codeCreatedBy } : {}) },
      at: now,
    });
    return view(row!);
  });
}

export async function inviteStaff(c: Ctx, body: NewStaff) {
  // email yang diduduki klinik pendaftaran mandiri tertunda > 72 jam tanpa password boleh diundang (klinik itu dibebaskan: slug dan email staf diganti, tetap tersembunyi)
  await releaseStalePending(c.db, c.now, { email: body.email });
  await assertStaffEmailFree(c.db, body.email);
  return addStaffMember(c.db, c.clinicId, c.now, body, { type: "staff", id: c.actorId });
}

export async function setStaffActive(c: Ctx, id: string, active: boolean) {
  return c.db.withTenant(c.clinicId, async (tx) => {
    const [target] = await tx.select().from(staff).where(and(eq(staff.clinicId, c.clinicId), eq(staff.id, id)));
    if (!target) throw new AuthError(404, "staff_not_found", "Anggota tim ini belum ditemukan di klinik Anda.");
    if (target.active === active) return view(target);
    if (!active) {
      if (target.id === c.actorId) throw new AuthError(409, "self_deactivate", "Anda tidak dapat menonaktifkan akun Anda sendiri.");
      if (target.role === "clinic_admin") {
        const admins = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.clinicId, c.clinicId), eq(staff.role, "clinic_admin"), eq(staff.active, true)));
        if (admins.length <= 1) throw new AuthError(409, "last_admin", "Klinik harus memiliki minimal satu admin aktif.");
      }
    }
    const [row] = await tx.update(staff).set({ active }).where(and(eq(staff.clinicId, c.clinicId), eq(staff.id, id))).returning();
    await writeAudit(tx, { clinicId: c.clinicId, actorType: "staff", actorId: c.actorId, entity: "staff", entityId: id, action: active ? "staff.activate" : "staff.deactivate", before: { active: target.active }, after: { active }, at: c.now });
    return view(row!);
  });
}

export async function isStaffActive(db: Db, staffId: string, clinicId: string): Promise<boolean> {
  const rows = await db.withTenant(clinicId, (tx) => tx.select({ active: staff.active }).from(staff).where(and(eq(staff.clinicId, clinicId), eq(staff.id, staffId))));
  return rows[0]?.active === true;
}
