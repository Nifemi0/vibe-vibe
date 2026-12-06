import type { RunSummary } from "./score.js";
import type { MarketModifiers } from "./types.js";

/**
 * Seasons: four-week ladders of Season Points (SP), with weekly events, market events
 * driven by the real Daily Market, cosmetic locker rewards and public standings.
 *
 * Everything here is pure and shared by the server (which awards points) and the client
 * (which shows them). None of it touches the rules engine, so it never changes a replay
 * and needs no RULES_VERSION bump. Points are only ever awarded server-side, from a
 * verified replay summary.
 */

/** Season 1, day 1 (a Monday, UTC). Days before it are the Preseason (season 0, no ladder). */
export const SEASON_EPOCH = "2026-12-07";
export const SEASON_LENGTH_DAYS = 28;
export const SEASON_WEEKS = SEASON_LENGTH_DAYS / 7;
/** Days after a season ends before its standings are final (late runs from its last day can land). */
export const SEASON_GRACE_DAYS = 1;

const DAY_MS = 24 * 3600 * 1000;

export interface Season {
  number: number;
  name: string;
  /** First day (UTC, inclusive). */
  startsOn: string;
  /** Last day (UTC, inclusive). */
  endsOn: string;
  /** Accent colours for the season's reward items. */
  colors: [string, string];
}

const SEASON_THEMES: { name: string; colors: [string, string] }[] = [
  { name: "Opening Bell", colors: ["#2fb36b", "#ffcf3a"] },
  { name: "Dark Pool", colors: ["#2de2ff", "#16213a"] },
  { name: "Margin Call", colors: ["#e0402f", "#fff6dc"] },
  { name: "Black Swan", colors: ["#262a4a", "#e8b53a"] },
];

function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

function dateOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return dateOf(dayNumber(date) + n);
}

export function getSeason(number: number): Season {
  if (number <= 0) {
    return { number: 0, name: "Preseason", startsOn: "2026-01-01", endsOn: addDays(SEASON_EPOCH, -1), colors: ["#c9c3bb", "#1b1b1b"] };
  }
  const start = dayNumber(SEASON_EPOCH) + (number - 1) * SEASON_LENGTH_DAYS;
  const theme = SEASON_THEMES[(number - 1) % SEASON_THEMES.length]!;
  const lap = Math.floor((number - 1) / SEASON_THEMES.length);
  return {
    number,
    name: lap === 0 ? theme.name : `${theme.name} ${lap + 1}`,
    startsOn: dateOf(start),
    endsOn: dateOf(start + SEASON_LENGTH_DAYS - 1),
    colors: theme.colors,
  };
}

/** The season a UTC day (YYYY-MM-DD) belongs to. */
export function seasonForDate(date: string): Season {
  const offset = dayNumber(date) - dayNumber(SEASON_EPOCH);
  return getSeason(offset < 0 ? 0 : Math.floor(offset / SEASON_LENGTH_DAYS) + 1);
}

/** 0-based week of the season a day falls in (Preseason: always 0). */
export function seasonWeek(date: string): number {
  const s = seasonForDate(date);
  if (s.number === 0) return 0;
  return Math.floor((dayNumber(date) - dayNumber(s.startsOn)) / 7);
}

/** True once a season's standings can be finalized (ended, plus the grace period). */
export function seasonSettleable(number: number, today: string): boolean {
  if (number <= 0) return false;
  return dayNumber(today) > dayNumber(getSeason(number).endsOn) + SEASON_GRACE_DAYS;
}

// --- Tiers ----------------------------------------------------------------------

export const SEASON_TIERS = [
  { id: "paper", name: "Paper", at: 0, color: "#c9c3bb" },
  { id: "bronze", name: "Bronze", at: 300, color: "#c98b4a" },
  { id: "silver", name: "Silver", at: 1500, color: "#b8c4d0" },
  { id: "gold", name: "Gold", at: 4000, color: "#ffcf3a" },
  { id: "diamond", name: "Diamond", at: 9000, color: "#7fe8ff" },
] as const;
export type SeasonTier = (typeof SEASON_TIERS)[number];

export function tierForPoints(points: number): { tier: SeasonTier; next: SeasonTier | null; progress: number } {
  let i = 0;
  while (i + 1 < SEASON_TIERS.length && points >= SEASON_TIERS[i + 1]!.at) i++;
  const tier = SEASON_TIERS[i]!;
  const next = SEASON_TIERS[i + 1] ?? null;
  return { tier, next, progress: next ? (points - tier.at) / (next.at - tier.at) : 1 };
}

// --- Events -----------------------------------------------------------------------

/** What a counted ranked run looked like, for event goals and bonuses. */
export interface RunFacts {
  mode: "daily" | "free";
  ascension: number;
  status: RunSummary["status"];
  floorsCleared: number;
  elitesKilled: number;
  bossesKilled: number;
  leverageFinishes: number;
  score: number;
}

export function runFacts(summary: RunSummary, mode: "daily" | "free", ascension: number): RunFacts {
  return {
    mode,
    ascension,
    status: summary.status,
    floorsCleared: summary.floorsCleared,
    elitesKilled: summary.stats.elitesKilled,
    bossesKilled: summary.stats.bossesKilled,
    leverageFinishes: summary.stats.leverageFinishes,
    score: summary.score,
  };
}

export interface SeasonEvent {
  id: string;
  kind: "weekly" | "market";
  name: string;
  text: string;
  /** First and last UTC day the event is on (inclusive). */
  startsOn: string;
  endsOn: string;
  /** Extra SP this event adds to a counted run (0 when it doesn't apply). */
  bonus: (f: RunFacts, base: number) => number;
  /** A one-time locker reward for meeting the goal in one counted run. */
  goal?: { text: string; item: string; met: (f: RunFacts) => boolean };
}

interface WeeklyTemplate {
  key: string;
  name: string;
  text: string;
  bonus: (f: RunFacts, base: number) => number;
  goalText: string;
  met: (f: RunFacts) => boolean;
}

const WEEKLY: WeeklyTemplate[] = [
  {
    key: "w1",
    name: "Opening Bell",
    text: "Every ranked run that clears 5+ floors earns +50 SP.",
    bonus: (f) => (f.floorsCleared >= 5 ? 50 : 0),
    goalText: "Clear 8 floors in one ranked run",
    met: (f) => f.floorsCleared >= 8,
  },
  {
    key: "w2",
    name: "Leverage Week",
    text: "+15 SP for every fight you finish at high leverage.",
    bonus: (f) => f.leverageFinishes * 15,
    goalText: "Finish 3 fights at high leverage in one ranked run",
    met: (f) => f.leverageFinishes >= 3,
  },
  {
    key: "w3",
    name: "Elite Hunt",
    text: "+40 SP for every elite you take down.",
    bonus: (f) => f.elitesKilled * 40,
    goalText: "Take down 2 elites in one ranked run",
    met: (f) => f.elitesKilled >= 2,
  },
  {
    key: "w4",
    name: "Closing Bell",
    text: "Beating an act boss pays +100 SP each. Full wins pay double SP.",
    bonus: (f, base) => f.bossesKilled * 100 + (f.status === "victory" ? base : 0),
    goalText: "Beat an act boss in a ranked run",
    met: (f) => f.bossesKilled >= 1,
  },
];

/**
 * Events running on a UTC day. Weekly events rotate through the season. Market events come
 * from that day's real Daily Market (Chainlink prices), and only boost that day's Daily Run.
 */
export function eventsForDate(date: string, modifiers: MarketModifiers | null): SeasonEvent[] {
  const season = seasonForDate(date);
  if (season.number === 0) return [];
  const week = seasonWeek(date);
  const t = WEEKLY[week % WEEKLY.length]!;
  const weekStart = addDays(season.startsOn, week * 7);
  const out: SeasonEvent[] = [
    {
      id: `s${season.number}-${t.key}`,
      kind: "weekly",
      name: t.name,
      text: t.text,
      startsOn: weekStart,
      endsOn: addDays(weekStart, 6),
      bonus: t.bonus,
      goal: { text: t.goalText, item: `s${season.number}_${t.key}`, met: t.met },
    },
  ];
  if (modifiers?.volatility === "wild") {
    out.push({
      id: `s${season.number}-${date}-wild`,
      kind: "market",
      name: "Flash Crash",
      text: "The market went wild overnight. Today's Daily Run pays +50% SP.",
      startsOn: date,
      endsOn: date,
      bonus: (f, base) => (f.mode === "daily" ? Math.floor(base / 2) : 0),
    });
  }
  if (modifiers?.bigMover) {
    const { symbol, changePct } = modifiers.bigMover;
    out.push({
      id: `s${season.number}-${date}-mover`,
      kind: "market",
      name: `${symbol} ${changePct > 0 ? "+" : ""}${changePct}%`,
      text: `${symbol} moved big. Clear 7+ floors in today's Daily Run (past the Market Event room) for +100 SP.`,
      startsOn: date,
      endsOn: date,
      bonus: (f) => (f.mode === "daily" && f.floorsCleared >= 7 ? 100 : 0),
    });
  }
  return out;
}

/** Event info safe to send as JSON (no functions). */
export function publicEvent(e: SeasonEvent) {
  return { id: e.id, kind: e.kind, name: e.name, text: e.text, startsOn: e.startsOn, endsOn: e.endsOn, goal: e.goal ? { text: e.goal.text, item: e.goal.item } : null };
}

// --- Points -------------------------------------------------------------------------

export const SP_RULES = {
  /** SP per point of verified run score. */
  perScore: 0.1,
  /** Finishing the Daily Run with 5+ floors. */
  dailyFinish: 50,
  dailyMinFloors: 5,
  /** Per Ascension level, on a full win. */
  perAscensionWin: 25,
  /** Daily leaderboard placement (paid when the day is settled, 5+ floors needed). */
  dailyTop1pct: 300,
  dailyTop10pct: 100,
} as const;

export interface PointsLine {
  label: string;
  points: number;
}

/** SP for one counted ranked run. Pure: the server calls it on the verified summary. */
export function seasonPoints(f: RunFacts, events: SeasonEvent[]): { total: number; lines: PointsLine[] } {
  const base = Math.floor(f.score * SP_RULES.perScore);
  const lines: PointsLine[] = [{ label: "Run score", points: base }];
  if (f.mode === "daily" && f.floorsCleared >= SP_RULES.dailyMinFloors) lines.push({ label: "Daily Run", points: SP_RULES.dailyFinish });
  if (f.status === "victory" && f.ascension > 0) lines.push({ label: `Ascension ${f.ascension} win`, points: f.ascension * SP_RULES.perAscensionWin });
  for (const e of events) {
    const b = Math.max(0, Math.floor(e.bonus(f, base)));
    if (b > 0) lines.push({ label: e.name, points: b });
  }
  return { total: lines.reduce((s, l) => s + l.points, 0), lines: lines.filter((l) => l.points > 0) };
}

// --- Locker rewards ------------------------------------------------------------------

export type LockerSlot = "desk" | "knob" | "chips" | "cards";

export interface SeasonItem {
  id: string;
  slot: LockerSlot;
  name: string;
  color: string;
  alt?: string;
  /** How it is earned, for the locker. */
  how: string;
  season: number;
}

const TIER_REWARD_SLOTS: Record<string, LockerSlot> = { bronze: "knob", silver: "chips", gold: "desk", diamond: "cards" };

/** Every reward item a season can grant. Ids are stable; the server stores them per player. */
export function seasonItems(number: number): SeasonItem[] {
  if (number <= 0) return [];
  const s = getSeason(number);
  const [a, b] = s.colors;
  const items: SeasonItem[] = [];
  for (const tier of SEASON_TIERS) {
    const slot = TIER_REWARD_SLOTS[tier.id];
    if (!slot) continue;
    items.push({ id: `s${number}_${tier.id}`, slot, name: `${s.name} ${tier.name}`, color: tier.color, alt: a, how: `Reach ${tier.name} in Season ${number}`, season: number });
  }
  WEEKLY.forEach((w, i) => {
    const slot: LockerSlot = (["knob", "chips", "desk", "cards"] as const)[i % 4]!;
    items.push({ id: `s${number}_${w.key}`, slot, name: `${w.name} S${number}`, color: i % 2 ? b : a, alt: i % 2 ? a : b, how: `${w.name} event: ${w.goalText.toLowerCase()}`, season: number });
  });
  items.push({ id: `s${number}_top10`, slot: "desk", name: `S${number} Top 10 Trophy Desk`, color: a, alt: "#e8b53a", how: `Finish Season ${number} in the top 10 (Silver or better)`, season: number });
  items.push({ id: `s${number}_champion`, slot: "knob", name: `S${number} Champion's Crown`, color: "#e8b53a", alt: a, how: `Finish Season ${number} at #1 (Silver or better, 10+ Bronze players)`, season: number });
  return items;
}

/** Tier reward ids a points total has earned in a season. */
export function tierRewards(number: number, points: number): string[] {
  if (number <= 0) return [];
  return SEASON_TIERS.filter((t) => t.id !== "paper" && points >= t.at).map((t) => `s${number}_${t.id}`);
}

export const SEASON_END_REWARDS = {
  topN: 10,
  /** Top-10 trophies need at least this tier, so an empty ladder doesn't hand them out for nothing. */
  topMinPoints: SEASON_TIERS[2].at,
  /** The champion needs a real field: this many players at Bronze or better. */
  championMinPlayers: 10,
  fieldMinPoints: SEASON_TIERS[1].at,
} as const;
