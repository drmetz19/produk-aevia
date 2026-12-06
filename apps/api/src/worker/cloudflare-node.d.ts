declare module "cloudflare:node" {
  export function httpServerHandler(opts: { port: number }): { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> };
}
