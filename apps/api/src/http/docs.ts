import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { RawResponse } from "./kernel";

const FILES: Record<string, string> = {
  "swagger-ui.css": "text/css; charset=utf-8",
  "index.css": "text/css; charset=utf-8",
  "swagger-ui-bundle.js": "application/javascript; charset=utf-8",
  "swagger-ui-standalone-preset.js": "application/javascript; charset=utf-8",
  "favicon-32x32.png": "image/png",
  "favicon-16x16.png": "image/png",
  "oauth2-redirect.html": "text/html; charset=utf-8",
};

const CSP = "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'";

const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>AEVIA API</title>
<link rel="stylesheet" href="./static/swagger-ui.css" />
<link rel="stylesheet" href="./static/index.css" />
<link rel="icon" type="image/png" href="./static/favicon-32x32.png" />
</head>
<body>
<div id="swagger-ui"></div>
<script src="./static/swagger-ui-bundle.js"></script>
<script src="./static/swagger-ui-standalone-preset.js"></script>
<script src="./static/swagger-initializer.js"></script>
</body>
</html>`;

function res(status: number, type: string, body: Uint8Array | string, extra: Record<string, string> = {}): RawResponse {
  const headers = new Map<string, string>([["content-type", type], ["content-security-policy", CSP], ...Object.entries(extra)]);
  return { status, headers, body: typeof body === "string" ? new TextEncoder().encode(body) : body };
}

/**
 * Swagger UI di /docs tanpa CDN: berkas dibaca dari paket swagger-ui-dist (hanya di Node; di Workers dimatikan).
 */
export function swaggerUiDocs(specUrl: string) {
  let dir: string | null = null;
  const distDir = () => (dir ??= dirname(createRequire(import.meta.url).resolve("swagger-ui-dist/package.json")));
  const init = `window.onload = function () {
  window.ui = SwaggerUIBundle({ url: ${JSON.stringify(specUrl)}, dom_id: "#swagger-ui", deepLinking: false, docExpansion: "list",
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset], layout: "StandaloneLayout" });
};`;

  return async (path: string): Promise<RawResponse | null> => {
    if (path === "/docs") return res(302, "text/plain; charset=utf-8", "", { location: "/docs/" });
    if (path === "/docs/") return res(200, "text/html; charset=utf-8", html);
    const name = path.startsWith("/docs/static/") ? path.slice("/docs/static/".length) : null;
    if (!name) return null;
    if (name === "swagger-initializer.js") return res(200, "application/javascript; charset=utf-8", init);
    const type = FILES[name];
    if (!type) return null;
    return res(200, type, new Uint8Array(await readFile(join(distDir(), name))), { "cache-control": "public, max-age=86400" });
  };
}
