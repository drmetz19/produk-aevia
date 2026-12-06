import { and, eq, type SQL } from "drizzle-orm";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import type { AnySQLiteColumn, SelectedFields, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

export type D1Db = DrizzleD1Database<typeof schema>;
export const createD1Db = (binding: D1Database): D1Db => drizzle(binding, { schema });

/** Tabel klinis: punya kolom clinic_id. */
export type TenantTable = SQLiteTable & { clinicId: AnySQLiteColumn };
type Insert<T extends TenantTable> = Omit<T["$inferInsert"], "clinicId">;

/**
 * Pengganti RLS Postgres. SATU-SATUNYA jalan membaca/menulis tabel klinis: setiap query otomatis disaring
 * `clinic_id = <klinik aktif>` dan setiap insert diberi clinic_id klinik aktif (nilai dari pemanggil diabaikan).
 * Method mengembalikan builder Drizzle yang belum dieksekusi: `await` untuk menjalankan, atau kirim ke `batch()`
 * agar beberapa penulisan (data + audit + event) atomik — D1 tidak punya transaksi interaktif.
 * Join: tabel kedua WAJIB ikut disaring lewat `t.scope(tabelKedua)` di argumen where.
 */
export function tenant(db: D1Db, clinicId: string) {
  if (!clinicId) throw new Error("tenant(): clinicId kosong");
  const scope = (table: TenantTable): SQL => eq(table.clinicId, clinicId);
  return {
    clinicId,
    scope,
    select<T extends TenantTable>(table: T, where?: SQL) {
      return db.select().from(table as SQLiteTable).where(and(scope(table), where)).$dynamic();
    },
    /** Pilih kolom tertentu (termasuk kolom tabel join — saring tabel join dengan scope()). */
    selectFields<F extends SelectedFields, T extends TenantTable>(fields: F, table: T, where?: SQL) {
      return db.select(fields).from(table as SQLiteTable).where(and(scope(table), where)).$dynamic();
    },
    insert<T extends TenantTable>(table: T, values: Insert<T> | Insert<T>[]) {
      const rows = (Array.isArray(values) ? values : [values]).map((v) => ({ ...v, clinicId }));
      return db.insert(table as SQLiteTable).values(rows as never);
    },
    update<T extends TenantTable>(table: T, set: Partial<Insert<T>>, where?: SQL) {
      const { clinicId: _drop, ...safe } = set as Record<string, unknown>;
      return db.update(table as SQLiteTable).set(safe as never).where(and(scope(table), where));
    },
    delete<T extends TenantTable>(table: T, where?: SQL) {
      return db.delete(table as SQLiteTable).where(and(scope(table), where));
    },
    /** Eksekusi atomik (semua berhasil atau semua batal). */
    batch<U extends BatchItem<"sqlite">, Rest extends BatchItem<"sqlite">[]>(items: [U, ...Rest]) {
      return db.batch(items);
    },
  };
}
export type Tenant = ReturnType<typeof tenant>;
