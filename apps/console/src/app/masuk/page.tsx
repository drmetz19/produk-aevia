import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { STAFF_COOKIE } from "@/lib/cookie";
import { safeNext } from "../actions";
import { PasswordLoginForm } from "./PasswordLoginForm";

export const metadata: Metadata = { title: "Masuk — AEVIA Console" };

export default async function Masuk({ searchParams }: { searchParams: Promise<{ sesi?: string; ke?: string }> }) {
  const { sesi, ke } = await searchParams;
  const next = ke ? await safeNext(ke) : undefined;
  // Tautan langsung (mis. untuk dokter cabang): kalau sudah masuk, langsung ke tujuan.
  if (next && sesi !== "berakhir" && (await cookies()).get(STAFF_COOKIE)) redirect(next);
  return (
    <AuthShell eyebrow="Console" title="Masuk" lead="Masuk dengan email staf dan password Anda.">
      <PasswordLoginForm ended={sesi === "berakhir"} ke={next} />
    </AuthShell>
  );
}
