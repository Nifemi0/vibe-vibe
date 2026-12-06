import type { FastifyInstance } from "fastify";

/**
 * Serves apps/api from the web app's own origin at /api/*, so one Vercel project (and one
 * Deployment Protection setting) covers both. Turned on by DATABASE_URL; the web app sets
 * NEXT_PUBLIC_API_URL=/api to use it. Migrations run at build time (see vercel.json).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let appPromise: Promise<FastifyInstance> | null = null;

async function getApp(): Promise<FastifyInstance> {
  appPromise ??= (async () => {
    const [{ buildApp }, { loadConfig }, { createPool }, { priceSourceFromConfig }] = await Promise.all([
      import("@degen/api/app"),
      import("@degen/api/config"),
      import("@degen/api/pool"),
      import("@degen/api/prices"),
    ]);
    const config = loadConfig({ TRUST_PROXY: "true", ...process.env });
    const db = createPool(config.DATABASE_URL);
    const app = buildApp({ config, db, prices: priceSourceFromConfig(config), logger: false });
    await app.ready();
    return app;
  })();
  return appPromise.catch((err) => {
    appPromise = null;
    throw err;
  });
}

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  if (!process.env.DATABASE_URL) {
    return Response.json({ error: "no_api", message: "The game server isn't configured" }, { status: 503 });
  }
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => {
    headers[k] = v;
  });
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  const app = await getApp();
  const res = await app.inject({
    method: req.method as "GET",
    url: `/${path.map(encodeURIComponent).join("/")}${url.search}`,
    headers,
    payload: body,
  });
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (v === undefined || k === "content-length" || k === "transfer-encoding" || k === "connection") continue;
    for (const one of Array.isArray(v) ? v : [v]) out.append(k, String(one));
  }
  return new Response(res.rawPayload.length ? new Uint8Array(res.rawPayload) : null, { status: res.statusCode, headers: out });
}

export { handle as GET, handle as POST, handle as OPTIONS };
