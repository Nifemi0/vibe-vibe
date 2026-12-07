import type { Queryable } from "../db/pool.js";

/** Ranked runs a player can earn from per UTC day (run Degen Points and Season Points). Nifemi approved 5. */
export const RANKED_RUNS_PER_DAY = 5;

/**
 * Which of the day's ranked runs this was (1 = the player's first ranked start that UTC day).
 * Restarting is not free: every ranked run started that day takes one of the day's slots,
 * finished or not, so re-rolling Free Runs until a lucky start can't farm rewards. Runs set
 * aside by a game update don't count.
 */
export async function rankedSlot(q: Queryable, playerId: number, runId: string): Promise<number> {
  const slot = await q.query(
    `SELECT count(*)::int AS n FROM runs r, runs me
     WHERE me.id = $2 AND r.player_id = $1 AND r.secret IS NOT NULL
       AND r.reject_reason IS DISTINCT FROM 'rules_changed'
       AND r.created_at >= date_trunc('day', me.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       AND (r.created_at < me.created_at OR (r.created_at = me.created_at AND r.id <= me.id))`,
    [playerId, runId],
  );
  return (slot.rows[0]?.n as number | undefined) ?? 0;
}
