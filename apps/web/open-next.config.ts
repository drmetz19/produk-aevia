import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Next.js di Cloudflare Workers lewat OpenNext (Fase 4). Tanpa cache inkremental: halaman dinamis per request.
export default defineCloudflareConfig();
