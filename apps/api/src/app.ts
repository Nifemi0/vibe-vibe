import { timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { RULES_VERSION } from "@degen/engine";
import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import { forbidden, HttpError, notFound, unauthorized, badRequest } from "./errors.js";
import type { PriceSource } from "./market/priceSource.js";
import { issueNonce, issueToken, verifySiwe, verifyToken, type Session } from "./services/auth.js";
import {
  ACTS_AVAILABLE,
  commitActions,
  commitSchema,
  dailyLeaderboard,
  getRun,
  startRun,
  ascensionUnlocked,
  startRunSchema,
  submitRun,
  submitRunSchema,
} from "./services/runs.js";
import { ensureDailySeed, getDailySeed } from "./services/seeds.js";
import {
  dueSeasons,
  getSeason,
  lockerItems,
  playerStanding,
  seasonForDate,
  seasonInfo,
  seasonStandings,
  settleSeason,
} from "./services/seasons.js";
import { balance, history, settleDaily, VIBE_RULES } from "./services/vibe.js";
import { SEASON_TIERS, SP_RULES, addDays, tierForPoints } from "@degen/engine";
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
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 4 * 1024 * 1024, trustProxy: config.TRUST_PROXY === "true" ? true : config.TRUST_PROXY || false,
  });

  void app.register(cors, { origin: config.CORS_ORIGIN.split(",").map((s) => s.trim()) });
  const limit = config.RATE_LIMIT_PER_MIN;
  if (limit > 0) void app.register(rateLimit, { max: limit, timeWindow: "1 minute" });
  /** Tighter per-IP limit for unauthenticated sign-in routes (each nonce is a DB row). */
  const authLimit = limit > 0 ? { config: { rateLimit: { max: Math.max(5, Math.floor(limit / 5)), timeWindow: "1 minute" } } } : {};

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
    const got = Buffer.from(req.headers.authorization ?? "");
    const want = Buffer.from(`Bearer ${config.ADMIN_TOKEN}`);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw forbidden();
  }

  /** Vercel Cron calls with `Authorization: Bearer $CRON_SECRET`. Off (404) without a secret. */
  function requireCron(req: FastifyRequest): void {
    if (!config.CRON_SECRET) throw notFound();
    const got = Buffer.from(req.headers.authorization ?? "");
    const want = Buffer.from(`Bearer ${config.CRON_SECRET}`);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw forbidden();
  }

  function seasonParam(raw: string): number {
    if (raw === "current") return seasonForDate(utcDate(now())).number;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) throw badRequest("bad_season", "Use a season number or 'current'");
    if (getSeason(n).startsOn > utcDate(now())) throw notFound("That season hasn't started");
    return n;
  }

  function dateParam(raw: string): string {
    const d = raw === "today" ? utcDate(now()) : raw;
    if (!isDateString(d)) throw badRequest("bad_date", "Use YYYY-MM-DD or 'today'");
    return d;
  }

  // Routes live in a child plugin so they register after the rate limiter (which hooks onRoute).
  void app.register(async (app) => {
    // --- Meta -----------------------------------------------------------------
    app.get("/health", async () => {
      await db.query("SELECT 1");
      return { ok: true, rulesVersion: RULES_VERSION, priceSource: prices.name };
    });

    app.get("/rules", async () => ({ rulesVersion: RULES_VERSION, acts: ACTS_AVAILABLE, vibe: VIBE_RULES, chainId: config.CHAIN_ID }));

    // --- Auth (SIWE) ----------------------------------------------------------
    app.post("/auth/nonce", authLimit, async () => {
      const n = await issueNonce(db, now());
      return { ...n, domain: config.SIWE_DOMAIN, uri: config.SIWE_URI, chainId: config.CHAIN_ID };
    });

    app.post("/auth/verify", authLimit, async (req) => {
      const body = z.object({ message: z.string().max(4000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) }).parse(req.body);
      const s = await verifySiwe(db, config, body.message, body.signature, now());
      return { token: await issueToken(config, s), address: s.address, playerId: s.playerId };
    });

    app.get("/me", async (req) => {
      const s = await session(req);
      return {
        playerId: s.playerId,
        address: s.address,
        vibe: await balance(db, s.playerId),
        ascensionUnlocked: await ascensionUnlocked(db, s.playerId),
      };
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
      const started = await startRun(db, s.playerId, input, prices, now());
      return reply.status(started.resumed ? 200 : 201).send(started);
    });

    app.get<{ Params: { id: string } }>("/runs/:id", async (req) => {
      const run = await getRun(db, req.params.id);
      if (!run) throw notFound("Run not found");
      if (run.status !== "verified") {
        const s = await session(req).catch(() => null);
        if (!s || s.playerId !== run.playerId) throw notFound("Run not found");
      }
      const { playerId: _p, ...pub } = run;
      // Daily replays stay private until the day is settled, so nobody can copy the
      // leader's route and picks while the day is still open.
      let open = run.status === "verified";
      if (open && run.mode === "daily") open = !!(await getDailySeed(db, run.dailyDate!))?.settledAt;
      const actions = open ? (await db.query("SELECT actions FROM runs WHERE id = $1", [run.id])).rows[0].actions : undefined;
      return { run: pub, actions };
    });

    app.post<{ Params: { id: string } }>("/runs/:id/actions", async (req) => {
      const s = await session(req);
      const body = commitSchema.parse(req.body);
      const run = await getRun(db, req.params.id);
      if (!run) throw notFound("Run not found");
      return commitActions(db, s.playerId, run.id, body, now());
    });

    app.post<{ Params: { id: string } }>("/runs/:id/submit", async (req) => {
      const s = await session(req);
      const body = submitRunSchema.parse(req.body);
      const run = await getRun(db, req.params.id);
      if (!run) throw notFound("Run not found");
      return submitRun(db, s.playerId, run.id, body, now());
    });

    // --- Seasons --------------------------------------------------------------
    app.get<{ Params: { season: string } }>("/seasons/:season", async (req) => {
      const today = utcDate(now());
      const n = seasonParam(req.params.season);
      const info = await seasonInfo(db, getSeason(n), today);
      return { ...info, tiers: SEASON_TIERS, points: SP_RULES, next: n > 0 ? getSeason(n + 1) : getSeason(1) };
    });

    app.get<{ Params: { season: string }; Querystring: { limit?: string; offset?: string } }>("/seasons/:season/standings", async (req) => {
      const n = seasonParam(req.params.season);
      const q = z
        .object({ limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0) })
        .parse(req.query);
      if (n === 0) return { season: 0, final: false, total: 0, entries: [] };
      return seasonStandings(db, n, q.limit, q.offset);
    });

    app.get("/me/season", async (req) => {
      const s = await session(req);
      const season = seasonForDate(utcDate(now()));
      const standing = season.number > 0 ? await playerStanding(db, season.number, s.playerId) : { points: 0, rank: null };
      const t = tierForPoints(standing.points);
      return { season: season.number, points: standing.points, rank: standing.rank, tier: t.tier.id, next: t.next?.id ?? null, progress: t.progress };
    });

    app.get("/me/locker", async (req) => {
      const s = await session(req);
      return { items: await lockerItems(db, s.playerId) };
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

    /** Private player counts for the owner. Wallet players only: guests never reach the database. */
    app.get("/admin/stats", async (req) => {
      requireAdmin(req);
      const { rows } = await db.query(`
        SELECT
          (SELECT count(*) FROM players)::int AS players,
          (SELECT count(*) FROM players WHERE created_at > $1::timestamptz - interval '7 days')::int AS new_7d,
          (SELECT count(*) FROM players WHERE last_login_at > $1::timestamptz - interval '1 day')::int AS signed_in_24h,
          (SELECT count(*) FROM players WHERE last_login_at > $1::timestamptz - interval '7 days')::int AS signed_in_7d,
          (SELECT count(DISTINCT player_id) FROM runs WHERE created_at > $1::timestamptz - interval '7 days')::int AS played_7d,
          (SELECT count(*) FROM runs WHERE created_at > $1::timestamptz - interval '7 days')::int AS runs_7d,
          (SELECT count(*) FROM runs)::int AS runs_total`, [now()]);
      const r = rows[0];
      return {
        players: r.players,
        newLast7Days: r.new_7d,
        signedInLast24h: r.signed_in_24h,
        signedInLast7Days: r.signed_in_7d,
        playedLast7Days: r.played_7d,
        runsLast7Days: r.runs_7d,
        runsTotal: r.runs_total,
        at: now().toISOString(),
      };
    });

    app.post<{ Params: { season: string } }>("/admin/seasons/:season/settle", async (req) => {
      requireAdmin(req);
      return settleSeason(db, seasonParam(req.params.season), now());
    });

    /**
     * The daily job (Vercel Cron, shortly after 00:00 UTC): build today's Market Seed from
     * Chainlink, settle yesterday's Daily board, and close any season that has ended.
     * Each step is idempotent, so a retry or a manual call is safe.
     */
    app.get("/cron/daily", async (req) => {
      requireCron(req);
      const today = utcDate(now());
      const out: Record<string, unknown> = { today };
      try {
        const seed = await ensureDailySeed(db, today, prices, now());
        out.seed = { date: seed.date, source: seed.source, modifiers: seed.modifiers };
      } catch (err) {
        out.seed = { error: (err as Error).message };
      }
      const yesterday = addDays(today, -1);
      if (await getDailySeed(db, yesterday)) {
        const st = await settleDaily(db, yesterday, now());
        out.daily = { date: st.date, players: st.players, awards: st.awards.length, alreadySettled: st.alreadySettled };
      }
      const seasons = [];
      for (const n of await dueSeasons(db, today)) {
        const st = await settleSeason(db, n, now());
        seasons.push({ season: n, players: st.players, rewards: st.rewards.length });
      }
      out.seasons = seasons;
      return out;
    });
  });

  return app;
}
