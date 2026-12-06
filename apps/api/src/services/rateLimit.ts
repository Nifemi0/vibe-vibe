import type { Queryable } from "../db/pool.js";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  /** Seconds until the current one-minute window ends. */
  resetIn: number;
}

/**
 * Fixed one-minute window counter in Postgres, shared by every server instance.
 * One round trip per request; old windows are swept now and then.
 */
export async function hitRateLimit(db: Queryable, key: string, limit: number, now = new Date()): Promise<RateLimitResult> {
  const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const r = await db.query(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [key, windowStart],
  );
  if (Math.random() < 0.01) {
    await db.query("DELETE FROM rate_limits WHERE window_start < $1", [new Date(windowStart.getTime() - 5 * 60_000)]);
  }
  const count = r.rows[0].count as number;
  return { allowed: count <= limit, count, limit, resetIn: Math.ceil((windowStart.getTime() + 60_000 - now.getTime()) / 1000) };
}
