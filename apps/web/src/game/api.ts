import { NEUTRAL_MODIFIERS, type MarketModifiers } from "@degen/engine";

/**
 * Read-only calls to apps/api. Set NEXT_PUBLIC_API_URL to enable; without it the lobby
 * falls back to an offline daily seed and local standings.
 */
const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface Daily {
  date: string;
  seed: string;
  modifiers: MarketModifiers;
  online: boolean;
}

export interface StandingRow {
  rank: number;
  who: string;
  score: number;
  floors: number;
}

async function getJson<T>(path: string): Promise<T | null> {
  if (!API) return null;
  try {
    const res = await fetch(`${API}${path}`, { headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchDaily(): Promise<Daily> {
  const date = todayUtc();
  const seed = await getJson<{ date: string; seed: string; modifiers: MarketModifiers }>(`/seeds/${date}`);
  if (seed) return { date, seed: seed.seed, modifiers: seed.modifiers, online: true };
  return { date, seed: `offline-${date}`, modifiers: { ...NEUTRAL_MODIFIERS }, online: false };
}

export async function fetchStandings(date: string): Promise<StandingRow[] | null> {
  const r = await getJson<{ entries: { rank: number; address: string; score: number; floorsCleared: number }[] }>(`/leaderboard/daily/${date}?limit=20`);
  if (!r) return null;
  return r.entries.map((e) => ({ rank: e.rank, who: `${e.address.slice(0, 6)}…${e.address.slice(-4)}`, score: e.score, floors: e.floorsCleared }));
}
