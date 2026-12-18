import { defineConfig } from "vitest/config";

// D1 lokal (Miniflare) lambat saat mesin sibuk; batas bawaan 5 detik terlalu ketat.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 },
});
