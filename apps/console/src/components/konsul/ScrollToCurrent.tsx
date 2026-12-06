"use client";

import { useEffect } from "react";

/** Gulir antrean mendatar sampai pasien yang sedang dibuka terlihat. */
export function ScrollToCurrent({ id }: { id: string }) {
  useEffect(() => {
    document.querySelector<HTMLElement>('nav[aria-label="Antrean pasien"] [aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [id]);
  return null;
}
