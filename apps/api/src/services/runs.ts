import { randomBytes } from "node:crypto";
import { z } from "zod";
import { NEUTRAL_MODIFIERS, RULES_VERSION, replayRun, type Action, type RunConfig, type RunSummary } from "@degen/engine";
import { withTx, type Db, type Queryable } from "../db/pool.js";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../errors.js";
import type { PriceSource } from "../market/priceSource.js";
import { utcDate } from "../time.js";
import { ensureDailySeed, getDailySeed } from "./seeds.js";
import { awardRunVibe } from "./vibe.js";

/** Acts available in this build. Bump as Acts 2 and 3 land. */
export const ACTS_AVAILABLE = 1;
export const MAX_ASCENSION = 15;

const int = z.number().int();
export const actionSchema: z.ZodType<Action> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pick_bonus"), index: int }),
  z.object({ type: z.literal("choose_node"), nodeId: z.string().max(32) }),
  z.object({ type: z.literal("play_card"), uid: int, target: int.optional(), positionId: int.optional() }),
  z.object({ type: z.literal("shift_leverage"), dir: z.enum(["up", "down"]) }),
  z.object({ type: z.literal("end_turn") }),
  z.object({ type: z.literal("pick_card_reward"), index: int.nullable() }),
  z.object({ type: z.literal("rest_heal") }),
  z.object({ type: z.literal("rest_upgrade"), uid: int }),
  z.object({ type: z.literal("shop_buy_card"), slot: int }),
  z.object({ type: z.literal("shop_buy_relic") }),
  z.object({ type: z.literal("shop_remove_card"), uid: int }),
  z.object({ type: z.literal("event_choice"), index: int }),
  z.object({ type: z.literal("leave") }),
]) as z.ZodType<Action>;

export const startRunSchema = z.object({
  mode: z.enum(["daily", "free"]),
  /** Free Run only: a custom seed. */
  seed: z.string().min(1).max(64).optional(),
  /** Free Run only: replay a past day's Market Seed (unranked). */
  date: z.string().optional(),
  ascension: z.number().int().min(0).max(MAX_ASCENSION).optional(),
});
export type StartRunInput = z.infer<typeof startRunSchema>;

export const submitRunSchema = z.object({
  actions: z.array(actionSchema).max(20_000),
  /** The client's final-state checksum. If given, it must match the server's replay. */
  checksum: z.string().max(64).optional(),
});

export interface RunRecord {
  id: string;
  mode: "free" | "daily";
  dailyDate: string | null;
  config: RunConfig;
  rulesVersion: string;
  status: "active" | "verified" | "rejected";
  createdAt: string;
  submittedAt: string | null;
  score: number | null;
  outcome: string | null;
  result: RunSummary | null;
  rejectReason: string | null;
}

function toRecord(r: Record<string, any>): RunRecord {
  return {
    id: r.id,
    mode: r.mode,
    dailyDate: r.daily_date,
    config: r.config,
    rulesVersion: r.rules_version,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    submittedAt: r.submitted_at ? r.submitted_at.toISOString() : null,
    score: r.score,
    outcome: r.outcome,
    result: r.result,
    rejectReason: r.reject_reason,
  };
}

export async function getRun(db: Queryable, id: string): Promise<(RunRecord & { playerId: number }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await db.query("SELECT * FROM runs WHERE id = $1", [id]);
  return r.rows[0] ? { ...toRecord(r.rows[0]), playerId: r.rows[0].player_id } : null;
}

/** Start a run. Daily runs: one ranked attempt per player per day; a reload resumes it. */
export async function startRun(
  db: Db,
  playerId: number,
  input: StartRunInput,
  prices: PriceSource,
  now = new Date(),
): Promise<{ run: RunRecord; resumed: boolean }> {
  if (input.mode === "daily") {
    if (input.seed || input.date || input.ascension) throw badRequest("bad_daily", "Daily runs use today's seed at Ascension 0");
    const date = utcDate(now);
    const daily = await ensureDailySeed(db, date, prices, now);
    const config: RunConfig = { seed: daily.seed, mode: "daily", trader: "bull", ascension: 0, modifiers: daily.modifiers, acts: ACTS_AVAILABLE };
    const ins = await db.query(
      `INSERT INTO runs (player_id, mode, daily_date, config, rules_version) VALUES ($1, 'daily', $2, $3, $4)
       ON CONFLICT (player_id, daily_date) WHERE mode = 'daily' DO NOTHING RETURNING *`,
      [playerId, date, JSON.stringify(config), RULES_VERSION],
    );
    if (ins.rows[0]) return { run: toRecord(ins.rows[0]), resumed: false };
    const existing = await db.query("SELECT * FROM runs WHERE player_id = $1 AND mode = 'daily' AND daily_date = $2", [playerId, date]);
    const rec = toRecord(existing.rows[0]);
    if (rec.status !== "active") throw conflict("daily_done", "You've already played today's Daily Run");
    return { run: rec, resumed: true };
  }

  let seed = input.seed ?? randomBytes(8).toString("hex");
  let modifiers = NEUTRAL_MODIFIERS;
  if (input.date) {
    const past = await getDailySeed(db, input.date);
    if (!past) throw notFound(`No Market Seed for ${input.date}`);
    if (input.date >= utcDate(now)) throw badRequest("not_past", "Only past days can be replayed in Free Run");
    seed = past.seed;
    modifiers = past.modifiers;
  }
  const config: RunConfig = { seed, mode: "free", trader: "bull", ascension: input.ascension ?? 0, modifiers, acts: ACTS_AVAILABLE };
  const ins = await db.query(
    `INSERT INTO runs (player_id, mode, config, rules_version) VALUES ($1, 'free', $2, $3) RETURNING *`,
    [playerId, JSON.stringify(config), RULES_VERSION],
  );
  return { run: toRecord(ins.rows[0]), resumed: false };
}

export interface SubmitResult {
  run: RunRecord;
  summary: RunSummary;
  vibeAwarded: number;
}

/**
 * Verify a finished run by replaying its action log on the server. Only matching,
 * finished runs count for leaderboards and VIBE.
 */
export async function submitRun(
  db: Db,
  playerId: number,
  runId: string,
  body: z.infer<typeof submitRunSchema>,
  now = new Date(),
): Promise<SubmitResult> {
  const out = await withTx(db, async (c): Promise<SubmitResult | { rejected: string }> => {
    const found = await c.query("SELECT * FROM runs WHERE id = $1 FOR UPDATE", [runId]);
    const row = found.rows[0];
    if (!row) throw notFound("Run not found");
    if (row.player_id !== playerId) throw forbidden("That run belongs to someone else");
    if (row.status !== "active") throw conflict("already_submitted", "This run was already submitted");
    if (row.rules_version !== RULES_VERSION) throw conflict("rules_changed", "The game rules changed since this run started");
    if (row.mode === "daily") {
      const seed = await c.query("SELECT settled_at FROM daily_seeds WHERE date = $1", [row.daily_date]);
      if (seed.rows[0]?.settled_at) throw conflict("daily_closed", "That day's leaderboard is already closed");
    }

    const replay = replayRun(row.config as RunConfig, body.actions);
    let rejected: string | null = null;
    if (!replay.ok) rejected = `Action ${replay.actionIndex} is illegal: ${replay.error}`;
    else if (replay.summary.status === "in_progress") throw badRequest("run_not_finished", "The run isn't over yet");
    else if (body.checksum && body.checksum !== replay.summary.checksum) rejected = "Client and server results differ";

    if (rejected !== null || !replay.ok) {
      // A rejected run is final: it is stored (for review) and can't be resubmitted.
      await c.query(
        `UPDATE runs SET status = 'rejected', submitted_at = $2, actions = $3, action_count = $4, reject_reason = $5 WHERE id = $1`,
        [runId, now, JSON.stringify(body.actions), body.actions.length, rejected],
      );
      return { rejected: rejected ?? "Replay failed" };
    }

    const summary = replay.summary;
    const upd = await c.query(
      `UPDATE runs SET status = 'verified', submitted_at = $2, actions = $3, action_count = $4, outcome = $5,
         score = $6, floors_cleared = $7, result = $8, checksum = $9
       WHERE id = $1 RETURNING *`,
      [runId, now, JSON.stringify(body.actions), body.actions.length, summary.status, summary.score, summary.floorsCleared, JSON.stringify(summary), summary.checksum],
    );
    const vibeAwarded = await awardRunVibe(c, playerId, runId, summary, now);
    return { run: toRecord(upd.rows[0]), summary, vibeAwarded };
  });
  if ("rejected" in out) throw new HttpError(422, "replay_rejected", out.rejected);
  return out;
}

export async function dailyLeaderboard(db: Queryable, date: string, limit = 100, offset = 0) {
  const r = await db.query(
    `SELECT r.id, p.address, r.score, r.floors_cleared, r.outcome, r.submitted_at,
            row_number() OVER (ORDER BY r.score DESC, r.submitted_at ASC)::int AS rank
     FROM runs r JOIN players p ON p.id = r.player_id
     WHERE r.mode = 'daily' AND r.daily_date = $1 AND r.status = 'verified'
     ORDER BY r.score DESC, r.submitted_at ASC
     LIMIT $2 OFFSET $3`,
    [date, limit, offset],
  );
  const total = await db.query(
    `SELECT count(*)::int AS n FROM runs WHERE mode = 'daily' AND daily_date = $1 AND status = 'verified'`,
    [date],
  );
  return {
    date,
    total: total.rows[0].n as number,
    entries: r.rows.map((x) => ({
      rank: x.rank,
      runId: x.id,
      address: x.address,
      score: x.score,
      floorsCleared: x.floors_cleared,
      outcome: x.outcome,
      submittedAt: x.submitted_at.toISOString(),
    })),
  };
}
