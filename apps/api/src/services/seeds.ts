import { randomBytes } from "node:crypto";
import { deriveDailySeed, deriveModifiers, type MarketModifiers, type MarketSnapshot } from "@degen/engine";
import type { Queryable } from "../db/pool.js";
import { badRequest, HttpError } from "../errors.js";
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
 * Normally the daily cron builds it right after 00:00 UTC; lazy creation is a fallback.
 *
 * Prices are always read AS OF 00:00 UTC that day (and 24h before), never "now", so the
 * day's market doesn't depend on who asked first or when, and anyone can re-read the
 * published feed rounds on-chain. If the price feeds can't be read, nothing is stored and
 * the caller gets a 503; the next request tries again (there is no fake-price fallback).
 */
export async function ensureDailySeed(db: Queryable, date: string, source: PriceSource, now = new Date()): Promise<DailySeed> {
  const existing = await getDailySeed(db, date);
  if (existing) return existing;
  if (date > utcDate(now)) throw badRequest("future_date", "That day's market hasn't happened yet");
  // Give the chain a moment past midnight, so every feed round stamped at or before 00:00 has landed.
  if (now.getTime() - Date.parse(`${date}T00:00:00Z`) < SETTLE_MS) {
    throw new HttpError(503, "market_opening", "Today's market opens in a moment. Try again shortly.");
  }
  // Reading the feeds takes a few seconds; requests that arrive meanwhile share one read.
  let pending = building.get(date);
  if (!pending) {
    pending = buildDailySeed(db, date, source).finally(() => building.delete(date));
    building.set(date, pending);
  }
  return pending;
}

/** How long after 00:00 UTC before the day's prices are read. */
export const SETTLE_MS = 60_000;

const building = new Map<string, Promise<DailySeed>>();

async function buildDailySeed(db: Queryable, date: string, source: PriceSource): Promise<DailySeed> {
  let snapshot: MarketSnapshot;
  try {
    snapshot = await source.snapshot(new Date(`${date}T00:00:00Z`));
  } catch (err) {
    throw new HttpError(503, "market_unavailable", "Today's market prices can't be read right now. Try again in a minute.", {
      reason: (err as Error).message?.slice(0, 200),
    });
  }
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
