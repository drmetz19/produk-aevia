"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Muat ulang data ruang konsul tiap beberapa detik, supaya pasien yang baru diisi admin langsung muncul. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  const [at, setAt] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      setAt(new Date());
    };
    const t = setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, seconds]);
  return (
    <p className="text-[13px] text-slate" aria-live="polite">
      Diperbarui otomatis · {at.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB
    </p>
  );
}
