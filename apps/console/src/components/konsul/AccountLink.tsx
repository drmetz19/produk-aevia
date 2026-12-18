"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Search, Unlink } from "lucide-react";
import type { StaffQuickRegistration } from "@aevia/core";
import { searchPatientAccounts, setQuickAccount } from "@/app/(app)/pengaturan/actions";

type Account = { id: string; name: string; email: string };

/** Tautkan kunjungan ke akun pasien klinik ini. Menautkan TIDAK membagikan hasil; bagikan tetap tombol terpisah. */
export function AccountLink({ r }: { r: StaffQuickRegistration }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Account[] | null>(null);
  const [pick, setPick] = useState<Account | null>(null);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();

  const search = () =>
    start(async () => {
      setErr("");
      setPick(null);
      const res = await searchPatientAccounts(q);
      if (res.error) setErr(res.error);
      setFound(res.items);
    });
  const apply = (patientId: string | null) =>
    start(async () => {
      setErr("");
      const res = await setQuickAccount({ id: r.id, patientId });
      if (res.error) return setErr(res.error);
      setPick(null);
      setFound(null);
      setQ("");
      router.refresh();
    });

  return (
    <div className="mt-5 rounded-[14px] border border-sand bg-white p-4 text-[13px] text-navy">
      <p className="flex items-center gap-1.5 font-semibold">
        <Link2 className="size-4" aria-hidden="true" /> Akun pasien
      </p>
      {r.patient_account ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p>
            Tertaut ke <strong>{r.patient_account.name || "(tanpa nama)"}</strong> ({r.patient_account.email}).
          </p>
          <button type="button" disabled={busy} onClick={() => confirm(`Lepas tautan kunjungan ini dari akun ${r.patient_account!.email}? Hasil yang sudah dibagikan ditutup lagi.`) && apply(null)} className="inline-flex min-h-9 items-center gap-1.5 rounded-[12px] border border-sand bg-white px-3 text-[12px] font-semibold hover:bg-ivory disabled:opacity-60">
            <Unlink className="size-3.5" aria-hidden="true" /> Lepas tautan
          </button>
        </div>
      ) : (
        <p className="mt-1 text-slate">Belum tertaut. Pasien belum bisa melihat hasil ini. Cari akunnya lewat email yang dipakai pasien untuk masuk di web klinik.</p>
      )}
      {!r.patient_account && (
        <div className="mt-3">
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim().length >= 3 && (e.preventDefault(), search())} placeholder="Email akun pasien (min. 3 huruf)" aria-label="Cari akun pasien lewat email" className="min-h-10 min-w-0 flex-1 rounded-[12px] border border-sand bg-ivory px-3 text-[13px]" />
            <button type="button" disabled={busy || q.trim().length < 3} onClick={search} className="inline-flex min-h-10 items-center gap-1.5 rounded-[12px] bg-navy px-4 text-[12px] font-semibold text-white hover:bg-deep disabled:opacity-60">
              {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Search className="size-3.5" aria-hidden="true" />} Cari
            </button>
          </div>
          {found && found.length === 0 && <p className="mt-2 text-slate">Tidak ada akun yang cocok di klinik ini.</p>}
          {found && found.length > 0 && !pick && (
            <ul className="mt-2 divide-y divide-sand rounded-[12px] border border-sand">
              {found.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate">
                    {a.name || "(tanpa nama)"} · {a.email}
                  </span>
                  <button type="button" onClick={() => setPick(a)} className="shrink-0 text-[12px] font-semibold text-copper-ink underline underline-offset-4">
                    Pilih
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pick && (
            <div className="mt-2 rounded-[12px] border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] p-3" role="alertdialog" aria-label="Konfirmasi tautan akun">
              <p>
                Tautkan kunjungan <strong>{r.name}</strong> ke akun <strong>{pick.name || "(tanpa nama)"}</strong> ({pick.email})? Pastikan ini orang yang sama. Hasil <strong>tidak</strong> otomatis dibagikan.
              </p>
              <div className="mt-2 flex gap-2">
                <button type="button" disabled={busy} onClick={() => apply(pick.id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-[12px] bg-navy px-4 text-[12px] font-semibold text-white hover:bg-deep disabled:opacity-60">
                  Ya, tautkan
                </button>
                <button type="button" onClick={() => setPick(null)} className="inline-flex min-h-9 items-center rounded-[12px] border border-sand bg-white px-4 text-[12px] font-semibold hover:bg-ivory">
                  Batal
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[var(--status-danger,#BE123C)]">
          {err}
        </p>
      )}
    </div>
  );
}
