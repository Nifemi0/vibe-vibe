import { createHmac, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  applyAction,
  createRun,
  EngineError,
  MAX_ACTIONS,
  MAX_ASCENSION,
  TRADER_IDS,
  needsEntropy,
  NEUTRAL_MODIFIERS,
  RULES_VERSION,
  replayRun,
  type Action,
  type RunConfig,
  type RunState,
  type RunSummary,
} from "@degen/engine";
import { withTx, type Db, type Queryable } from "../db/pool.js";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../errors.js";
import type { PriceSource } from "../market/priceSource.js";
import { utcDate } from "../time.js";
import { ensureDailySeed, getDailySeed } from "./seeds.js";
import { awardRunSeason, type SeasonAward } from "./seasons.js";
import { awardRunVibe } from "./vibe.js";

/** Acts in a run (The Trading Floor, The Dark Pool, The Liquidation Core). */
export const ACTS_AVAILABLE = 3;
export { MAX_ASCENSION };

const int = z.number().int().min(-1).max(1_000_000);
const entropy = z.string().regex(/^[0-9a-f]{32}$/).optional();
export const actionSchema: z.ZodType<Action> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pick_bonus"), index: int }),
  z.object({ type: z.literal("choose_node"), nodeId: z.string().max(32), entropy }),
  z.object({ type: z.literal("play_card"), uid: int, target: int.optional(), positionId: int.optional(), entropy }),
  z.object({ type: z.literal("shift_leverage"), dir: z.enum(["up", "down"]) }),
  z.object({ type: z.literal("reroll_intent"), target: int, entropy }),
  z.object({ type: z.literal("end_turn"), entropy }),
  z.object({ type: z.literal("pick_card_reward"), index: int.nullable() }),
  z.object({ type: z.literal("rest_heal") }),
  z.object({ type: z.literal("rest_upgrade"), uid: int }),
  z.object({ type: z.literal("shop_buy_card"), slot: int }),
  z.object({ type: z.literal("shop_buy_relic") }),
  z.object({ type: z.literal("shop_remove_card"), uid: int }),
  z.object({ type: z.literal("event_choice"), index: int, entropy }),
  z.object({ type: z.literal("leave") }),
]) as z.ZodType<Action>;

export const startRunSchema = z.object({
  mode: z.enum(["daily", "free"]),
  /** Free Run only: a custom seed. */
  seed: z.string().min(1).max(64).optional(),
  /** Free Run only: replay a past day's Market Seed (unranked). */
  date: z.string().optional(),
  ascension: z.number().int().min(0).max(MAX_ASCENSION).optional(),
  /** Free Run only: who to play as. Daily Runs are always The Bull, so the board is fair. */
  trader: z.enum(TRADER_IDS as [string, ...string[]]).optional(),
});
export type StartRunInput = z.infer<typeof startRunSchema>;

export const submitRunSchema = z.object({
  actions: z.array(actionSchema).max(MAX_ACTIONS),
  /** The client's final-state checksum. If given, it must match the server's replay. */
  checksum: z.string().max(64).optional(),
});

export const commitSchema = z.object({
  /** How many actions the client believes are already committed (must match the server). */
  from: z.number().int().min(0),
  /** New actions. Only the last may need entropy, and it is sent without it. */
  actions: z.array(actionSchema).min(1).max(1000),
});

export interface RunRecord {
  id: string;
  mode: "free" | "daily";
  dailyDate: string | null;
  config: RunConfig;
  rulesVersion: string;
  status: "active" | "verified" | "rejected" | "abandoned";
  /** Ranked runs use sealed server entropy and can earn Degen Points; others are practice. */
  ranked: boolean;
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
    ranked: (r.config as RunConfig).entropy === "server",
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

/**
 * The entropy for action `index` of a ranked run. Only the server knows `secret`, and
 * it hands out a value only once the action it belongs to is committed.
 */
export function entropyFor(secret: string, runId: string, index: number): string {
  return createHmac("sha256", Buffer.from(secret, "hex")).update(`${runId}:${index}`).digest("hex").slice(0, 32);
}

/**
 * The highest Ascension a player may pick for a ranked run: one above their best verified
 * ranked win (A0 until they win one). Practice runs can use any level, since they earn nothing.
 */
export async function ascensionUnlocked(db: Queryable, playerId: number): Promise<number> {
  const r = await db.query(
    `SELECT MAX((config->>'ascension')::int) AS best FROM runs
     WHERE player_id = $1 AND status = 'verified' AND outcome = 'victory' AND config->>'entropy' = 'server'`,
    [playerId],
  );
  const best = r.rows[0]?.best as number | null;
  return best === null || best === undefined ? 0 : Math.min(MAX_ASCENSION, best + 1);
}

/** Why a run was set aside by a game update (it doesn't use up a earning slot). */
export const RULES_CHANGED = "rules_changed";

/**
 * A game update landed while this run was in progress. Re-play its committed moves under
 * the new rules: if they are all still legal (and every move that now needs server entropy
 * has it), the run carries on from there under the new rules. Otherwise it is set aside
 * without costing the player anything. Runs in its own transaction.
 */
export async function upgradeRun(db: Db, runId: string): Promise<{ resumable: boolean; actions: Action[] }> {
  return withTx(db, async (c) => {
    const found = await c.query("SELECT * FROM runs WHERE id = $1 FOR UPDATE", [runId]);
    const row = found.rows[0];
    if (!row || row.status !== "active") return { resumable: false, actions: [] };
    const actions: Action[] = row.actions ?? [];
    if (row.rules_version === RULES_VERSION) return { resumable: true, actions };
    const config = row.config as RunConfig;
    const state = createRun(config);
    let ok = true;
    for (let i = 0; i < actions.length && ok; i++) {
      const a = actions[i]!;
      const sealedOk = !needsEntropy(state, a) || (a as { entropy?: string }).entropy === entropyFor(row.secret, row.id, i);
      if (!sealedOk) ok = false;
      else {
        try {
          applyAction(state, a);
        } catch {
          ok = false;
        }
      }
    }
    if (ok && state.phase !== "gameover" && state.phase !== "victory") {
      await c.query("UPDATE runs SET rules_version = $2, state = $3 WHERE id = $1", [runId, RULES_VERSION, JSON.stringify(state)]);
      return { resumable: true, actions };
    }
    await c.query("UPDATE runs SET status = 'abandoned', reject_reason = $2 WHERE id = $1", [runId, RULES_CHANGED]);
    return { resumable: false, actions: [] };
  });
}

/** The 409 a client gets when an update interrupted its run, with what it needs to carry on. */
async function staleRunError(db: Db, runId: string): Promise<HttpError> {
  const up = await upgradeRun(db, runId);
  return up.resumable
    ? conflict(RULES_CHANGED, "The game was updated. Your run continues from your last saved move.", { resumable: true, actions: up.actions })
    : conflict(RULES_CHANGED, "The game was updated and this run can't continue under the new rules. It won't count against your Degen Points runs for today.", { resumable: false });
}

/** Upgrade the run first if an update landed mid-run (outside the caller's transaction). */
async function refuseIfStale(db: Db, playerId: number, runId: string): Promise<void> {
  const r = await db.query("SELECT rules_version, status, player_id FROM runs WHERE id = $1", [runId]);
  const row = r.rows[0];
  // Only the owner's own calls touch it; anyone else gets the usual 403 further on.
  if (row && row.player_id === playerId && row.status === "active" && row.rules_version !== RULES_VERSION) {
    throw await staleRunError(db, runId);
  }
}

export interface StartedRun {
  run: RunRecord;
  resumed: boolean;
  /** Actions already committed (a resumed ranked run). The client replays them to catch up. */
  actions: Action[];
}

/**
 * Start a run. Daily runs: one ranked attempt per player per day; a reload resumes it
 * from the last committed turn (it does not start over).
 * Free Runs on a server-picked seed are ranked; a custom seed or a past day's seed is practice.
 */
export async function startRun(
  db: Db,
  playerId: number,
  input: StartRunInput,
  prices: PriceSource,
  now = new Date(),
): Promise<StartedRun> {
  const secret = randomBytes(32).toString("hex");
  if (input.mode === "daily") {
    if (input.seed || input.date || input.ascension || (input.trader && input.trader !== "bull")) {
      throw badRequest("bad_daily", "Daily runs use today's seed, The Bull and Ascension 0");
    }
    const date = utcDate(now);
    const daily = await ensureDailySeed(db, date, prices, now);
    const config: RunConfig = {
      seed: daily.seed, mode: "daily", trader: "bull", ascension: 0, modifiers: daily.modifiers, acts: ACTS_AVAILABLE, entropy: "server",
    };
    const ins = await db.query(
      `INSERT INTO runs (player_id, mode, daily_date, config, rules_version, secret, created_at) VALUES ($1, 'daily', $2, $3, $4, $5, $6)
       ON CONFLICT (player_id, daily_date) WHERE mode = 'daily' DO NOTHING RETURNING *`,
      [playerId, date, JSON.stringify(config), RULES_VERSION, secret, now],
    );
    if (ins.rows[0]) return { run: toRecord(ins.rows[0]), resumed: false, actions: [] };
    const existing = await db.query("SELECT * FROM runs WHERE player_id = $1 AND mode = 'daily' AND daily_date = $2", [playerId, date]);
    const row = existing.rows[0];
    const rec = toRecord(row);
    if (rec.status !== "active") throw conflict("daily_done", "You've already played today's Daily Run");
    if (rec.rulesVersion !== RULES_VERSION) {
      // An update landed mid-run: carry on under the new rules if the moves still replay,
      // otherwise the player gets a fresh start on today's dungeon (it was our update, not them).
      const up = await upgradeRun(db, rec.id);
      if (!up.resumable) {
        const fresh = await db.query(
          `UPDATE runs SET status = 'active', reject_reason = NULL, rules_version = $2, secret = $3, actions = NULL, action_count = NULL,
             state = NULL, config = $4, created_at = $5, last_action_at = NULL
           WHERE id = $1 RETURNING *`,
          [rec.id, RULES_VERSION, secret, JSON.stringify(config), now],
        );
        return { run: toRecord(fresh.rows[0]), resumed: false, actions: [] };
      }
      const again = await db.query("SELECT * FROM runs WHERE id = $1", [rec.id]);
      return { run: toRecord(again.rows[0]), resumed: true, actions: up.actions };
    }
    return { run: rec, resumed: true, actions: (row.actions as Action[] | null) ?? [] };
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
  // A seed the player chose (or an old daily) can be solved offline, so it is practice only.
  const ranked = !input.seed && !input.date;
  if (ranked && (input.ascension ?? 0) > 0) {
    const unlocked = await ascensionUnlocked(db, playerId);
    if ((input.ascension ?? 0) > unlocked) {
      throw new HttpError(403, "ascension_locked", `Ascension ${input.ascension} is locked: win a ranked run at Ascension ${unlocked} first`);
    }
  }
  const config: RunConfig = {
    seed, mode: "free", trader: (input.trader ?? "bull") as RunConfig["trader"], ascension: input.ascension ?? 0, modifiers, acts: ACTS_AVAILABLE, entropy: ranked ? "server" : "seed",
  };
  return withTx(db, async (c) => {
    // One active Free Run at a time: starting another abandons the last.
    // A run an update already made stale is set aside for free (it doesn't use up a earning slot).
    await c.query(
      `UPDATE runs SET status = 'abandoned', reject_reason = CASE WHEN rules_version <> $2 THEN $3 ELSE reject_reason END
       WHERE player_id = $1 AND mode = 'free' AND status = 'active'`,
      [playerId, RULES_VERSION, RULES_CHANGED],
    );
    const ins = await c.query(
      `INSERT INTO runs (player_id, mode, config, rules_version, secret, created_at) VALUES ($1, 'free', $2, $3, $4, $5) RETURNING *`,
      [playerId, JSON.stringify(config), RULES_VERSION, ranked ? secret : null, now],
    );
    return { run: toRecord(ins.rows[0]), resumed: false, actions: [] };
  });
}

export interface SubmitResult {
  run: RunRecord;
  summary: RunSummary;
  vibeAwarded: number;
  /** Season Points and locker items this run earned (ranked runs only). */
  season?: SeasonAward;
}

type RunRow = Record<string, any>;

/** Compare action logs as JSON (drops undefined fields, ignores key order). */
function sameLog(a: unknown, b: unknown): boolean {
  return isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));
}

async function lockActiveRun(c: Queryable, playerId: number, runId: string): Promise<RunRow> {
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
  return row;
}

const illegal = (index: number, msg: string) => new HttpError(422, "illegal_action", `Action ${index} is illegal: ${msg}`);

/** Apply actions to `state` in place, starting at log position `from`. Engine errors become 422s. */
function applyAll(state: RunState, actions: readonly Action[], from: number): void {
  actions.forEach((a, i) => {
    try {
      applyAction(state, a);
    } catch (err) {
      if (err instanceof EngineError) throw illegal(from + i, err.message);
      throw illegal(from + i, (err as Error).message);
    }
  });
}

function storedState(row: RunRow): RunState {
  return (row.state as RunState | null) ?? createRun(row.config as RunConfig);
}

export interface CommitResult {
  /** Actions now committed. */
  committed: number;
  /** Entropy for the last action, if it needed some. The client applies the action with it. */
  entropy?: string;
  /** Set when this commit ended the run: it is already verified. */
  result?: SubmitResult;
}

/**
 * Commit the next actions of a ranked run. When the last one needs entropy (a move to a
 * new room, ending a turn, an event choice) the server binds it to the action and reveals
 * it only now, so the client can't look ahead and take a move back.
 * Illegal batches are refused without burning the run.
 */
export async function commitActions(
  db: Db,
  playerId: number,
  runId: string,
  body: z.infer<typeof commitSchema>,
  now = new Date(),
): Promise<CommitResult> {
  await refuseIfStale(db, playerId, runId);
  return withTx(db, async (c) => {
    const row = await lockActiveRun(c, playerId, runId);
    const config = row.config as RunConfig;
    if (config.entropy !== "server") throw badRequest("not_ranked", "Practice runs are submitted once, at the end");
    const committed: Action[] = row.actions ?? [];
    if (body.from !== committed.length) {
      throw conflict("out_of_sync", `The server has ${committed.length} actions for this run`, { committed: committed.length });
    }
    if (committed.length + body.actions.length > MAX_ACTIONS) throw badRequest("too_many_actions", "This run is too long");

    const fresh = body.actions.map((a) => ({ ...a }));
    let entropy: string | undefined;
    // Whether a move needs entropy can depend on the state (a gamble card), so check as we go.
    const state = storedState(row);
    fresh.forEach((a, i) => {
      if ("entropy" in a && a.entropy !== undefined) throw illegal(body.from + i, "entropy comes from the server");
      if (needsEntropy(state, a)) {
        if (i !== fresh.length - 1) throw illegal(body.from + i, "commit before each move that needs entropy");
        entropy = entropyFor(row.secret, row.id, body.from + i);
        (a as { entropy?: string }).entropy = entropy;
      }
      applyAll(state, [a], body.from + i);
    });
    const all = [...committed, ...fresh];
    await c.query("UPDATE runs SET actions = $2, action_count = $3, state = $4, last_action_at = $5 WHERE id = $1", [
      runId, JSON.stringify(all), all.length, JSON.stringify(state), now,
    ]);
    const out: CommitResult = { committed: all.length, ...(entropy ? { entropy } : {}) };
    if (state.phase === "gameover" || state.phase === "victory") {
      const fin = await finalize(c, row, all, undefined, now);
      if ("rejected" in fin) {
        // Only possible if stored data was tampered with. Roll the commit back.
        throw new HttpError(422, "replay_rejected", fin.rejected);
      }
      out.result = fin;
    }
    return out;
  });
}

/**
 * Finish a run. The client sends its whole log. For ranked runs the committed part must
 * match what the server stored, and the rest can't contain moves that need entropy.
 * Practice runs have nothing committed and are simply replayed.
 * Only matching, finished runs count for leaderboards and Degen Points.
 */
export async function submitRun(
  db: Db,
  playerId: number,
  runId: string,
  body: z.infer<typeof submitRunSchema>,
  now = new Date(),
): Promise<SubmitResult> {
  // Re-sending a log the server already finished (e.g. the run ended inside a commit) is fine.
  const done = await db.query("SELECT * FROM runs WHERE id = $1", [runId]);
  const prev = done.rows[0];
  if (prev && prev.player_id === playerId && prev.status === "verified" && sameLog(prev.actions, body.actions)) {
    const v = await db.query("SELECT COALESCE(SUM(amount), 0)::int AS n FROM vibe_ledger WHERE player_id = $1 AND ref = $2 AND reason = 'run'", [playerId, runId]);
    const sp = await db.query("SELECT season, amount, detail FROM season_points WHERE idempotency_key = $1", [`run:${runId}`]);
    const season: SeasonAward | undefined = sp.rows[0]
      ? { season: sp.rows[0].season, points: sp.rows[0].amount, lines: sp.rows[0].detail?.lines ?? [], items: sp.rows[0].detail?.items ?? [] }
      : undefined;
    return { run: toRecord(prev), summary: prev.result as RunSummary, vibeAwarded: v.rows[0].n as number, ...(season ? { season } : {}) };
  }

  await refuseIfStale(db, playerId, runId);
  const out = await withTx(db, async (c): Promise<SubmitResult | { rejected: string }> => {
    const row = await lockActiveRun(c, playerId, runId);
    const committed: Action[] = row.actions ?? [];
    const reject = async (reason: string) => {
      // A rejected run is final: it is stored (for review) and can't be resubmitted.
      await c.query(
        `UPDATE runs SET status = 'rejected', submitted_at = $2, actions = $3, action_count = $4, reject_reason = $5 WHERE id = $1`,
        [runId, now, JSON.stringify(body.actions), body.actions.length, reason],
      );
      return { rejected: reason };
    };

    if (!sameLog(body.actions.slice(0, committed.length), committed)) return reject("The log doesn't match the committed turns");
    const rest = body.actions.slice(committed.length);
    const state = storedState(row);
    for (let i = 0; i < rest.length; i++) {
      if (needsEntropy(state, rest[i]!)) return reject(`Action ${committed.length + i} was never committed to the server`);
      try {
        applyAll(state, [rest[i]!], committed.length + i);
      } catch (err) {
        if (err instanceof HttpError) return reject(err.message);
        throw err;
      }
    }
    if (state.phase !== "gameover" && state.phase !== "victory") throw badRequest("run_not_finished", "The run isn't over yet");
    const result = await finalize(c, row, body.actions, body.checksum, now);
    return "rejected" in result ? reject(result.rejected) : result;
  });
  if ("rejected" in out) throw new HttpError(422, "replay_rejected", out.rejected);
  return out;
}

/**
 * Replay the whole log from scratch (checking every entropy value), store the verified
 * result and award Degen Points.
 */
async function finalize(
  c: Queryable,
  row: RunRow,
  actions: Action[],
  checksum: string | undefined,
  now: Date,
): Promise<SubmitResult | { rejected: string }> {
  const config = row.config as RunConfig;
  if (config.entropy === "server") {
    // Walk the log so state-dependent moves (gamble cards) are checked too.
    const walk = createRun(config);
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i]!;
      if (needsEntropy(walk, a) && (a as { entropy?: string }).entropy !== entropyFor(row.secret, row.id, i)) {
        return { rejected: `Action ${i} has entropy the server didn't issue` };
      }
      try {
        applyAction(walk, a);
      } catch {
        break; // the replay below reports it
      }
    }
  }
  const replay = replayRun(config, actions);
  if (!replay.ok) return { rejected: `Action ${replay.actionIndex} is illegal: ${replay.error}` };
  if (replay.summary.status === "in_progress") return { rejected: "Replay didn't finish the run" };
  const summary = replay.summary;
  if (checksum && checksum !== summary.checksum) return { rejected: "Client and server results differ" };
  const upd = await c.query(
    `UPDATE runs SET status = 'verified', submitted_at = $2, actions = $3, action_count = $4, outcome = $5,
       score = $6, floors_cleared = $7, result = $8, checksum = $9, state = NULL
     WHERE id = $1 RETURNING *`,
    [row.id, now, JSON.stringify(actions), actions.length, summary.status, summary.score, summary.floorsCleared, JSON.stringify(summary), summary.checksum],
  );
  // Practice runs (custom or past seeds) never earn Degen Points.
  if (config.entropy !== "server") return { run: toRecord(upd.rows[0]), summary, vibeAwarded: 0 };
  const vibeAwarded = await awardRunVibe(c, row.player_id, row.id, summary, now, config.ascension);
  const season = await awardRunSeason(c, row, summary, now);
  return { run: toRecord(upd.rows[0]), summary, vibeAwarded, season };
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
