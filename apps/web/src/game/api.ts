import { NEUTRAL_MODIFIERS, type Action, type MarketModifiers, type RunConfig } from "@degen/engine";

/**
 * Read-only calls to apps/api. Set NEXT_PUBLIC_API_URL to enable; without it the lobby
 * falls back to an offline daily seed and local standings.
 */
const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

export const apiEnabled = API !== "";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** Extra data the server sent with the error (e.g. how to resume after an update). */
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Authenticated JSON call. Throws ApiError with the server's error code. */
export async function call<T>(method: "GET" | "POST", path: string, token: string | null, body?: unknown): Promise<T> {
  if (!API) throw new ApiError(0, "no_api", "The game server isn't connected");
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach the game server");
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string; details?: unknown };
  if (!res.ok) throw new ApiError(res.status, json.error ?? "error", json.message ?? `Request failed (${res.status})`, json.details);
  return json as T;
}

export interface ServerRun {
  id: string;
  mode: "daily" | "free";
  config: RunConfig;
  status: "active" | "verified" | "rejected" | "abandoned";
  /** Ranked runs commit each turn to the server and can earn VIBE. */
  ranked: boolean;
}

export function startServerRun(token: string, input: { mode: "daily" } | { mode: "free"; ascension: number; trader?: string }) {
  return call<{ run: ServerRun; resumed: boolean; actions: Action[] }>("POST", "/runs", token, input);
}

/** Commit the next moves of a ranked run; returns entropy for the last one if it needed some. */
export function commitServerActions(token: string, id: string, from: number, actions: Action[]) {
  return call<{ committed: number; entropy?: string }>("POST", `/runs/${id}/actions`, token, { from, actions });
}

export interface SubmitResult {
  run: ServerRun & { score: number | null };
  summary: { score: number; checksum: string; status: string };
  vibeAwarded: number;
}

export function submitServerRun(token: string, id: string, actions: Action[], checksum: string) {
  return call<SubmitResult>("POST", `/runs/${id}/submit`, token, { actions, checksum });
}

/** A game update interrupted a run. `actions` (when resumable) is what the server kept. */
export function updateInterrupted(e: unknown): { resumable: boolean; actions: Action[] } | null {
  if (!(e instanceof ApiError) || e.code !== "rules_changed") return null;
  const d = (e.details ?? {}) as { resumable?: boolean; actions?: Action[] };
  return { resumable: !!d.resumable && Array.isArray(d.actions), actions: d.actions ?? [] };
}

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
