import { randomBytes } from "node:crypto";
import { deriveDailySeed, deriveModifiers, type MarketModifiers, type MarketSnapshot } from "@degen/engine";
import type { Queryable } from "../db/pool.js";
import { badRequest } from "../errors.js";
import type { PriceSource } from "../market/priceSource.js";
import { utcDate } from "../time.js";

export interface DailySeed {
  date: string;
  seed: string;
  nonce: string;
  snapshot: MarketSnapshot;
  modifiers: MarketModifiers;
  source: string;
  createdAt: string;
  settledAt: string | null;
}

function toSeed(row: Record<string, unknown>): DailySeed {
  return {
    date: row.date as string,
    seed: row.seed as string,
    nonce: row.nonce as string,
    snapshot: row.snapshot as MarketSnapshot,
    modifiers: row.modifiers as MarketModifiers,
    source: row.source as string,
    createdAt: (row.created_at as Date).toISOString(),
    settledAt: row.settled_at ? (row.settled_at as Date).toISOString() : null,
  };
}

export async function getDailySeed(db: Queryable, date: string): Promise<DailySeed | null> {
  const r = await db.query("SELECT * FROM daily_seeds WHERE date = $1", [date]);
  return r.rows[0] ? toSeed(r.rows[0]) : null;
}

/**
 * Get the day's seed, building it from market prices if this is the first request.
 * Normally the daily job builds it right after 00:00 UTC; lazy creation is a fallback.
 */
export async function ensureDailySeed(db: Queryable, date: string, source: PriceSource, now = new Date()): Promise<DailySeed> {
  const existing = await getDailySeed(db, date);
  if (existing) return existing;
  if (date > utcDate(now)) throw badRequest("future_date", "That day's market hasn't happened yet");

  const snapshot = await source.snapshot(date === utcDate(now) ? now : new Date(`${date}T00:00:00Z`));
  const modifiers = deriveModifiers(snapshot);
  const nonce = randomBytes(16).toString("hex");
  const seed = deriveDailySeed(date, snapshot, nonce);
  await db.query(
    `INSERT INTO daily_seeds (date, seed, nonce, snapshot, modifiers, source)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (date) DO NOTHING`,
    [date, seed, nonce, JSON.stringify(snapshot), JSON.stringify(modifiers), source.name],
  );
  return (await getDailySeed(db, date))!;
}
