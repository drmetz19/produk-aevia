import { describe, expect, it } from "vitest";
import { createR2Storage, verifyFileToken, type R2BucketLike } from "./index";

function fakeBucket() {
  const m = new Map<string, { data: Uint8Array; type?: string }>();
  const bucket: R2BucketLike = {
    async put(key, value, o) {
      m.set(key, { data: value, type: o?.httpMetadata?.contentType });
    },
    async get(key) {
      const v = m.get(key);
      return v ? { arrayBuffer: async () => v.data.slice().buffer } : null;
    },
    async delete(key) {
      m.delete(key);
    },
  };
  return { bucket, m };
}

describe("driver R2", () => {
  const secret = new Uint8Array(32).fill(7);

  it("menyimpan, membaca, menghapus; tipe konten ikut tersimpan", async () => {
    const { bucket, m } = fakeBucket();
    const s = createR2Storage({ bucket, secret });
    await s.put("k/a.jpg", new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(m.get("k/a.jpg")?.type).toBe("image/jpeg");
    expect([...(await s.read!("k/a.jpg"))!]).toEqual([1, 2, 3]);
    await s.remove("k/a.jpg");
    expect(await s.read!("k/a.jpg")).toBeNull();
  });

  it("URL bertanda tangan menunjuk ke API (bucket tidak pernah publik) dan lolos verifikasi", async () => {
    const s = createR2Storage({ bucket: fakeBucket().bucket, secret });
    const now = new Date("2026-12-06T00:00:00Z");
    const url = new URL(await s.signedUrl({ photoId: "p1", clinicId: "c1", key: "x", ttlSeconds: 300, now }), "http://api");
    expect(url.pathname).toBe("/v1/files/p1");
    const q = url.searchParams;
    expect(verifyFileToken(secret, "p1", "c1", Number(q.get("e")), q.get("s")!, now)).toBe(true);
    expect(verifyFileToken(secret, "p1", "c2", Number(q.get("e")), q.get("s")!, now)).toBe(false);
  });
});
