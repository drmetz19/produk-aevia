import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { JoinForm } from "./JoinForm";

export const metadata: Metadata = { title: "Gabung dengan kode undangan" };

export default function Gabung() {
  return (
    <AuthShell eyebrow="Gabung" title="Gabung ke klinik" lead="Masukkan kode undangan dari admin klinik Anda. Setelah itu kami kirim link untuk membuat password.">
      <JoinForm />
    </AuthShell>
  );
}
