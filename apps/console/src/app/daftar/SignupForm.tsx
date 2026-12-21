"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { signupClinicAction, type SignupState } from "../actions";
import { authInput, authLabel, authLink, authPrimary } from "@/components/AuthShell";

/** Usulan alamat dari nama klinik: huruf kecil, angka, tanda hubung (pola sama dengan form admin). */
const toSlug = (v: string) =>
  v
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");

export function SignupForm({ webUrl }: { webUrl: string }) {
  const [s, action, pending] = useActionState<SignupState, FormData>(signupClinicAction, {});
  const [name, setName] = useState(s.values?.clinic_name ?? "");
  const [slug, setSlug] = useState(s.values?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(s.values?.slug));
  const host = webUrl.replace(/^https?:\/\//, "");
  const shown = slugEdited ? slug : toSlug(name);

  if (s.closed) {
    return (
      <p role="status" className="mt-6 rounded-md bg-sand px-4 py-3 text-base text-navy">
        Pendaftaran belum dibuka. Hubungi tim AEVIA bila klinik Anda ingin bergabung.
      </p>
    );
  }
  if (s.done) {
    return (
      <div className="mt-6 space-y-4">
        <div role="status" className="space-y-2 rounded-md bg-sand px-4 py-3 text-base text-navy">
          <p className="font-semibold">Cek email Anda untuk membuat password</p>
          <p>{s.done.message}</p>
          <p className="text-[13px] font-medium text-body">
            Link dikirim ke {s.done.email} dan berlaku 72 jam. Belum masuk? Cek folder Spam/Promosi.
          </p>
        </div>
        <p className="text-base text-body">
          Halaman klinik Anda nanti: <span className="font-semibold text-navy">{host}/c/{s.done.slug}</span>. Halaman ini baru tampil untuk pasien setelah Anda membuat password lewat link di email (bukti bahwa email ini milik Anda). Bila link tidak dipakai dalam 72 jam, alamat dan email ini bisa didaftarkan ulang.
        </p>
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
          <label className={authLabel} htmlFor="clinic_name">Nama klinik</label>
          <input id="clinic_name" name="clinic_name" required minLength={2} maxLength={80} autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} placeholder="Klinik Sinar Sehat" className={authInput} />
        </div>
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="slug">Alamat klinik</label>
          <input
            id="slug"
            name="slug"
            required
            pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
            maxLength={40}
            autoCapitalize="none"
            spellCheck={false}
            value={shown}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase());
            }}
            aria-describedby="slug-help"
            placeholder="klinik-sinar"
            className={authInput}
          />
          <p id="slug-help" className="text-[13px] font-medium text-body">
            Huruf kecil, angka, dan tanda hubung (3–40 karakter). Pasien membuka:{" "}
            <span className="break-all font-semibold text-navy">{host}/c/{shown || "alamat-klinik"}</span>
          </p>
        </div>
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="name">Nama Anda</label>
          <input id="name" name="name" required minLength={2} maxLength={80} autoComplete="name" defaultValue={s.values?.name} className={authInput} />
        </div>
        <div className="space-y-1.5">
          <label className={authLabel} htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" defaultValue={s.values?.email} placeholder="nama@klinik.id" className={authInput} />
          <p className="text-[13px] font-medium text-body">Kami kirim link untuk membuat password ke email ini.</p>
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
          {pending ? "Mendaftarkan…" : "Daftarkan klinik"}
        </button>
        <p className="text-[13px] font-medium text-body">Klinik baru memakai mode co-brand. Merek, warna, dan tim bisa diatur setelah masuk.</p>
      </form>
      <div className="flex flex-col border-t border-line pt-3">
        <Link href="/masuk" className={authLink}>Sudah punya akun? Masuk</Link>
        <Link href="/gabung" className={`${authLink} text-body`}>Punya kode undangan klinik?</Link>
      </div>
    </div>
  );
}
