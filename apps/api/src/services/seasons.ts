import {
  eventsForDate,
  getSeason,
  publicEvent,
  runFacts,
  SEASON_END_REWARDS,
  seasonForDate,
  seasonItems,
  seasonPoints,
  seasonSettleable,
  tierForPoints,
  tierRewards,
  type MarketModifiers,
  type PointsLine,
  type RunConfig,
  type RunSummary,
  type Season,
} from "@degen/engine";
import { withTx, type Db, type Queryable } from "../db/pool.js";
import { conflict, notFound } from "../errors.js";
import { utcDate } from "../time.js";
import { RANKED_RUNS_PER_DAY, rankedSlot } from "./slots.js";

/** How many ranked runs a day count toward the season: the same slots as run Degen Points. */
export const SEASON_RUNS_PER_DAY = RANKED_RUNS_PER_DAY;

export interface SeasonAward {
  season: number;
  points: number;
  lines: PointsLine[];
  /** Locker items this run unlocked. */
  items: string[];
  /** Why nothing was awarded, when nothing was. */
  skipped?: "preseason" | "season_closed" | "over_daily_limit";
}

/**
 * Awards hold a shared lock on their season and settlement takes it exclusively, so a run
 * finishing at the very moment its season closes can't slip points (or tier items) in after
 * the standings were frozen.
 */
async function lockSeasonForAward(q: Queryable, season: number): Promise<void> {
  await q.query("SELECT pg_advisory_xact_lock_shared(2, $1::int)", [season]);
}

async function isSettled(q: Queryable, season: number): Promise<boolean> {
  const r = await q.query("SELECT 1 FROM season_settlements WHERE season = $1", [season]);
  return !!r.rowCount;
}

async function modifiersFor(q: Queryable, date: string): Promise<MarketModifiers | null> {
  const r = await q.query("SELECT modifiers FROM daily_seeds WHERE date = $1", [date]);
  return (r.rows[0]?.modifiers as MarketModifiers | undefined) ?? null;
}

export async function seasonTotal(q: Queryable, season: number, playerId: number): Promise<number> {
  const r = await q.query("SELECT COALESCE(SUM(amount), 0)::int AS n FROM season_points WHERE season = $1 AND player_id = $2", [season, playerId]);
  return r.rows[0].n as number;
}

export async function grantItems(q: Queryable, playerId: number, items: string[], source: string, now: Date): Promise<string[]> {
  if (items.length === 0) return [];
  const r = await q.query(
    `INSERT INTO locker_items (player_id, item_id, source, granted_at)
     SELECT $1, x, $3, $4 FROM unnest($2::text[]) AS x
     ON CONFLICT DO NOTHING RETURNING item_id`,
    [playerId, items, source, now],
  );
  return r.rows.map((x) => x.item_id as string);
}

/** Add SP (once per key) and grant any tier rewards the new total reaches. */
async function addPoints(
  q: Queryable,
  season: number,
  playerId: number,
  amount: number,
  reason: string,
  ref: string,
  key: string,
  detail: unknown,
  now: Date,
): Promise<{ added: boolean; items: string[] }> {
  if (amount <= 0) return { added: false, items: [] };
  const ins = await q.query(
    `INSERT INTO season_points (season, player_id, amount, reason, ref, detail, idempotency_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (idempotency_key) DO NOTHING`,
    [season, playerId, amount, reason, ref, JSON.stringify(detail), key, now],
  );
  if (!ins.rowCount) return { added: false, items: [] };
  const total = await seasonTotal(q, season, playerId);
  const items = await grantItems(q, playerId, tierRewards(season, total), `season:${season}:tier`, now);
  return { added: true, items };
}

/**
 * Season Points for a verified ranked run. Runs inside finalize's transaction, after the
 * replay is verified. The run counts in the season (and events) of the day it was STARTED
 * (the Daily date for Daily Runs), so holding a run open can't move it into a better event.
 * Only the player's first few ranked starts that day count, like run Degen Points.
 */
export async function awardRunSeason(q: Queryable, row: Record<string, any>, summary: RunSummary, now: Date): Promise<SeasonAward> {
  const config = row.config as RunConfig;
  const day: string = row.daily_date ?? utcDate(row.created_at as Date);
  const season = seasonForDate(day);
  const none = (skipped: SeasonAward["skipped"]): SeasonAward => ({ season: season.number, points: 0, lines: [], items: [], skipped });
  if (season.number === 0) return none("preseason");
  // Same per-player lock as run Degen Points: parallel submits can't both pass the checks below.
  await q.query("SELECT pg_advisory_xact_lock(1, $1::int)", [row.player_id % 2_147_483_647]);
  await lockSeasonForAward(q, season.number);
  if (await isSettled(q, season.number)) return none("season_closed");
  if ((await rankedSlot(q, row.player_id, row.id)) > SEASON_RUNS_PER_DAY) return none("over_daily_limit");

  const facts = runFacts(summary, row.mode, config.ascension);
  const events = eventsForDate(day, row.mode === "daily" ? await modifiersFor(q, day) : null);
  const { total, lines } = seasonPoints(facts, events);
  const pts = await addPoints(q, season.number, row.player_id, total, "run", row.id, `run:${row.id}`, { lines, day }, now);
  const goals = events.filter((e) => e.goal?.met(facts)).map((e) => e.goal!.item);
  const goalItems = await grantItems(q, row.player_id, goals, `season:${season.number}:event`, now);
  const items = [...pts.items, ...goalItems];
  if (pts.added && items.length) {
    // Kept with the points so a re-sent submit can show the same result.
    await q.query("UPDATE season_points SET detail = detail || $2::jsonb WHERE idempotency_key = $1", [`run:${row.id}`, JSON.stringify({ items })]);
  }
  return { season: season.number, points: pts.added ? total : 0, lines: pts.added ? lines : [], items };
}

/** SP for a settled day's Daily leaderboard placement. Called from settleDaily's transaction. */
export async function awardDailyPlacement(q: Queryable, date: string, playerId: number, amount: number, rank: number, now: Date): Promise<boolean> {
  const season = seasonForDate(date);
  if (season.number === 0) return false;
  await lockSeasonForAward(q, season.number);
  if (await isSettled(q, season.number)) return false;
  const r = await addPoints(q, season.number, playerId, amount, "daily_rank", `${date}#${rank}`, `daily_rank:${date}:${playerId}`, { rank }, now);
  return r.added;
}

export interface StandingEntry {
  rank: number;
  address: string;
  points: number;
  tier: string;
}

/** Live standings while a season runs; frozen results once it is settled. */
export async function seasonStandings(db: Queryable, season: number, limit = 100, offset = 0) {
  const settled = await isSettled(db, season);
  if (settled) {
    const r = await db.query(
      `SELECT sr.rank, p.address, sr.points, sr.tier FROM season_results sr JOIN players p ON p.id = sr.player_id
       WHERE sr.season = $1 ORDER BY sr.rank LIMIT $2 OFFSET $3`,
      [season, limit, offset],
    );
    const total = await db.query("SELECT players FROM season_settlements WHERE season = $1", [season]);
    return { season, final: true, total: total.rows[0].players as number, entries: r.rows as StandingEntry[] };
  }
  const r = await db.query(
    `WITH t AS (
       SELECT player_id, SUM(amount)::int AS points, MAX(id) AS last FROM season_points WHERE season = $1 GROUP BY player_id
     )
     SELECT row_number() OVER (ORDER BY t.points DESC, t.last ASC)::int AS rank, p.address, t.points
     FROM t JOIN players p ON p.id = t.player_id
     ORDER BY t.points DESC, t.last ASC LIMIT $2 OFFSET $3`,
    [season, limit, offset],
  );
  const total = await db.query("SELECT count(DISTINCT player_id)::int AS n FROM season_points WHERE season = $1", [season]);
  return {
    season,
    final: false,
    total: total.rows[0].n as number,
    entries: r.rows.map((x) => ({ rank: x.rank, address: x.address, points: x.points, tier: tierForPoints(x.points).tier.id })) as StandingEntry[],
  };
}

/** A player's place in a season. Ties go to whoever reached the total first. */
export async function playerStanding(db: Queryable, season: number, playerId: number): Promise<{ points: number; rank: number | null }> {
  const fin = await db.query("SELECT rank, points FROM season_results WHERE season = $1 AND player_id = $2", [season, playerId]);
  if (fin.rows[0]) return { points: fin.rows[0].points, rank: fin.rows[0].rank };
  if (await isSettled(db, season)) return { points: 0, rank: null };
  const r = await db.query(
    `WITH t AS (
       SELECT player_id, SUM(amount)::int AS points, MAX(id) AS last FROM season_points WHERE season = $1 GROUP BY player_id
     ), me AS (SELECT * FROM t WHERE player_id = $2)
     SELECT me.points, (SELECT count(*)::int FROM t WHERE t.points > me.points OR (t.points = me.points AND t.last < me.last)) + 1 AS rank FROM me`,
    [season, playerId],
  );
  return r.rows[0] ? { points: r.rows[0].points, rank: r.rows[0].rank } : { points: 0, rank: null };
}

export interface SeasonSettlement {
  season: number;
  players: number;
  alreadySettled: boolean;
  rewards: { playerId: number; rank: number; items: string[] }[];
}

/**
 * Freeze a finished season's standings and hand out its finish rewards. Safe to call twice.
 * After this, the season takes no more points: late runs from its last days get nothing.
 */
export async function settleSeason(db: Db, season: number, now = new Date()): Promise<SeasonSettlement> {
  if (season <= 0) throw notFound("No such season");
  if (!seasonSettleable(season, utcDate(now))) throw conflict("season_not_over", `Season ${season} isn't over yet`);
  return withTx(db, async (c) => {
    // Serialize settlements of the same season, and wait out any award in flight.
    await c.query("SELECT pg_advisory_xact_lock(2, $1::int)", [season]);
    if (await isSettled(c, season)) {
      const n = await c.query("SELECT players FROM season_settlements WHERE season = $1", [season]);
      return { season, players: n.rows[0].players, alreadySettled: true, rewards: [] };
    }
    const board = await c.query(
      `SELECT player_id, SUM(amount)::int AS points, MAX(id) AS last FROM season_points WHERE season = $1
       GROUP BY player_id ORDER BY points DESC, last ASC`,
      [season],
    );
    const rows = board.rows as { player_id: number; points: number }[];
    await c.query("INSERT INTO season_settlements (season, players, settled_at) VALUES ($1, $2, $3)", [season, rows.length, now]);
    const rewards: SeasonSettlement["rewards"] = [];
    const rules = SEASON_END_REWARDS;
    // The crown needs a real field: count only players who reached a tier, so a handful of
    // throwaway wallets with one short run each can't make up the numbers.
    const field = rows.filter((r) => r.points >= rules.fieldMinPoints).length;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const rank = i + 1;
      await c.query("INSERT INTO season_results (season, player_id, rank, points, tier) VALUES ($1, $2, $3, $4, $5)", [
        season, row.player_id, rank, row.points, tierForPoints(row.points).tier.id,
      ]);
      const items: string[] = [];
      if (rank <= rules.topN && row.points >= rules.topMinPoints) items.push(`s${season}_top10`);
      if (rank === 1 && field >= rules.championMinPlayers && row.points >= rules.topMinPoints) items.push(`s${season}_champion`);
      const got = await grantItems(c, row.player_id, items, `season:${season}:finish`, now);
      if (got.length) rewards.push({ playerId: row.player_id, rank, items: got });
    }
    return { season, players: rows.length, alreadySettled: false, rewards };
  });
}

/** Seasons that have ended (plus grace) but aren't settled yet, oldest first. */
export async function dueSeasons(db: Queryable, today: string): Promise<number[]> {
  const current = seasonForDate(today).number;
  const out: number[] = [];
  for (let n = Math.max(1, current - 3); n < current; n++) {
    if (seasonSettleable(n, today) && !(await isSettled(db, n))) out.push(n);
  }
  return out;
}

/** Public description of a season, its events on `day`, and its rewards. */
export async function seasonInfo(db: Queryable, season: Season, today: string) {
  const live = today >= season.startsOn && today <= season.endsOn;
  const events = live ? eventsForDate(today, await modifiersFor(db, today)).map(publicEvent) : [];
  return {
    ...season,
    live,
    settled: await isSettled(db, season.number),
    today,
    events,
    rewards: seasonItems(season.number),
    runsPerDay: SEASON_RUNS_PER_DAY,
  };
}

export async function lockerItems(db: Queryable, playerId: number) {
  const r = await db.query("SELECT item_id, source, granted_at FROM locker_items WHERE player_id = $1 ORDER BY granted_at, item_id", [playerId]);
  return r.rows.map((x) => ({ id: x.item_id as string, source: x.source as string, grantedAt: (x.granted_at as Date).toISOString() }));
}

export { getSeason, seasonForDate };
