import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_SKIN_PARAMETERS, PASSWORD_MIN } from "@aevia/core";
import { describe, expect, it } from "vitest";

// Skrip admin berdiri sendiri (tanpa pnpm install), jadi nilainya disalin. Test ini menjaga salinan tetap sama.
const src = readFileSync(fileURLToPath(new URL("../scripts/siapkan-akun-klinik.mjs", import.meta.url)), "utf8");

describe("scripts/siapkan-akun-klinik.mjs", () => {
  it("PASSWORD_MIN sama dengan aplikasi", () => {
    expect(Number(/export const PASSWORD_MIN = (\d+);/.exec(src)?.[1])).toBe(PASSWORD_MIN);
  });
  it("DEFAULT_SKIN_PARAMETERS sama dengan aplikasi", () => {
    expect(JSON.parse(/export const DEFAULT_SKIN_PARAMETERS = (\[.*\]);/.exec(src)?.[1] ?? "null")).toEqual(DEFAULT_SKIN_PARAMETERS);
  });
  it("tidak mengimpor paket (jalan tanpa node_modules)", () => {
    const imports = [...src.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
    expect(imports.every((m) => m!.startsWith("node:"))).toBe(true);
  });
});
