import type { FastifyInstance } from "fastify";

/**
 * Serves apps/api from the web app's own origin at /api/*, so one Vercel project (and one
 * Deployment Protection setting) covers both. Turned on by DATABASE_URL; the web app sets
 * NEXT_PUBLIC_API_URL=/api to use it. Migrations run at build time (see vercel.json).
 *
 * On Vercel it only serves Production: preview builds of any branch get the same DATABASE_URL
 * from the Neon integration, and must not read or write the live database.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Server {
  app: FastifyInstance;
  /** Per-IP requests per minute; sign-in routes get a fifth. 0 = off. */
  limit: number;
  hit: (key: string, limit: number) => Promise<{ allowed: boolean; count: number; limit: number; resetIn: number }>;
}

let appPromise: Promise<Server> | null = null;

async function getApp(): Promise<Server> {
  appPromise ??= (async () => {
    const [{ buildApp }, { loadConfig }, { createPool }, { priceSourceFromConfig }, { hitRateLimit }] = await Promise.all([
      import("@degen/api/app"),
      import("@degen/api/config"),
      import("@degen/api/pool"),
      import("@degen/api/prices"),
      import("@degen/api/rate-limit"),
    ]);
    const config = loadConfig({ TRUST_PROXY: "true", ...process.env });
    const db = createPool(config.DATABASE_URL);
    const app = buildApp({ config, db, prices: priceSourceFromConfig(config), logger: false });
    await app.ready();
    return { app, limit: config.RATE_LIMIT_PER_MIN, hit: (key, limit) => hitRateLimit(db, key, limit) };
  })();
  return appPromise.catch((err) => {
    appPromise = null;
    throw err;
  });
}

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const vercelEnv = process.env.VERCEL_ENV;
  if (!process.env.DATABASE_URL || (vercelEnv && vercelEnv !== "production")) {
    return Response.json({ error: "no_api", message: "The game server isn't configured" }, { status: 503 });
  }
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => {
    headers[k] = v;
  });
  // Rate limits key on the client IP. Use the address Vercel's edge saw, never a client-sent
  // X-Forwarded-For chain, so nobody can spoof their way into a fresh bucket.
  const clientIp = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip");
  if (clientIp) headers["x-forwarded-for"] = clientIp.split(",")[0]!.trim();
  else delete headers["x-forwarded-for"];
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  const { app, limit, hit } = await getApp();

  // Shared limiter: serverless instances don't share memory, so the API's in-process limiter
  // alone lets a client through again on every fresh instance. Count per IP in Postgres.
  const route = path[0] ?? "";
  if (limit > 0 && clientIp && route !== "cron") {
    const auth = route === "auth";
    const r = await hit(`${auth ? "auth" : "all"}:${headers["x-forwarded-for"]}`, auth ? Math.max(5, Math.floor(limit / 5)) : limit);
    if (!r.allowed) {
      return Response.json(
        { error: "rate_limited", message: "Too many requests, slow down" },
        { status: 429, headers: { "retry-after": String(r.resetIn), "x-ratelimit-limit": String(r.limit), "x-ratelimit-remaining": "0" } },
      );
    }
  }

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
