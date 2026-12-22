import Link from "next/link";
import { MapPin, Printer, Video } from "lucide-react";
import { staffBranchListSchema, type StaffBranch } from "@aevia/core";
import { quickFormUrl, requireStaff, staffFetch } from "@/lib/api";
import { PageHead, ActionForm, Submit } from "@/components/Ui";
import { CopyLink } from "@/components/CopyLink";
import { inputCls, labelCls, primaryCls, ghostCls } from "@/lib/ui-classes";
import { SettingsTabs } from "@/components/SettingsTabs";
import { saveBranch, setBranchActive } from "../actions";

export const metadata = { title: "Cabang" };

function BranchFields({ b }: { b?: StaffBranch }) {
  const uid = b?.id ?? "new";
  return (
    <>
      {b && <input type="hidden" name="id" value={b.id} />}
      <label className={labelCls} htmlFor={`name-${uid}`}>Nama cabang</label>
      <input id={`name-${uid}`} name="name" defaultValue={b?.name} required minLength={2} maxLength={80} className={inputCls} />
      <fieldset>
        <legend className={labelCls}>Jenis</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              ["offline", "Datang ke klinik"],
              ["online", "Layanan online"],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line bg-white px-4 text-base text-navy has-[:checked]:border-copper has-[:checked]:bg-sand/60 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--brand-accent)]">
              <input type="radio" name="kind" value={v} defaultChecked={(b?.kind ?? "offline") === v} className="h-4 w-4 accent-[var(--brand-primary-action)]" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={labelCls} htmlFor={`addr-${uid}`}>Alamat</label>
      <textarea id={`addr-${uid}`} name="address" defaultValue={b?.address ?? ""} rows={2} maxLength={300} className={inputCls} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor={`wa-${uid}`}>Nomor WhatsApp cabang</label>
          <input id={`wa-${uid}`} name="whatsapp" type="tel" inputMode="tel" defaultValue={b?.whatsapp ?? ""} maxLength={32} placeholder="0812 3456 7890" aria-describedby={`wa-h-${uid}`} className={inputCls} />
          <p id={`wa-h-${uid}`} className="mt-1 text-[13px] text-slate">Boleh kosong. Disimpan dalam format 62…; tombol chat cabang tampil bila diisi.</p>
        </div>
        <div>
          <label className={labelCls} htmlFor={`hours-${uid}`}>Jam buka</label>
          <input id={`hours-${uid}`} name="hours" defaultValue={b?.hours ?? ""} maxLength={120} placeholder="Senin–Sabtu 09.00–17.00" className={inputCls} />
        </div>
      </div>
      <label className={labelCls} htmlFor={`maps-${uid}`}>Tautan Google Maps</label>
      <input id={`maps-${uid}`} name="maps_url" type="url" defaultValue={b?.maps_url ?? ""} maxLength={500} placeholder="https://maps.app.goo.gl/…" aria-describedby={`maps-h-${uid}`} className={inputCls} />
      <p id={`maps-h-${uid}`} className="-mt-2 text-[13px] text-slate">Boleh kosong. Diawali https:// (atau http://).</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor={`sort-${uid}`}>Urutan tampil</label>
          <input id={`sort-${uid}`} name="sort" type="number" min={0} max={999} defaultValue={b?.sort ?? ""} aria-describedby={`sort-h-${uid}`} className={inputCls} />
          <p id={`sort-h-${uid}`} className="mt-1 text-[13px] text-slate">Angka kecil tampil lebih dulu.{b ? "" : " Kosong = paling akhir."}</p>
        </div>
      </div>
      <label className="flex items-center gap-3 text-base text-body">
        <input type="checkbox" name="active" defaultChecked={b ? b.active : true} className="h-5 w-5 accent-[var(--brand-primary-action)]" />
        Tampil di Form Cepat pasien
      </label>
    </>
  );
}

export default async function Cabang() {
  const me = await requireStaff(["clinic_admin"]);
  const res = await staffFetch("/v1/staff/branches");
  const { branches } = res.ok ? staffBranchListSchema.parse(await res.json()) : { branches: [] };
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 md:px-8">
      <PageHead eyebrow="Pengaturan" title="Cabang klinik" lead="Kelola lokasi layanan yang dipilih pasien di Form Cepat, lalu cetak QR untuk meja resepsionis." />
      <div className="mt-6" />
      <SettingsTabs current="/pengaturan/cabang" />
      {!res.ok && (
        <p role="alert" className="mb-6 rounded-md border border-critical px-4 py-3 text-base text-critical">Daftar cabang belum bisa dimuat. Silakan muat ulang halaman.</p>
      )}
      {res.ok && branches.length === 0 && (
        <p className="mb-6 rounded-lg border border-line bg-white p-4 text-base text-body md:p-6">Belum ada cabang. Tambahkan satu di bawah agar pasien bisa mendaftar lewat Form Cepat.</p>
      )}
      <ul className="space-y-4">
        {branches.map((b) => {
          const Icon = b.kind === "online" ? Video : MapPin;
          const url = quickFormUrl(me.clinic_slug ?? "", b.slug);
          return (
            <li key={b.id} className={`rounded-lg border border-line bg-white p-4 md:p-6 ${b.active ? "" : "opacity-80"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-xl font-semibold text-navy">
                    <Icon size={18} className="text-copper" aria-hidden="true" /> {b.name}
                  </p>
                  <p className="mt-1 text-[13px] text-body">
                    {b.kind === "online" ? "Layanan online" : "Datang ke klinik"} · {b.active ? "Aktif" : "Nonaktif (tidak tampil di Form Cepat)"} · urutan {b.sort}
                  </p>
                  <p className="mt-2 truncate rounded bg-ivory px-2 py-1.5 font-mono text-[12px] text-navy ring-1 ring-line" title={url}>{url}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CopyLink url={url} />
                {b.active ? (
                  <Link href={`/cetak/qr-cabang/${encodeURIComponent(b.slug)}`} target="_blank" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-[13px] font-semibold text-navy hover:bg-ivory">
                    <Printer size={14} aria-hidden="true" /> Cetak QR
                  </Link>
                ) : (
                  <span className="text-[13px] text-slate">Aktifkan cabang untuk mencetak QR.</span>
                )}
              </div>
              <ActionForm action={setBranchActive} className="mt-3">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="active" value={b.active ? "false" : "true"} />
                <Submit className={ghostCls} confirm={b.active ? `Nonaktifkan “${b.name}”? Cabang ini tidak tampil di Form Cepat dan QR-nya tidak bisa dipakai mendaftar. Data pendaftaran tetap tersimpan.` : undefined}>
                  {b.active ? "Nonaktifkan" : "Aktifkan lagi"}
                </Submit>
              </ActionForm>
              <details className="mt-3">
                <summary className="cursor-pointer text-base font-semibold text-navy">Ubah data cabang</summary>
                <ActionForm action={saveBranch} className="mt-4 space-y-3">
                  <BranchFields b={b} />
                  <p className="text-[13px] text-slate">Kode tautan <span className="font-mono text-navy">{b.slug}</span> tetap sama walau nama diganti, jadi QR yang sudah dicetak tetap berlaku.</p>
                  <Submit className={primaryCls}>Simpan perubahan</Submit>
                </ActionForm>
              </details>
            </li>
          );
        })}
      </ul>
      <section aria-labelledby="baru" className="mt-8 rounded-lg border border-line bg-white p-4 md:p-6">
        <h2 id="baru" className="text-xl font-semibold text-navy">Tambah cabang</h2>
        <p className="mt-1 text-[13px] text-slate">Kode tautan dibuat dari nama dan tidak berubah sesudahnya. Cabang tidak bisa dihapus; nonaktifkan bila sudah tidak dipakai.</p>
        <ActionForm action={saveBranch} className="mt-4 space-y-3">
          <BranchFields />
          <Submit className={primaryCls}>Tambah cabang</Submit>
        </ActionForm>
      </section>
    </main>
  );
}
