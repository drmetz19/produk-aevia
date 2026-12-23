import { joinCodeViewSchema, teamListSchema } from "@aevia/core";
import { fmtDate, requireStaff, staffFetch } from "@/lib/api";
import { PageHead, ActionForm, Submit } from "@/components/Ui";
import { inputCls, labelCls, primaryCls, ghostCls, dangerCls } from "@/lib/ui-classes";
import { SettingsTabs } from "@/components/SettingsTabs";
import { createJoinCode, inviteStaff, revokeJoinCode, setStaffActive } from "../actions";

const roleLabel = { professional: "Profesional", clinic_admin: "Admin klinik" } as const;

const statusLabel = { active: "Aktif", expired: "Kedaluwarsa", exhausted: "Kuota habis" } as const;

export const metadata = { title: "Staf klinik" };

export default async function Staf() {
  await requireStaff(["clinic_admin"]);
  const res = await staffFetch("/v1/staff/team");
  const { members } = res.ok ? teamListSchema.parse(await res.json()) : { members: [] };
  const jres = await staffFetch("/v1/staff/team/join-code");
  // 404 = penanda STAFF_JOIN_CODE mati di API: bagian Kode undangan disembunyikan.
  const joinCodeOn = jres.status !== 404;
  const { join_code: jc } = jres.ok ? joinCodeViewSchema.parse(await jres.json()) : { join_code: null };
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 md:px-8">
      <PageHead eyebrow="Pengaturan" title="Staf klinik" lead="Undang profesional atau admin baru, dan atur akses mereka. Staf yang dinonaktifkan langsung tidak dapat masuk." />
      <div className="mt-6" />
      <SettingsTabs current="/pengaturan/staf" />
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="table-stack w-full min-w-[560px] text-left text-base">
          <caption className="sr-only">Daftar staf klinik</caption>
          <thead className="border-b border-line text-[13px] font-medium text-body">
            <tr>
              <th scope="col" className="px-4 py-3">Nama</th>
              <th scope="col" className="px-4 py-3">Peran</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Akses</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3"><span className="font-semibold text-navy">{m.name}</span><br /><span className="text-[13px] font-medium text-body">{m.email}</span></td>
                <td data-label="Peran" className="px-4 py-3 text-body">{roleLabel[m.role]}</td>
                <td data-label="Status" className="px-4 py-3 text-body">{m.active ? "Aktif" : "Nonaktif"}</td>
                <td data-label="Akses" className="px-4 py-3">
                  <ActionForm action={setStaffActive} className="space-y-2">
                                          <>
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="active" value={String(!m.active)} />
                        <Submit className={ghostCls}>{m.active ? "Nonaktifkan" : "Aktifkan"}</Submit>
                      </>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-labelledby="undang" className="mt-8 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="undang" className="text-xl font-semibold text-navy">Undang staf</h2>
        <ActionForm action={inviteStaff} className="mt-4 space-y-3">
                      <>
              <label htmlFor="iname" className={labelCls}>Nama</label>
              <input id="iname" name="name" required minLength={2} className={inputCls} />
              <label htmlFor="iemail" className={labelCls}>Email</label>
              <input id="iemail" name="email" type="email" required className={inputCls} />
              <label htmlFor="irole" className={labelCls}>Peran</label>
              <select id="irole" name="role" className={inputCls}>
                <option value="professional">Profesional</option>
                <option value="clinic_admin">Admin klinik</option>
              </select>
              <Submit className={primaryCls}>Undang</Submit>
            </>
        </ActionForm>
      </section>
      {joinCodeOn && (
      <section aria-labelledby="kode" className="mt-8 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="kode" className="text-xl font-semibold text-navy">Kode undangan</h2>
        <p className="mt-1 text-base text-body">
          Bagikan satu kode ke banyak staf sekaligus. Staf membuka halaman <span className="font-semibold text-navy">/gabung</span> di console, mengisi kode, nama, dan email, lalu menerima link untuk membuat password.
        </p>
        {jc ? (
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-ivory px-4 py-3 text-base md:grid-cols-4">
            <div><dt className="text-[13px] font-medium text-body">Status</dt><dd className="font-semibold text-navy">{statusLabel[jc.status]}</dd></div>
            <div><dt className="text-[13px] font-medium text-body">Peran</dt><dd className="text-navy">{roleLabel[jc.role]}</dd></div>
            <div><dt className="text-[13px] font-medium text-body">Dipakai</dt><dd className="text-navy">{jc.uses} dari {jc.max_uses}</dd></div>
            <div><dt className="text-[13px] font-medium text-body">Berlaku sampai</dt><dd className="text-navy">{fmtDate(jc.expires_at)}</dd></div>
          </dl>
        ) : (
          <p className="mt-4 rounded-md bg-ivory px-4 py-3 text-base text-body">Belum ada kode aktif.</p>
        )}
        <ActionForm action={createJoinCode} className="mt-4 space-y-3">
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="jrole" className={labelCls}>Peran</label>
                <select id="jrole" name="role" className={inputCls}>
                  <option value="professional">Profesional</option>
                  <option value="clinic_admin">Admin klinik</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="jdays" className={labelCls}>Berlaku (hari)</label>
                <input id="jdays" name="days" type="number" min={1} max={30} defaultValue={7} required className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="juses" className={labelCls}>Batas pemakaian</label>
                <input id="juses" name="max_uses" type="number" min={1} max={100} defaultValue={20} required className={inputCls} />
              </div>
            </div>
            <p className="text-[13px] font-medium text-body">
              Kode Admin klinik memberi akses penuh, termasuk data pasien, jadi selalu sekali pakai dan berlaku maksimal 3 hari (isian di atas disesuaikan otomatis). Kode tidak berlaku lagi bila admin pembuatnya dinonaktifkan.
            </p>
            <Submit className={primaryCls} confirm={jc ? "Buat kode baru? Kode lama langsung tidak berlaku." : undefined}>{jc ? "Buat kode baru" : "Buat kode"}</Submit>
          </>
        </ActionForm>
        {jc && (
          <ActionForm action={revokeJoinCode} className="mt-3 space-y-3">
            <Submit className={dangerCls} confirm="Cabut kode undangan ini? Staf yang belum bergabung tidak bisa memakainya lagi.">Cabut kode</Submit>
          </ActionForm>
        )}
      </section>
      )}
    </main>
  );
}
