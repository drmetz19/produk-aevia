import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Tanpa cache inkremental: semua halaman dinamis (data per pasien/staf), jadi tidak perlu R2/KV untuk cache Next.
export default defineCloudflareConfig();
