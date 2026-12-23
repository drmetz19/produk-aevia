import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { signupStatusSchema } from "@aevia/core";
import { AuthShell, authLink } from "@/components/AuthShell";
import { API_URL } from "@/lib/api";
import { SignupForm } from "./SignupForm";

export const metadata: Metadata = { title: "Daftarkan klinik" };

/** Alamat web pasien (tanpa protokol) untuk pratinjau dan tautan halaman klinik. */
const WEB_URL = (process.env.PATIENT_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");

async function isOpen(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/v1/public/clinic-signup`, { cache: "no-store" });
    return res.ok && signupStatusSchema.parse(await res.json()).open;
  } catch {
    return false;
  }
}

export default async function Daftar() {
  await connection();
  const open = await isOpen();
  return (
    <AuthShell eyebrow="Daftar" title="Daftarkan klinik" lead="Buat akun klinik baru. Anda menjadi admin klinik dan bisa mengundang tim setelah masuk.">
      {open ? (
        <SignupForm webUrl={WEB_URL} />
      ) : (
        <div className="mt-6 space-y-4">
          <p role="status" className="rounded-md bg-sand px-4 py-3 text-base text-navy">
            Pendaftaran belum dibuka. Hubungi tim AEVIA bila klinik Anda ingin bergabung.
          </p>
          <div className="border-t border-line pt-3">
            <Link href="/masuk" className={authLink}>Kembali ke halaman masuk</Link>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
