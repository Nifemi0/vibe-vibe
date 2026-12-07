import type { RunState, SeasonItem, TraderId } from "@degen/engine";
import { scoreRun, seasonItems } from "@degen/engine";

/**
 * Local profile, progression and cosmetics. Everything here is client-side and cosmetic only;
 * it never touches the rules engine, so it can't affect replays or Degen Points rewards.
 * When X / wallet sign-in lands, this is what gets synced to the server.
 */

export type Slot = "desk" | "knob" | "chips" | "cards";

export interface CosmeticItem {
  id: string;
  slot: Slot;
  name: string;
  color: string;
  /** Second colour where an item needs one (card accent, chip stripe). */
  alt?: string;
  unlock: { kind: "free" } | { kind: "stat"; stat: keyof ProfileStats; atLeast: number; label: string } | { kind: "season"; label: string; season: number };
}

/** A season reward as a locker item. Only the server grants these (see /me/locker). */
export function seasonCosmetic(s: SeasonItem): CosmeticItem {
  return { id: s.id, slot: s.slot, name: s.name, color: s.color, alt: s.alt, unlock: { kind: "season", label: s.how, season: s.season } };
}

/** Reward items of seasons 1..upTo (newest first), for the locker. */
export function seasonCosmetics(upTo: number): CosmeticItem[] {
  const out: CosmeticItem[] = [];
  for (let n = upTo; n >= 1; n--) out.push(...seasonItems(n).map(seasonCosmetic));
  return out;
}

export const COSMETICS: CosmeticItem[] = [
  { id: "desk_oak", slot: "desk", name: "Honey Oak", color: "#b9773f", unlock: { kind: "free" } },
  { id: "desk_mint", slot: "desk", name: "Mint Lacquer", color: "#5fd0a5", unlock: { kind: "stat", stat: "fightsWon", atLeast: 3, label: "Win 3 fights" } },
  { id: "desk_walnut", slot: "desk", name: "Night Walnut", color: "#6a3f24", unlock: { kind: "stat", stat: "runs", atLeast: 3, label: "Play 3 runs" } },
  { id: "desk_gold", slot: "desk", name: "Bull Run Gold", color: "#e8b53a", unlock: { kind: "stat", stat: "wins", atLeast: 1, label: "Win a full run (3 acts)" } },
  { id: "knob_red", slot: "knob", name: "Panic Red", color: "#e0402f", unlock: { kind: "free" } },
  { id: "knob_green", slot: "knob", name: "Green Candle", color: "#2fb36b", unlock: { kind: "stat", stat: "bestFloor", atLeast: 5, label: "Reach floor 5" } },
  { id: "knob_cyan", slot: "knob", name: "Dark Pool", color: "#2de2ff", unlock: { kind: "stat", stat: "leverageFinishes", atLeast: 5, label: "Finish fights at high leverage 5 times" } },
  { id: "chips_blue", slot: "chips", name: "Blue Chips", color: "#2a5fb0", alt: "#ffffff", unlock: { kind: "free" } },
  { id: "chips_purple", slot: "chips", name: "Royal Hedge", color: "#9a5ad2", alt: "#ffcf3a", unlock: { kind: "stat", stat: "fightsWon", atLeast: 10, label: "Win 10 fights" } },
  { id: "chips_gold", slot: "chips", name: "Gold Standard", color: "#e8b53a", alt: "#7a4a10", unlock: { kind: "stat", stat: "bestScore", atLeast: 1500, label: "Score 1,500 in one run" } },
  { id: "cards_classic", slot: "cards", name: "Ticker Tape", color: "#fff6dc", alt: "#1b1b1b", unlock: { kind: "free" } },
  { id: "cards_mint", slot: "cards", name: "Fresh Mint", color: "#e6fff4", alt: "#0f5e3c", unlock: { kind: "stat", stat: "runs", atLeast: 1, label: "Finish a run" } },
  { id: "cards_night", slot: "cards", name: "After Hours", color: "#262a4a", alt: "#ffffff", unlock: { kind: "stat", stat: "bestFloor", atLeast: 10, label: "Reach floor 10" } },
];

export type Loadout = Record<Slot, string>;

export const DEFAULT_LOADOUT: Loadout = { desk: "desk_oak", knob: "knob_red", chips: "chips_blue", cards: "cards_classic" };

export interface ProfileStats {
  runs: number;
  wins: number;
  fightsWon: number;
  bestScore: number;
  bestFloor: number;
  leverageFinishes: number;
  totalScore: number;
}

export interface RunRecord {
  seed: string;
  mode: string;
  score: number;
  floors: number;
  won: boolean;
  at: string;
}

export interface Profile {
  name: string;
  /** Who you play as in Free Runs (Daily Runs are always The Bull). */
  trader: TraderId;
  loadout: Loadout;
  stats: ProfileStats;
  history: RunRecord[];
  seenIntro: boolean;
}

const KEY = "dd:profile:v1";

const ADJ = ["Copper", "Velvet", "Lucky", "Rapid", "Quiet", "Golden", "Sunny", "Brass", "Mellow", "Sharp", "Bold", "Steady"];
const NOUN = ["Ledger", "Candle", "Ticker", "Hedge", "Margin", "Bidder", "Broker", "Wick", "Bell", "Spread", "Tape", "Lot"];

function randomName(): string {
  const r = (n: number) => Math.floor(Math.random() * n);
  return `${ADJ[r(ADJ.length)]}${NOUN[r(NOUN.length)]}`;
}

export function emptyStats(): ProfileStats {
  return { runs: 0, wins: 0, fightsWon: 0, bestScore: 0, bestFloor: 0, leverageFinishes: 0, totalScore: 0 };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Profile;
      return { ...p, trader: p.trader ?? "bull", loadout: { ...DEFAULT_LOADOUT, ...p.loadout }, stats: { ...emptyStats(), ...p.stats } };
    }
  } catch {
    /* corrupted storage: start fresh */
  }
  return { name: randomName(), trader: "bull", loadout: { ...DEFAULT_LOADOUT }, stats: emptyStats(), history: [], seenIntro: false };
}

export function saveProfile(p: Profile): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export function isUnlocked(item: CosmeticItem, stats: ProfileStats, granted: readonly string[] = []): boolean {
  if (item.unlock.kind === "free") return true;
  if (item.unlock.kind === "season") return granted.includes(item.id);
  return stats[item.unlock.stat] >= item.unlock.atLeast;
}

export function item(id: string): CosmeticItem {
  const found = COSMETICS.find((c) => c.id === id);
  if (found) return found;
  const m = /^s(\d+)_/.exec(id);
  const s = m ? seasonItems(Number(m[1])).find((x) => x.id === id) : undefined;
  return s ? seasonCosmetic(s) : COSMETICS[0]!;
}


/** Fold a finished run into the profile. */
export function recordRun(p: Profile, run: RunState): Profile {
  const score = scoreRun(run).total;
  const won = run.phase === "victory";
  const s = p.stats;
  const stats: ProfileStats = {
    runs: s.runs + 1,
    wins: s.wins + (won ? 1 : 0),
    fightsWon: s.fightsWon + run.stats.fightsWon,
    bestScore: Math.max(s.bestScore, score),
    bestFloor: Math.max(s.bestFloor, run.stats.floorsCleared),
    leverageFinishes: s.leverageFinishes + run.stats.leverageFinishes,
    totalScore: s.totalScore + score,
  };
  const rec: RunRecord = { seed: run.config.seed, mode: run.config.mode, score, floors: run.stats.floorsCleared, won, at: new Date().toISOString() };
  return { ...p, stats, history: [rec, ...p.history].slice(0, 20) };
}

/** Season tiers come from Season Points (see the engine's seasons.ts). */
export { SEASON_TIERS as TIERS, tierForPoints as tierFor } from "@degen/engine";
