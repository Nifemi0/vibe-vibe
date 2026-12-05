import cors from "@fastify/cors";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { RULES_VERSION } from "@degen/engine";
import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import { forbidden, HttpError, notFound, unauthorized, badRequest } from "./errors.js";
import type { PriceSource } from "./market/priceSource.js";
import { issueNonce, issueToken, verifySiwe, verifyToken, type Session } from "./services/auth.js";
import { dailyLeaderboard, getRun, startRun, startRunSchema, submitRun, submitRunSchema, ACTS_AVAILABLE } from "./services/runs.js";
import { ensureDailySeed, getDailySeed } from "./services/seeds.js";
import { balance, history, settleDaily, VIBE_RULES } from "./services/vibe.js";
import { isDateString, utcDate } from "./time.js";

export interface AppDeps {
  config: Config;
  db: Db;
  prices: PriceSource;
  /** Injectable clock for tests. */
  now?: () => Date;
  logger?: boolean;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { config, db, prices } = deps;
  const now = deps.now ?? (() => new Date());
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 4 * 1024 * 1024 });

  void app.register(cors, { origin: config.CORS_ORIGIN.split(",").map((s) => s.trim()) });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: "invalid_request", message: "Invalid request", details: err.issues });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: "bad_request", message: (err as Error).message });
    app.log.error(err);
    return reply.status(500).send({ error: "internal", message: "Something went wrong" });
  });

  async function session(req: FastifyRequest): Promise<Session> {
    const h = req.headers.authorization;
    if (!h?.startsWith("Bearer ")) throw unauthorized();
    return verifyToken(config, h.slice(7));
  }

  function requireAdmin(req: FastifyRequest): void {
    if (!config.ADMIN_TOKEN) throw notFound();
    if (req.headers.authorization !== `Bearer ${config.ADMIN_TOKEN}`) throw forbidden();
  }

  function dateParam(raw: string): string {
    const d = raw === "today" ? utcDate(now()) : raw;
    if (!isDateString(d)) throw badRequest("bad_date", "Use YYYY-MM-DD or 'today'");
    return d;
  }

  // --- Meta -----------------------------------------------------------------
  app.get("/health", async () => {
    await db.query("SELECT 1");
    return { ok: true, rulesVersion: RULES_VERSION, priceSource: prices.name };
  });

  app.get("/rules", async () => ({ rulesVersion: RULES_VERSION, acts: ACTS_AVAILABLE, vibe: VIBE_RULES, chainId: config.CHAIN_ID }));

  // --- Auth (SIWE) ----------------------------------------------------------
  app.post("/auth/nonce", async () => {
    const n = await issueNonce(db, now());
    return { ...n, domain: config.SIWE_DOMAIN, uri: config.SIWE_URI, chainId: config.CHAIN_ID };
  });

  app.post("/auth/verify", async (req) => {
    const body = z.object({ message: z.string().max(4000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) }).parse(req.body);
    const s = await verifySiwe(db, config, body.message, body.signature, now());
    return { token: await issueToken(config, s), address: s.address, playerId: s.playerId };
  });

  app.get("/me", async (req) => {
    const s = await session(req);
    return { playerId: s.playerId, address: s.address, vibe: await balance(db, s.playerId) };
  });

  app.get("/me/vibe", async (req) => {
    const s = await session(req);
    return { balance: await balance(db, s.playerId), history: await history(db, s.playerId) };
  });

  // --- Market Seed ----------------------------------------------------------
  app.get<{ Params: { date: string } }>("/seeds/:date", async (req) => {
    const date = dateParam(req.params.date);
    const today = utcDate(now());
    const seed = date === today ? await ensureDailySeed(db, date, prices, now()) : await getDailySeed(db, date);
    if (!seed) throw notFound(`No Market Seed for ${date}`);
    return seed;
  });

  // --- Runs -----------------------------------------------------------------
  app.post("/runs", async (req, reply) => {
    const s = await session(req);
    const input = startRunSchema.parse(req.body ?? {});
    const { run, resumed } = await startRun(db, s.playerId, input, prices, now());
    return reply.status(resumed ? 200 : 201).send({ run, resumed });
  });

  app.get<{ Params: { id: string } }>("/runs/:id", async (req) => {
    const run = await getRun(db, req.params.id);
    if (!run) throw notFound("Run not found");
    if (run.status !== "verified") {
      const s = await session(req).catch(() => null);
      if (!s || s.playerId !== run.playerId) throw notFound("Run not found");
    }
    const { playerId: _p, ...pub } = run;
    const actions = run.status === "verified" ? (await db.query("SELECT actions FROM runs WHERE id = $1", [run.id])).rows[0].actions : undefined;
    return { run: pub, actions };
  });

  app.post<{ Params: { id: string } }>("/runs/:id/submit", async (req) => {
    const s = await session(req);
    const body = submitRunSchema.parse(req.body);
    const run = await getRun(db, req.params.id);
    if (!run) throw notFound("Run not found");
    return submitRun(db, s.playerId, run.id, body, now());
  });

  // --- Leaderboards ---------------------------------------------------------
  app.get<{ Params: { date: string }; Querystring: { limit?: string; offset?: string } }>("/leaderboard/daily/:date", async (req) => {
    const date = dateParam(req.params.date);
    const q = z
      .object({ limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0) })
      .parse(req.query);
    return dailyLeaderboard(db, date, q.limit, q.offset);
  });

  // --- Admin / jobs ---------------------------------------------------------
  app.post<{ Params: { date: string } }>("/admin/seeds/:date", async (req) => {
    requireAdmin(req);
    return ensureDailySeed(db, dateParam(req.params.date), prices, now());
  });

  app.post<{ Params: { date: string } }>("/admin/daily/:date/settle", async (req) => {
    requireAdmin(req);
    return settleDaily(db, dateParam(req.params.date), now());
  });

  return app;
}
