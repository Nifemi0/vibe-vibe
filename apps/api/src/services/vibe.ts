import type { RunSummary } from "@degen/engine";
import { withTx, type Db, type Queryable } from "../db/pool.js";
import { conflict, notFound } from "../errors.js";

/** Earning rules from the design doc (first-pass numbers, to be tuned). */
export const VIBE_RULES = {
  /** A run must clear this many floors to earn anything (dying on floor 1 used to pay). */
  minFloors: 5,
  base: 5,
  /** Per act boss beaten (was "per act reached", which paid every run at least 5). */
  perActCleared: 5,
  winBonus: 20,
  /** Extra per Ascension level on a win (design: +10 per level). */
  perAscensionWin: 10,
  /** Only the first N ranked runs a player starts each UTC day (finished or abandoned) can earn run VIBE. */
  runsPerDay: 5,
  daily: {
    first: 1000,
    top1pct: 200,
    top10pct: 50,
    /** Daily payouts need a real run: at least this many floors cleared. */
    minFloors: 5,
    /** The 1,000 VIBE first prize needs a real field; with fewer players #1 gets the top 1% prize. */
    minPlayersForFirst: 10,
  },
} as const;

export async function award(
  q: Queryable,
  playerId: number,
  amount: number,
  reason: string,
  ref: string | null,
  idempotencyKey: string,
  /** Stamp the entry with the app clock, so per-day caps count by the same clock that checks them. */
  at?: Date,
): Promise<boolean> {
  if (amount === 0) return false;
  const r = await q.query(
    `INSERT INTO vibe_ledger (player_id, amount, reason, ref, idempotency_key, created_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now())) ON CONFLICT (idempotency_key) DO NOTHING`,
    [playerId, amount, reason, ref, idempotencyKey, at ?? null],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function balance(q: Queryable, playerId: number): Promise<number> {
  const r = await q.query("SELECT COALESCE(SUM(amount), 0)::int AS b FROM vibe_ledger WHERE player_id = $1", [playerId]);
  return r.rows[0].b as number;
}

export async function history(q: Queryable, playerId: number, limit = 50) {
  const r = await q.query(
    `SELECT amount, reason, ref, created_at FROM vibe_ledger WHERE player_id = $1 ORDER BY id DESC LIMIT $2`,
    [playerId, limit],
  );
  return r.rows.map((x) => ({ amount: x.amount, reason: x.reason, ref: x.ref, createdAt: (x.created_at as Date).toISOString() }));
}

/** VIBE for finishing a run, before the daily cap. Prices never affect this. */
export function runVibe(summary: RunSummary, ascension = 0): number {
  if (summary.floorsCleared < VIBE_RULES.minFloors) return 0;
  const win = summary.status === "victory" ? VIBE_RULES.winBonus + ascension * VIBE_RULES.perAscensionWin : 0;
  return VIBE_RULES.base + summary.stats.bossesKilled * VIBE_RULES.perActCleared + win;
}

/**
 * Award run VIBE if the player is still under today's cap. Must run inside a
 * transaction; takes a per-player lock so parallel submissions can't beat the cap.
 */
export async function awardRunVibe(q: Queryable, playerId: number, runId: string, summary: RunSummary, now: Date, ascension = 0): Promise<number> {
  const amount = runVibe(summary, ascension);
  if (amount === 0) return 0;
  await q.query("SELECT pg_advisory_xact_lock(1, $1::int)", [playerId % 2_147_483_647]);
  const day = now.toISOString().slice(0, 10);
  const counted = await q.query(
    `SELECT count(*)::int AS n FROM vibe_ledger
     WHERE player_id = $1 AND reason = 'run' AND created_at >= $2::date AND created_at < $2::date + 1`,
    [playerId, day],
  );
  if ((counted.rows[0].n as number) >= VIBE_RULES.runsPerDay) return 0;
  // Restarting is not free: every ranked run started that day takes one of the day's slots,
  // finished or not, so re-rolling Free Runs until a lucky start can't farm VIBE.
  const slot = await q.query(
    `SELECT count(*)::int AS n FROM runs r, runs me
     WHERE me.id = $2 AND r.player_id = $1 AND r.secret IS NOT NULL
       AND r.reject_reason IS DISTINCT FROM 'rules_changed'
       AND r.created_at >= date_trunc('day', me.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       AND r.created_at <= me.created_at`,
    [playerId, runId],
  );
  if ((slot.rows[0]?.n as number | undefined ?? 0) > VIBE_RULES.runsPerDay) return 0;
  const ok = await award(q, playerId, amount, "run", runId, `run:${runId}`, now);
  return ok ? amount : 0;
}

export interface Settlement {
  date: string;
  players: number;
  awards: { playerId: number; rank: number; amount: number }[];
  alreadySettled: boolean;
}

/** Pay out the Daily Run leaderboard for a finished day. Safe to call twice. */
export async function settleDaily(db: Db, date: string, now = new Date()): Promise<Settlement> {
  return withTx(db, async (c) => {
    const seed = await c.query("SELECT settled_at FROM daily_seeds WHERE date = $1 FOR UPDATE", [date]);
    if (!seed.rowCount) throw notFound(`No daily seed for ${date}`);
    if (date >= now.toISOString().slice(0, 10)) throw conflict("day_not_over", "That day isn't over yet");
    const alreadySettled = !!seed.rows[0].settled_at;

    const ranked = await c.query(
      `SELECT player_id, floors_cleared, row_number() OVER (ORDER BY score DESC, submitted_at ASC)::int AS rank
       FROM runs WHERE mode = 'daily' AND daily_date = $1 AND status = 'verified'`,
      [date],
    );
    const n = ranked.rowCount ?? 0;
    const top1 = Math.ceil(n * 0.01);
    const top10 = Math.ceil(n * 0.1);
    const rules = VIBE_RULES.daily;
    const awards: Settlement["awards"] = [];
    for (const row of ranked.rows as { player_id: number; rank: number; floors_cleared: number }[]) {
      if (row.floors_cleared < rules.minFloors) continue;
      const amount =
        row.rank === 1 ? (n >= rules.minPlayersForFirst ? rules.first : rules.top1pct)
        : row.rank <= top1 ? rules.top1pct
        : row.rank <= top10 ? rules.top10pct
        : 0;
      if (!amount) continue;
      await award(c, row.player_id, amount, "daily_rank", `${date}#${row.rank}`, `daily:${date}:${row.player_id}`);
      awards.push({ playerId: row.player_id, rank: row.rank, amount });
    }
    if (!alreadySettled) await c.query("UPDATE daily_seeds SET settled_at = $2 WHERE date = $1", [date, now]);
    return { date, players: n, awards, alreadySettled };
  });
}

