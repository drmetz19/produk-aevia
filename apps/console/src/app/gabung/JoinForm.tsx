"use client";

import Link from "next/link";
import { useActionState } from "react";
import { joinClinicAction, type JoinState } from "../actions";
import { authInput, authLabel, authLink, authPrimary } from "@/components/AuthShell";

export function JoinForm() {
  const [s, action, pending] = useActionState<JoinState, FormData>(joinClinicAction, {});
  if (s.closed) return <JoinClosed />;
  if (s.done) {
    return (
      <div className="mt-6 space-y-4">
        <div role="status" className="space-y-2 rounded-md bg-sand px-4 py-3 text-base text-navy">
          <p className="font-semibold">Cek email Anda untuk membuat password</p>
          <p>{s.done.message}</p>
          <p className="text-[13px] font-medium text-body">Link dikirim ke {s.done.email} dan berlaku 72 jam. Belum masuk? Cek folder Spam/Promosi.</p>
        </div>
        <div className="border-t border-line pt-3">
          <Link href="/masuk" className={authLink}>Ke halaman masuk</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-6 space-y-4">
      <form action={action} className="space-y-4">
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="code">Kode undangan</label>
          <input
            id="code"
            name="code"
            required
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            defaultValue={s.values?.code}
            placeholder="ABCDE-23456"
            className={`${authInput} font-mono uppercase tracking-[0.15em]`}
          />
        </div>
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="name">Nama</label>
          <input id="name" name="name" required minLength={2} maxLength={80} autoComplete="name" defaultValue={s.values?.name} className={authInput} />
        </div>
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" defaultValue={s.values?.email} placeholder="nama@klinik.id" className={authInput} />
        </div>
        {/* honeypot anti-bot: tersembunyi dari pengguna dan pembaca layar */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="website">Situs web</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
        {s.error && (
          <div role="alert" className="text-base text-critical">
            <p>{s.error}</p>
            {s.problems && s.problems.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {s.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button type="submit" disabled={pending} className={authPrimary}>
          {pending ? "Memeriksa…" : "Gabung"}
        </button>
      </form>
      <div className="flex flex-col border-t border-line pt-3">
        <Link href="/masuk" className={authLink}>Sudah punya akun? Masuk</Link>
        <Link href="/daftar" className={`${authLink} text-body`}>Daftarkan klinik baru</Link>
      </div>
    </div>
  );
}

/** STAFF_JOIN_CODE mati di API. */
export function JoinClosed() {
  return (
    <div className="mt-6 space-y-4">
      <p role="status" className="rounded-md bg-sand px-4 py-3 text-base text-navy">
        Belum dibuka. Gabung dengan kode undangan belum tersedia; minta admin klinik Anda mengundang lewat email.
      </p>
      <div className="border-t border-line pt-3">
        <Link href="/masuk" className={authLink}>Kembali ke halaman masuk</Link>
      </div>
    </div>
  );
}
