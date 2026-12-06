/**
 * Lapisan HTTP AEVIA: pengganti Fastify yang berjalan sama di Node (server.ts, tes) dan Cloudflare Workers (worker.ts).
 *
 * Fastify tidak bisa dipakai di Workers karena router, validator, dan serializer-nya membuat kode saat runtime
 * (`new Function`), yang dilarang di Workers. Lapisan ini meniru bagian Fastify yang dipakai AEVIA, dengan urutan
 * siklus request yang sama: CORS → cocokkan route → parse body → validasi (zod) → preHandler → handler → serialisasi
 * respons (zod, membuang kolom di luar skema) → error handler.
 */
import { z } from "zod";

// ---------- Tipe publik ----------

type ZodAny = z.ZodType;
export type Headers = Record<string, string | undefined>;

export interface RouteSchema {
  params?: ZodAny;
  querystring?: ZodAny;
  body?: ZodAny;
  headers?: ZodAny;
  response?: Record<number | string, ZodAny>;
  tags?: string[];
  summary?: string;
  description?: string;
  security?: Record<string, string[]>[];
  hide?: boolean;
  consumes?: string[];
}

type Out<S, K extends string> = S extends { [P in K]: infer T } ? (T extends ZodAny ? z.output<T> : unknown) : unknown;

/** Request yang diterima preHandler dan handler. Modul lain menambah kolom lewat `declare module` (principal, integration). */
export interface Req<P = unknown, B = unknown, Q = unknown> {
  params: P;
  body: B;
  query: Q;
  headers: Headers;
  method: string;
  url: string;
  ip: string;
  id: string;
  server: Kernel;
  routeOptions: { url: string };
}

export interface Reply {
  statusCode: number;
  sent: boolean;
  code(status: number): Reply;
  status(status: number): Reply;
  header(name: string, value: string): Reply;
  getHeader(name: string): string | string[] | undefined;
  type(contentType: string): Reply;
  send(payload?: unknown): Reply;
}

export type Hook = (req: Req<any, any, any>, reply: Reply) => unknown;
export type Handler<S> = (req: Req<Out<S, "params">, Out<S, "body">, Out<S, "querystring">>, reply: Reply) => unknown;

export interface RouteOptions<S extends RouteSchema> {
  schema?: S;
  preHandler?: Hook | Hook[];
  bodyLimit?: number;
}

export type RoutePlugin<O = Record<never, never>> = (app: Kernel, opts: O) => Promise<void>;

type Done = (err: Error | null, value?: unknown) => void;
export type BodyParser = (req: Req, body: any, done: Done) => void;

export interface InjectOptions {
  method?: string;
  url: string;
  headers?: Record<string, string | string[] | undefined>;
  payload?: unknown;
  remoteAddress?: string;
}

export interface InjectResponse {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: string;
  payload: string;
  rawPayload: Buffer;
  json<T = any>(): T;
}

/** Bentuk respons internal sebelum diubah ke Node/Fetch/inject. */
export interface RawResponse {
  status: number;
  headers: Map<string, string | string[]>;
  body: Uint8Array;
}

interface RawRequest {
  method: string;
  url: string;
  headers: Headers;
  body?: Uint8Array;
  ip: string;
}

export interface KernelOptions {
  /** CORS: pantulkan Origin (setara @fastify/cors { origin: true }). */
  cors?: boolean;
  /** Batas body default (byte), sama dengan Fastify. */
  bodyLimit?: number;
}

interface Route {
  method: string;
  path: string;
  segments: string[];
  schema?: RouteSchema;
  preHandlers: Hook[];
  bodyLimit?: number;
  handler: Handler<any>;
  scope: Scope;
}

interface ParserEntry {
  types: string[];
  parseAs: "string" | "buffer";
  bodyLimit?: number;
  fn: BodyParser;
}

interface Scope {
  parent?: Scope;
  parsers: ParserEntry[];
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// ---------- Utilitas ----------

const enc = new TextEncoder();
const dec = new TextDecoder();
const toBytes = (s: string) => enc.encode(s);

function splitPath(p: string): string[] {
  return p.split("/").filter((s, i) => i > 0 || s !== "");
}

function mediaType(ct: string | undefined): string | undefined {
  return ct?.split(";")[0]?.trim().toLowerCase() || undefined;
}

function parseQuery(search: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    const cur = out[k];
    out[k] = cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v];
  }
  return out;
}

/** Parser JSON yang menolak __proto__ / constructor.prototype (setara secure-json-parse "error"). */
export function safeJsonParse(text: string): unknown {
  return JSON.parse(text, function (key, value) {
    if (key === "__proto__") throw new HttpError(400, "FST_ERR_CTP_INVALID_JSON_BODY", "Object contains forbidden prototype property");
    if (key === "constructor" && value && typeof value === "object" && "prototype" in value)
      throw new HttpError(400, "FST_ERR_CTP_INVALID_JSON_BODY", "Object contains forbidden prototype property");
    return value;
  });
}

function validationError(where: string, issues: z.core.$ZodIssue[]) {
  const e = new HttpError(400, "FST_ERR_VALIDATION", `${where} ${issues.map((i) => i.message).join(", ")}`) as HttpError & { validation: unknown[]; validationContext: string };
  e.validation = issues.map((i) => ({ keyword: i.code, instancePath: `/${i.path.join("/")}`, message: i.message }));
  e.validationContext = where;
  return e;
}

function responseSchemaFor(schema: RouteSchema | undefined, status: number): ZodAny | undefined {
  const r = schema?.response;
  if (!r) return undefined;
  return r[status] ?? r[String(status)] ?? r[`${String(status)[0]}xx`] ?? r.default;
}

// ---------- Kernel ----------

const DEFAULT_BODY_LIMIT = 1_048_576;
const CORS_METHODS = "GET,HEAD,POST";

export class Kernel {
  private routes: Route[] = [];
  private root: Scope = { parsers: [] };
  private scope!: Scope;
  private errorHandler: (err: any, req: Req, reply: Reply) => unknown = (err, _req, reply) =>
    reply.code(err?.statusCode ?? 500).send({ error: "server_error", message: String(err?.message ?? err) });
  private notFoundHandler: (req: Req, reply: Reply) => unknown = (req, reply) => reply.code(404).send({ message: `Route ${req.method}:${req.url} not found`, error: "Not Found", statusCode: 404 });
  private reqSeq = 0;
  private openapiBase: Record<string, unknown> | null = null;
  private tagFallback?: (url: string) => string[] | undefined;
  private docs?: (path: string) => Promise<RawResponse | null>;
  private readonly opts: Required<KernelOptions>;

  constructor(opts: KernelOptions = {}, parent?: Kernel, scope?: Scope) {
    this.opts = { cors: opts.cors ?? false, bodyLimit: opts.bodyLimit ?? DEFAULT_BODY_LIMIT };
    if (parent) {
      // Anak (plugin) berbagi tabel route & handler dengan induk, tetapi punya cakupan parser sendiri.
      return Object.assign(Object.create(parent) as Kernel, { scope: scope! });
    }
    this.scope = this.root;
  }

  // --- Registrasi ---

  async register<O>(plugin: RoutePlugin<O>, opts: O): Promise<void> {
    const child = new Kernel({}, this, { parent: this.scope, parsers: [] });
    await plugin(child, opts);
  }

  decorate(name: string, value: unknown) {
    (this.rootKernel() as unknown as Record<string, unknown>)[name] = value;
  }

  private rootKernel(): Kernel {
    let k: Kernel = this;
    while (Object.getPrototypeOf(k) !== Kernel.prototype) k = Object.getPrototypeOf(k);
    return k;
  }

  addContentTypeParser(types: string | string[], opts: { parseAs: "string" | "buffer"; bodyLimit?: number }, fn: BodyParser) {
    this.scope.parsers.unshift({ types: (Array.isArray(types) ? types : [types]).map((t) => t.toLowerCase()), parseAs: opts.parseAs, bodyLimit: opts.bodyLimit, fn });
  }

  /** Parser JSON bawaan (aman dari prototype poisoning) untuk dipakai parser kustom. */
  getDefaultJsonParser(_proto: "error", _constructor: "error"): (req: Req, text: string, done: Done) => void {
    return (_req, text, done) => {
      try {
        done(null, safeJsonParse(text));
      } catch (e) {
        done(e instanceof HttpError ? e : new HttpError(400, "FST_ERR_CTP_INVALID_JSON_BODY", (e as Error).message));
      }
    };
  }

  setErrorHandler(fn: (err: any, req: Req, reply: Reply) => unknown) {
    this.rootKernel().errorHandler = fn;
  }

  setNotFoundHandler(fn: (req: Req, reply: Reply) => unknown) {
    this.rootKernel().notFoundHandler = fn;
  }

  route<S extends RouteSchema>(method: string, path: string, opts: RouteOptions<S>, handler: Handler<S>) {
    const pre = opts.preHandler;
    this.routes.push({
      method,
      path,
      segments: splitPath(path),
      schema: opts.schema,
      preHandlers: pre ? (Array.isArray(pre) ? pre : [pre]) : [],
      bodyLimit: opts.bodyLimit,
      handler: handler as Handler<any>,
      scope: this.scope,
    });
  }

  get<S extends RouteSchema>(path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    this.add("GET", path, opts, handler);
  }
  post<S extends RouteSchema>(path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    this.add("POST", path, opts, handler);
  }
  put<S extends RouteSchema>(path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    this.add("PUT", path, opts, handler);
  }
  patch<S extends RouteSchema>(path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    this.add("PATCH", path, opts, handler);
  }
  delete<S extends RouteSchema>(path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    this.add("DELETE", path, opts, handler);
  }

  private add<S extends RouteSchema>(method: string, path: string, opts: RouteOptions<S> | Handler<S>, handler?: Handler<S>) {
    if (typeof opts === "function") this.route(method, path, {}, opts);
    else this.route(method, path, opts, handler!);
  }

  // --- OpenAPI & dokumentasi ---

  /** Aktifkan /v1/openapi.json: `base` = objek OpenAPI tanpa `paths`. */
  openapi(base: Record<string, unknown>, opts: { defaultTags?: (url: string) => string[] | undefined } = {}) {
    this.rootKernel().openapiBase = base;
    this.rootKernel().tagFallback = opts.defaultTags;
  }

  swagger(): Record<string, unknown> {
    const k = this.rootKernel();
    return buildOpenApi(k.openapiBase ?? { openapi: "3.1.0", info: { title: "API", version: "0" } }, k.routes, k.tagFallback);
  }

  /** Layani halaman dokumentasi (mis. Swagger UI) di bawah /docs. */
  serveDocs(fn: (path: string) => Promise<RawResponse | null>) {
    this.rootKernel().docs = fn;
  }

  printRoutes(_opts?: unknown): string {
    const byPath = new Map<string, string[]>();
    for (const r of this.rootKernel().routes) {
      const m = byPath.get(r.path) ?? [];
      m.push(r.method, ...(r.method === "GET" ? ["HEAD"] : []));
      byPath.set(r.path, m);
    }
    return [...byPath].map(([p, ms]) => `${p} (${ms.join(", ")})`).join("\n") + "\n";
  }

  // --- Siklus hidup (kompatibel dengan pemanggil lama) ---

  async ready() {}
  async close() {}
  withTypeProvider() {
    return this;
  }

  // --- Menjalankan request ---

  async handle(raw: RawRequest): Promise<RawResponse> {
    const k = this.rootKernel();
    const u = new URL(raw.url, "http://localhost");
    const res = new ReplyImpl();
    const req: Req = {
      params: {},
      body: undefined,
      query: parseQuery(u.search),
      headers: raw.headers,
      method: raw.method,
      url: u.pathname + u.search,
      ip: raw.ip,
      id: `req-${(++k.reqSeq).toString(36)}`,
      server: k,
      routeOptions: { url: u.pathname },
    };

    try {
      if (k.opts.cors && this.cors(req, res)) return res.finish(raw.method);

      if (k.docs && (u.pathname === "/docs" || u.pathname.startsWith("/docs/")) && (raw.method === "GET" || raw.method === "HEAD")) {
        const d = await k.docs(u.pathname);
        if (d) {
          for (const [h, v] of res.headerMap) if (!d.headers.has(h)) d.headers.set(h, v);
          return raw.method === "HEAD" ? { ...d, body: new Uint8Array() } : d;
        }
      }

      const match = k.match(raw.method === "HEAD" ? "GET" : raw.method, u.pathname);
      if (!match) {
        await k.notFoundHandler(req, res);
        return res.finish(raw.method);
      }
      const { route, params } = match;
      req.routeOptions = { url: route.path };
      req.params = params;
      res.schema = route.schema;

      req.body = await this.parseBody(route, req, raw.body);

      const s = route.schema;
      if (s) {
        for (const [key, where] of [["headers", "headers"], ["params", "params"], ["querystring", "querystring"], ["body", "body"]] as const) {
          const zs = s[key];
          if (!zs) continue;
          const input = key === "querystring" ? req.query : key === "body" ? req.body : req[key];
          const r = zs.safeParse(input);
          if (!r.success) throw validationError(where, r.error.issues);
          if (key === "querystring") req.query = r.data;
          else if (key === "body") req.body = r.data;
          else if (key === "headers") req.headers = { ...req.headers, ...(r.data as Headers) }; // header lain (Authorization dll.) tetap ada
          else req.params = r.data;
        }
      }

      for (const h of route.preHandlers) {
        await h(req, res);
        if (res.sent) return res.finish(raw.method);
      }

      const out = await route.handler(req as never, res);
      if (!res.sent) res.send(out === res ? undefined : out);
      if (res.pendingError) throw res.pendingError;
      return res.finish(raw.method);
    } catch (err) {
      return this.fail(err, req, res, raw.method);
    }
  }

  private async fail(err: unknown, req: Req, res: ReplyImpl, method: string): Promise<RawResponse> {
    const k = this.rootKernel();
    const keep = new Map([...res.headerMap].filter(([h]) => h.startsWith("access-control-") || h === "vary" || h === "retry-after"));
    res.reset(keep);
    res.schema = undefined;
    try {
      await k.errorHandler(err, req, res);
      if (res.pendingError) throw res.pendingError;
    } catch (e) {
      console.error(e);
      res.reset(keep);
      res.code(500).send({ error: "server_error", message: "Internal Server Error" });
    }
    return res.finish(method);
  }

  /** Mengembalikan true bila request sudah dijawab (preflight). */
  private cors(req: Req, res: ReplyImpl): boolean {
    res.header("vary", "Origin");
    const origin = req.headers.origin;
    if (origin) res.header("access-control-allow-origin", origin);
    if (req.method !== "OPTIONS") return false;
    if (!origin || !req.headers["access-control-request-method"]) {
      res.code(400).type("text/plain").send("Invalid Preflight Request");
      return true;
    }
    res.header("access-control-allow-methods", CORS_METHODS);
    res.header("vary", "Origin, Access-Control-Request-Headers");
    const asked = req.headers["access-control-request-headers"];
    if (asked !== undefined) res.header("access-control-allow-headers", asked);
    res.code(204).header("content-length", "0").send();
    return true;
  }

  private match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    const segs = splitPath(pathname);
    let best: { route: Route; params: Record<string, string>; score: number } | null = null;
    for (const r of this.rootKernel().routes) {
      if (r.method !== method || r.segments.length !== segs.length) continue;
      const params: Record<string, string> = {};
      let score = 0;
      let ok = true;
      for (let i = 0; i < segs.length; i++) {
        const want = r.segments[i]!;
        const got = segs[i]!;
        if (want.startsWith(":")) {
          if (got === "") {
            ok = false;
            break;
          }
          try {
            params[want.slice(1)] = decodeURIComponent(got);
          } catch {
            ok = false;
            break;
          }
        } else if (want === got) score += 1 << (segs.length - i); // segmen statis lebih awal = prioritas lebih tinggi
        else {
          ok = false;
          break;
        }
      }
      if (ok && (!best || score > best.score)) best = { route: r, params, score };
    }
    return best;
  }

  private async parseBody(route: Route, req: Req, body: Uint8Array | undefined): Promise<unknown> {
    if (!body || body.length === 0) {
      // Tanpa isi: parser JSON aplikasi tetap dipanggil bila header JSON dikirim (agar perilaku "kosong = tanpa body" sama).
      const p = mediaType(req.headers["content-type"]) && this.findParser(route.scope, mediaType(req.headers["content-type"])!);
      if (!p || p.parseAs !== "string") return undefined;
      return runParser(p, req, "");
    }
    const ct = mediaType(req.headers["content-type"]);
    const p = ct ? this.findParser(route.scope, ct) : undefined;
    if (!p) throw new HttpError(415, "FST_ERR_CTP_INVALID_MEDIA_TYPE", `Unsupported Media Type: ${ct ?? "(none)"}`);
    const limit = route.bodyLimit ?? p.bodyLimit ?? this.rootKernel().opts.bodyLimit;
    if (body.length > limit) throw new HttpError(413, "FST_ERR_CTP_BODY_TOO_LARGE", "Request body is too large");
    return runParser(p, req, p.parseAs === "string" ? dec.decode(body) : Buffer.from(body.buffer, body.byteOffset, body.byteLength));
  }

  private findParser(scope: Scope, ct: string): ParserEntry | undefined {
    for (let s: Scope | undefined = scope; s; s = s.parent) {
      const p = s.parsers.find((x) => x.types.includes(ct));
      if (p) return p;
    }
    if (ct === "application/json") return { types: [ct], parseAs: "string", fn: this.getDefaultJsonParser("error", "error") };
    return undefined;
  }

  // --- Adaptor ---

  /** Uji tanpa jaringan, kompatibel dengan `fastify.inject` (light-my-request) untuk bentuk yang dipakai tes. */
  async inject(opts: InjectOptions | string): Promise<InjectResponse> {
    const o = typeof opts === "string" ? { url: opts } : opts;
    const headers: Headers = {};
    for (const [h, v] of Object.entries(o.headers ?? {})) if (v !== undefined) headers[h.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
    let body: Uint8Array | undefined;
    const p = o.payload;
    if (p !== undefined && p !== null) {
      if (typeof p === "string") body = toBytes(p);
      else if (p instanceof Uint8Array) body = p;
      else {
        body = toBytes(JSON.stringify(p));
        headers["content-type"] ??= "application/json";
      }
    }
    if (body) headers["content-length"] = String(body.length);
    const r = await this.handle({ method: (o.method ?? "GET").toUpperCase(), url: o.url, headers, body, ip: o.remoteAddress ?? "127.0.0.1" });
    const raw = Buffer.from(r.body.buffer, r.body.byteOffset, r.body.byteLength);
    const text = raw.toString("utf8");
    const out: Record<string, string | string[]> = Object.fromEntries(r.headers);
    out["content-length"] ??= String(raw.length);
    return { statusCode: r.status, headers: out, body: text, payload: text, rawPayload: raw, json: () => JSON.parse(text) };
  }

  /** Fetch API (Cloudflare Workers). */
  async fetch(request: Request, ip?: string): Promise<Response> {
    const headers: Headers = {};
    request.headers.forEach((v, k) => (headers[k] = v));
    const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.body !== null;
    const body = hasBody ? new Uint8Array(await request.arrayBuffer()) : undefined;
    const r = await this.handle({ method: request.method, url: request.url, headers, body, ip: ip ?? headers["cf-connecting-ip"] ?? "127.0.0.1" });
    const h = new globalThis.Headers();
    for (const [k, v] of r.headers) for (const one of Array.isArray(v) ? v : [v]) h.append(k, one);
    const noBody = request.method === "HEAD" || r.status === 204 || r.status === 304;
    return new Response(noBody ? null : r.body, { status: r.status, headers: h });
  }

  /** Server Node (pengembangan lokal / server biasa). */
  async listen({ port, host = "0.0.0.0" }: { port: number; host?: string }): Promise<void> {
    const http = await import("node:http");
    const MAX = 32 * 1024 * 1024;
    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > MAX) {
          res.writeHead(413).end();
          req.destroy();
          return;
        }
        chunks.push(c as Buffer);
      }
      const headers: Headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
      const r = await this.handle({ method: req.method ?? "GET", url: req.url ?? "/", headers, body: chunks.length ? Buffer.concat(chunks) : undefined, ip: req.socket.remoteAddress ?? "" });
      const out: Record<string, string | string[]> = Object.fromEntries(r.headers);
      out["content-length"] ??= String(r.body.length);
      res.writeHead(r.status, out);
      res.end(r.body);
    });
    await new Promise<void>((resolve) => server.listen(port, host, resolve));
  }
}

async function runParser(p: ParserEntry, req: Req, body: string | Buffer): Promise<unknown> {
  return new Promise((resolve, reject) => {
    try {
      p.fn(req, body, (err, value) => (err ? reject((err as { statusCode?: number }).statusCode ? err : Object.assign(err, { statusCode: 400 })) : resolve(value)));
    } catch (e) {
      reject(e);
    }
  });
}

class ReplyImpl implements Reply {
  statusCode = 200;
  sent = false;
  headerMap = new Map<string, string | string[]>();
  schema?: RouteSchema;
  payload: Uint8Array = new Uint8Array();
  pendingError?: unknown;

  reset(keep: Map<string, string | string[]>) {
    this.statusCode = 200;
    this.sent = false;
    this.headerMap = new Map(keep);
    this.payload = new Uint8Array();
    this.pendingError = undefined;
  }

  code(status: number) {
    this.statusCode = status;
    return this;
  }
  status(status: number) {
    return this.code(status);
  }
  header(name: string, value: string) {
    const k = name.toLowerCase();
    if (k === "set-cookie") {
      const cur = this.headerMap.get(k);
      this.headerMap.set(k, cur === undefined ? value : [...(Array.isArray(cur) ? cur : [cur]), value]);
    } else this.headerMap.set(k, value);
    return this;
  }
  getHeader(name: string) {
    return this.headerMap.get(name.toLowerCase());
  }
  type(contentType: string) {
    return this.header("content-type", contentType);
  }
  send(payload?: unknown) {
    if (this.sent) return this;
    this.sent = true;
    try {
      this.payload = this.serialize(payload);
    } catch (e) {
      this.pendingError = e;
    }
    return this;
  }

  private serialize(payload: unknown): Uint8Array {
    if (payload === undefined) return new Uint8Array();
    if (payload instanceof Uint8Array) {
      if (!this.headerMap.has("content-type")) this.header("content-type", "application/octet-stream");
      return payload;
    }
    if (typeof payload === "string") {
      if (!this.headerMap.has("content-type")) this.header("content-type", "text/plain; charset=utf-8");
      return toBytes(payload);
    }
    const zs = responseSchemaFor(this.schema, this.statusCode);
    let data: unknown = payload;
    if (zs) {
      const r = z.safeEncode(zs, payload);
      if (!r.success) throw Object.assign(new HttpError(500, "FST_ERR_RESPONSE_SERIALIZATION", "Response doesn't match the schema"), { cause: r.error });
      data = r.data;
    }
    if (!this.headerMap.has("content-type")) this.header("content-type", "application/json; charset=utf-8");
    return toBytes(JSON.stringify(data));
  }

  finish(method: string): RawResponse {
    if (!this.sent) this.send();
    const body = method === "HEAD" ? new Uint8Array() : this.payload;
    if (method === "HEAD" && !this.headerMap.has("content-length")) this.headerMap.set("content-length", String(this.payload.length));
    return { status: this.statusCode, headers: this.headerMap, body };
  }
}

// ---------- OpenAPI ----------

const IDENTITY = new Set(["id", "$id", "$schema"]);

function sanitize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sanitize);
  if (v === null || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, c] of Object.entries(v)) {
    if (IDENTITY.has(k)) continue;
    if (k === "properties" && c && typeof c === "object") out[k] = Object.fromEntries(Object.entries(c).map(([n, s]) => [n, sanitize(s)]));
    else if (["items", "additionalProperties", "not"].includes(k)) out[k] = c && typeof c === "object" ? sanitize(c) : c;
    else if (["allOf", "anyOf", "oneOf", "prefixItems"].includes(k)) out[k] = Array.isArray(c) ? c.map(sanitize) : c;
    else out[k] = c;
  }
  return out;
}

/** zod → JSON Schema 2020-12 (OpenAPI 3.1). $defs dari skema rekursif dipindah ke components.schemas. */
function toJson(schema: ZodAny, io: "input" | "output", defs: Record<string, unknown>): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io,
    unrepresentable: "any",
    cycles: "ref",
    reused: "inline",
    override: (ctx) => {
      const def = (ctx.zodSchema as unknown as { _zod: { def: { type: string } } })._zod.def;
      if (def.type === "union" && Array.isArray(ctx.jsonSchema.anyOf)) ctx.jsonSchema.anyOf = ctx.jsonSchema.anyOf.filter((s) => Object.keys(s).length > 0);
      if (def.type === "date" && io === "output") Object.assign(ctx.jsonSchema, { type: "string", format: "date-time" });
      if (def.type === "undefined" && io === "output") ctx.jsonSchema.type = "null";
    },
  }) as Record<string, unknown>;
  const { $defs, ...rest } = raw as { $defs?: Record<string, unknown> };
  for (const [k, v] of Object.entries($defs ?? {})) defs[k] = sanitize(v);
  return JSON.parse(JSON.stringify(sanitize(rest)).replaceAll('"#/$defs/', '"#/components/schemas/'));
}

function buildOpenApi(base: Record<string, unknown>, routes: Route[], defaultTags?: (url: string) => string[] | undefined): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  const defs: Record<string, unknown> = {};
  for (const r of routes) {
    const s = r.schema ?? {};
    if (s.hide) continue;
    const op: Record<string, unknown> = {};
    const tags = s.tags ?? defaultTags?.(r.path);
    if (tags) op.tags = tags;
    if (s.summary) op.summary = s.summary;
    if (s.description) op.description = s.description;
    const parameters: unknown[] = [];
    for (const [key, where] of [["params", "path"], ["querystring", "query"], ["headers", "header"]] as const) {
      const zs = s[key];
      if (!zs) continue;
      const j = toJson(zs, "input", defs) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
      for (const [name, prop] of Object.entries(j.properties ?? {})) {
        const { description, ...schema } = prop;
        parameters.push({ schema, in: where, name, required: where === "path" ? true : (j.required ?? []).includes(name), ...(description ? { description } : {}) });
      }
    }
    if (parameters.length) op.parameters = parameters;
    if (s.body) {
      const types = s.consumes ?? ["application/json"];
      op.requestBody = { content: Object.fromEntries(types.map((t) => [t, { schema: toJson(s.body!, "input", defs) }])) };
    }
    const responses: Record<string, unknown> = {};
    for (const [code, zs] of Object.entries(s.response ?? {})) {
      const j = toJson(zs, "output", defs);
      const description = typeof j.description === "string" ? j.description : "Default Response";
      responses[code] = { description, content: { "application/json": { schema: j } } };
    }
    if (!Object.keys(responses).length) responses["200"] = { description: "Default Response" };
    op.responses = responses;
    if (s.security) op.security = s.security;
    const p = r.path.replace(/:(\w+)/g, "{$1}");
    (paths[p] ??= {})[r.method.toLowerCase()] = op;
  }
  const components = { ...((base.components as Record<string, unknown>) ?? {}) };
  if (Object.keys(defs).length) components.schemas = { ...((components.schemas as Record<string, unknown>) ?? {}), ...defs };
  return { ...base, components, paths };
}

export function createKernel(opts?: KernelOptions): Kernel {
  return new Kernel(opts);
}
