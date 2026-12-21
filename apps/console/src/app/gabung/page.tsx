import type { Metadata } from "next";
import { connection } from "next/server";
import { signupStatusSchema } from "@aevia/core";
import { AuthShell } from "@/components/AuthShell";
import { API_URL } from "@/lib/api";
import { JoinClosed, JoinForm } from "./JoinForm";

export const metadata: Metadata = { title: "Gabung dengan kode undangan" };

/** Penanda STAFF_JOIN_CODE di API. Gagal menghubungi API dianggap tertutup. */
async function isOpen(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/v1/public/staff-join`, { cache: "no-store" });
    return res.ok && signupStatusSchema.parse(await res.json()).open;
  } catch {
    return false;
  }
}

export default async function Gabung() {
  await connection();
  const open = await isOpen();
  return (
    <AuthShell eyebrow="Gabung" title="Gabung ke klinik" lead="Masukkan kode undangan dari admin klinik Anda. Setelah itu kami kirim link untuk membuat password.">
      {open ? <JoinForm /> : <JoinClosed />}
    </AuthShell>
  );
}
