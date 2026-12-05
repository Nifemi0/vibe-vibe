import { hashHex } from "./rng.js";
import type { MarketModifiers, MarketSnapshot, Sector, Volatility } from "./types.js";

/** Thresholds from the design doc's Market Seed table. */
export const MARKET_RULES = {
  sectorMovePct: 3,
  bigMoverPct: 8,
  /** Mean absolute move (in %) below which the day is Calm, and above which it is Wild. */
  calmBelowPct: 1.5,
  wildAbovePct: 4,
} as const;

export function pctChange(price: number, before: number): number {
  if (!(before > 0)) return 0;
  return ((price - before) / before) * 100;
}

const SECTORS: Sector[] = ["tech", "consumer", "crypto"];

/**
 * Turn a price snapshot into dungeon modifiers. Pure and deterministic: the server
 * publishes the snapshot, so anyone can recompute the modifiers.
 */
export function deriveModifiers(snapshot: MarketSnapshot): MarketModifiers {
  const moves = snapshot.assets.map((a) => ({ ...a, change: pctChange(a.price, a.price24hAgo) }));
  const sectorsUp: Sector[] = [];
  const sectorsDown: Sector[] = [];
  for (const sector of SECTORS) {
    const inSector = moves.filter((m) => m.sector === sector);
    if (inSector.length === 0) continue;
    const avg = inSector.reduce((s, m) => s + m.change, 0) / inSector.length;
    if (avg > MARKET_RULES.sectorMovePct) sectorsUp.push(sector);
    else if (avg < -MARKET_RULES.sectorMovePct) sectorsDown.push(sector);
  }

  let bigMover: MarketModifiers["bigMover"] = null;
  for (const m of moves) {
    if (Math.abs(m.change) > MARKET_RULES.bigMoverPct && (!bigMover || Math.abs(m.change) > Math.abs(bigMover.changePct))) {
      bigMover = { symbol: m.symbol, changePct: round2(m.change) };
    }
  }

  const meanAbs = moves.length ? moves.reduce((s, m) => s + Math.abs(m.change), 0) / moves.length : 0;
  const volatility: Volatility =
    meanAbs < MARKET_RULES.calmBelowPct ? "calm" : meanAbs > MARKET_RULES.wildAbovePct ? "wild" : "choppy";

  const eth = moves.find((m) => m.symbol === "ETH");
  const btc = moves.find((m) => m.symbol === "BTC");
  const cryptoDown = !!eth && !!btc && eth.change < 0 && btc.change < 0;

  return { volatility, sectorsUp, sectorsDown, bigMover, cryptoDown };
}

/** Modifiers for a plain day (used for Free Runs without a market seed). */
export const NEUTRAL_MODIFIERS: MarketModifiers = Object.freeze({
  volatility: "choppy",
  sectorsUp: [],
  sectorsDown: [],
  bigMover: null,
  cryptoDown: false,
}) as MarketModifiers;

/** Stable JSON for a snapshot (sorted assets, fixed key order) so its hash is reproducible. */
export function canonicalSnapshot(snapshot: MarketSnapshot): string {
  const assets = [...snapshot.assets]
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
    .map((a) => ({ symbol: a.symbol, sector: a.sector, price: a.price, price24hAgo: a.price24hAgo }));
  return JSON.stringify({ asOf: snapshot.asOf, assets });
}

/**
 * The day's seed mixes the date, the published prices and a server nonce (revealed
 * with the seed), so nobody can pre-compute tomorrow's dungeon from prices alone.
 */
export function deriveDailySeed(date: string, snapshot: MarketSnapshot, nonce: string): string {
  return hashHex(`degen-descent:daily:v1:${date}:${canonicalSnapshot(snapshot)}:${nonce}`);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
