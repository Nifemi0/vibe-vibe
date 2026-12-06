import { describe, expect, it } from "vitest";
import {
  addDays,
  eventsForDate,
  getSeason,
  RULES_VERSION,
  SEASON_EPOCH,
  SEASON_TIERS,
  seasonForDate,
  seasonItems,
  seasonPoints,
  seasonSettleable,
  seasonWeek,
  tierForPoints,
  tierRewards,
  type MarketModifiers,
  type RunFacts,
} from "../src/index.js";

const facts = (over: Partial<RunFacts> = {}): RunFacts => ({
  mode: "free", ascension: 0, status: "gameover", floorsCleared: 6, elitesKilled: 0, bossesKilled: 0, leverageFinishes: 0, score: 1000, ...over,
});

describe("season calendar", () => {
  it("Season 1 starts on the epoch; seasons are 28 days and back to back", () => {
    expect(seasonForDate(addDays(SEASON_EPOCH, -1)).number).toBe(0);
    expect(seasonForDate(SEASON_EPOCH)).toMatchObject({ number: 1, startsOn: "2026-12-07", endsOn: "2027-01-03" });
    expect(seasonForDate("2027-01-03").number).toBe(1);
    expect(seasonForDate("2027-01-04")).toMatchObject({ number: 2, startsOn: "2027-01-04" });
    expect(getSeason(5).name).toBe("Opening Bell 2");
    expect(seasonWeek("2026-12-13")).toBe(0);
    expect(seasonWeek("2026-12-14")).toBe(1);
    expect(seasonWeek("2027-01-03")).toBe(3);
  });

  it("a season can only be settled after its last day plus the grace day", () => {
    expect(seasonSettleable(1, "2027-01-03")).toBe(false);
    expect(seasonSettleable(1, "2027-01-04")).toBe(false);
    expect(seasonSettleable(1, "2027-01-05")).toBe(true);
    expect(seasonSettleable(0, "2030-01-01")).toBe(false);
  });
});

describe("season points and events", () => {
  it("weekly events rotate, and market events only come from the day's real market", () => {
    expect(eventsForDate("2026-12-06", null)).toEqual([]); // Preseason
    expect(eventsForDate("2026-12-08", null).map((e) => e.name)).toEqual(["Opening Bell"]);
    expect(eventsForDate("2026-12-15", null).map((e) => e.name)).toEqual(["Leverage Week"]);
    expect(eventsForDate("2026-12-22", null).map((e) => e.name)).toEqual(["Elite Hunt"]);
    expect(eventsForDate("2026-12-29", null).map((e) => e.name)).toEqual(["Closing Bell"]);
    const wild: MarketModifiers = { volatility: "wild", sectorsUp: [], sectorsDown: [], bigMover: { symbol: "NVDA", changePct: 9.1 }, cryptoDown: false };
    expect(eventsForDate("2026-12-08", wild).map((e) => e.name)).toEqual(["Opening Bell", "Flash Crash", "NVDA +9.1%"]);
  });

  it("points: score/10, daily finish, ascension wins and event bonuses; never negative", () => {
    const ev = eventsForDate("2026-12-29", null); // Closing Bell
    expect(seasonPoints(facts(), []).total).toBe(100);
    expect(seasonPoints(facts({ mode: "daily" }), []).total).toBe(150);
    expect(seasonPoints(facts({ mode: "daily", floorsCleared: 4 }), []).total).toBe(100);
    const win = seasonPoints(facts({ status: "victory", ascension: 3, bossesKilled: 3, score: 6000 }), ev);
    // 600 base + 75 ascension + 300 bosses + 600 (wins pay double)
    expect(win.total).toBe(1575);
    expect(seasonPoints(facts({ score: 0, floorsCleared: 0 }), ev)).toEqual({ total: 0, lines: [] });
  });

  it("market events only boost Daily Runs", () => {
    const wild: MarketModifiers = { volatility: "wild", sectorsUp: [], sectorsDown: [], bigMover: null, cryptoDown: false };
    const ev = eventsForDate("2026-12-08", wild);
    expect(seasonPoints(facts({ mode: "free", floorsCleared: 2 }), ev).total).toBe(100);
    expect(seasonPoints(facts({ mode: "daily", floorsCleared: 2 }), ev).total).toBe(150);
  });
});

describe("tiers and rewards", () => {
  it("tiers by SP, and tier rewards are cumulative", () => {
    expect(tierForPoints(0).tier.id).toBe("paper");
    expect(tierForPoints(SEASON_TIERS[2].at).tier.id).toBe("silver");
    expect(tierForPoints(1e9)).toMatchObject({ next: null, progress: 1 });
    expect(tierRewards(1, 299)).toEqual([]);
    expect(tierRewards(1, 4000)).toEqual(["s1_bronze", "s1_silver", "s1_gold"]);
    expect(tierRewards(0, 99999)).toEqual([]);
  });

  it("every reward id is unique, stable and matches what the server may store", () => {
    const ids = [1, 2, 3].flatMap((n) => seasonItems(n).map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9_]{1,48}$/);
    for (const e of [0, 7, 14, 21].map((d) => eventsForDate(addDays(SEASON_EPOCH, d), null)[0]!)) {
      expect(ids).toContain(e.goal!.item);
    }
  });

  it("seasons live outside the rules: RULES_VERSION is unchanged", () => {
    expect(RULES_VERSION).toBe("0.3.1");
  });
});
