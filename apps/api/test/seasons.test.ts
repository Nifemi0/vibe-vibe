import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventsForDate, runFacts, seasonPoints, SEASON_TIERS, type MarketSnapshot, type RunSummary } from "@degen/engine";
import { withTx } from "../src/db/pool.js";
import { buildApp } from "../src/app.js";
import type { PriceSource } from "../src/market/priceSource.js";
import { awardRunSeason } from "../src/services/seasons.js";
import { auth, playRanked, setup, signIn, teardown, type TestCtx } from "./helpers.js";

let ctx: TestCtx;
const CRON = "cron-secret-0123456789";
beforeAll(async () => {
  ctx = await setup({ CRON_SECRET: CRON });
});
afterAll(() => teardown(ctx));

const admin = auth("admin-secret");
const at = (iso: string) => {
  ctx.clock.now = new Date(iso);
};
const start = (token: string, payload: object) => ctx.app.inject({ method: "POST", url: "/runs", headers: auth(token), payload });
const me = async (token: string) => (await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json();
const fake = (over: Partial<RunSummary> & { elites?: number; bosses?: number; lev?: number }): RunSummary =>
  ({
    status: "gameover", floorsCleared: 3, score: 500, ...over,
    stats: { elitesKilled: over.elites ?? 0, bossesKilled: over.bosses ?? 0, leverageFinishes: over.lev ?? 0 },
  }) as unknown as RunSummary;

async function runRow(id: string) {
  return (await ctx.db.query("SELECT * FROM runs WHERE id = $1", [id])).rows[0];
}

describe("seasons", () => {
  it("Preseason runs earn no Season Points", async () => {
    at("2026-12-05T12:00:00Z");
    const { token } = await signIn(ctx);
    const run = (await start(token, { mode: "free" })).json().run;
    const done = await playRanked(ctx, token, run, "pre");
    expect(done.submit!.statusCode).toBe(200);
    expect(done.submit!.json().season?.points ?? 0).toBe(0);
    const row = await runRow(run.id);
    expect(await withTx(ctx.db, (c) => awardRunSeason(c, row, fake({ score: 900 }), ctx.clock.now))).toMatchObject({ season: 0, points: 0, skipped: "preseason" });
    const cur = (await ctx.app.inject({ method: "GET", url: "/seasons/current" })).json();
    expect(cur).toMatchObject({ number: 0, name: "Preseason", next: { number: 1, startsOn: "2026-12-07" } });
  });

  it("a ranked run in Season 1 earns SP (score + event bonus), shows on public standings, and only once", async () => {
    at("2026-12-08T10:00:00Z");
    const { token, address } = await signIn(ctx);
    const run = (await start(token, { mode: "free" })).json().run;
    const done = await playRanked(ctx, token, run, "s1-a");
    const body = done.submit!.json();
    const summary = body.summary as RunSummary;
    const expected = seasonPoints(runFacts(summary, "free", 0), eventsForDate("2026-12-08", null));
    expect(body.season).toMatchObject({ season: 1, points: expected.total, lines: expected.lines });
    expect(expected.total).toBeGreaterThan(0);

    // Re-sending the same log doesn't pay again.
    const again = await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token), payload: { actions: done.log } });
    expect(again.json().season.points).toBe(expected.total);
    const mine = (await ctx.app.inject({ method: "GET", url: "/me/season", headers: auth(token) })).json();
    expect(mine).toMatchObject({ season: 1, points: expected.total, rank: 1 });

    const board = (await ctx.app.inject({ method: "GET", url: "/seasons/1/standings" })).json();
    expect(board).toMatchObject({ season: 1, final: false, total: 1 });
    expect(board.entries[0]).toMatchObject({ rank: 1, address, points: expected.total });
    const info = (await ctx.app.inject({ method: "GET", url: "/seasons/current" })).json();
    expect(info).toMatchObject({ number: 1, live: true, startsOn: "2026-12-07", endsOn: "2027-01-03" });
    expect(info.events[0]).toMatchObject({ kind: "weekly", name: "Opening Bell", goal: { item: "s1_w1" } });
  });

  it("practice runs (custom seed) earn nothing toward the season", async () => {
    const { token } = await signIn(ctx);
    const run = (await start(token, { mode: "free", seed: "my-seed" })).json().run;
    const done = await playRanked(ctx, token, { ...run }, "practice", { submit: false });
    const res = await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token), payload: { actions: done.log } });
    expect(res.statusCode).toBe(200);
    expect(res.json().season).toBeUndefined();
    const m = await me(token);
    const sp = await ctx.db.query("SELECT count(*)::int AS n FROM season_points WHERE player_id = $1", [m.playerId]);
    expect(sp.rows[0].n).toBe(0);
  });

  it("only the first 5 ranked starts a day count (re-rolling can't farm SP)", async () => {
    const { token } = await signIn(ctx);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      at(`2026-12-08T11:00:0${i}Z`);
      ids.push((await start(token, { mode: "free" })).json().run.id);
    }
    const sixth = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(ids[5]!), fake({ score: 3000 }), ctx.clock.now));
    expect(sixth).toMatchObject({ points: 0, skipped: "over_daily_limit" });
    const first = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(ids[0]!), fake({ score: 3000 }), ctx.clock.now));
    expect(first.points).toBe(300);
  });

  it("crossing a tier threshold and meeting an event goal grant locker items, once", async () => {
    at("2026-12-08T12:00:00Z");
    const { token } = await signIn(ctx);
    const a = (await start(token, { mode: "free" })).json().run.id;
    at("2026-12-08T12:00:01Z");
    const b = (await start(token, { mode: "free" })).json().run.id;
    // 2,900 score = 290 SP + 50 Opening Bell (5+ floors) = 340 SP: Bronze (300). 8 floors meets the week's goal.
    const r1 = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(a), fake({ score: 2900, floorsCleared: 8 }), ctx.clock.now));
    expect(r1.points).toBe(340);
    expect(r1.items.sort()).toEqual(["s1_bronze", "s1_w1"]);
    const r2 = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(b), fake({ score: 100, floorsCleared: 8 }), ctx.clock.now));
    expect(r2.items).toEqual([]);
    const locker = (await ctx.app.inject({ method: "GET", url: "/me/locker", headers: auth(token) })).json();
    expect(locker.items.map((i: { id: string }) => i.id).sort()).toEqual(["s1_bronze", "s1_w1"]);
    expect((await ctx.app.inject({ method: "GET", url: "/me/locker" })).statusCode).toBe(401);
  });

  it("a wild real-market day boosts that day's Daily Run (market event), not Free Runs", async () => {
    at("2026-12-09T09:00:00Z");
    const wild = { volatility: "wild", sectorsUp: [], sectorsDown: ["crypto"], bigMover: { symbol: "BTC", changePct: -14.26 }, cryptoDown: true };
    await ctx.db.query(
      `INSERT INTO daily_seeds (date, seed, nonce, snapshot, modifiers, source) VALUES ('2026-12-09', 'wildseed', 'n', '{"asOf":"x","assets":[]}', $1, 'test')`,
      [JSON.stringify(wild)],
    );
    const info = (await ctx.app.inject({ method: "GET", url: "/seasons/current" })).json();
    expect(info.events.map((e: { name: string }) => e.name)).toEqual(["Opening Bell", "Flash Crash", "BTC -14.26%"]);
    const { token } = await signIn(ctx);
    const daily = (await start(token, { mode: "daily" })).json().run.id;
    const free = (await start(token, { mode: "free" })).json().run.id;
    const d = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(daily), fake({ score: 1000, floorsCleared: 7 }), ctx.clock.now));
    const f = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(free), fake({ score: 1000, floorsCleared: 7 }), ctx.clock.now));
    // Daily: 100 + 50 (daily finish) + 50 (Opening Bell) + 50 (Flash Crash, half of base) + 100 (big mover, 7+ floors).
    expect(d.points).toBe(350);
    expect(d.lines.map((l) => l.label)).toEqual(["Run score", "Daily Run", "Opening Bell", "Flash Crash", "BTC -14.26%"]);
    // Free Run on the same day: no market events.
    expect(f.points).toBe(150);
  });

  it("a run counts in the season and event of the day it STARTED", async () => {
    at("2026-12-13T23:59:00Z"); // last day of week 1 (Opening Bell)
    const { token } = await signIn(ctx);
    const id = (await start(token, { mode: "free" })).json().run.id;
    at("2026-12-14T00:30:00Z"); // Leverage Week has begun
    const r = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(id), fake({ score: 1000, floorsCleared: 6, lev: 4 }), ctx.clock.now));
    expect(r.lines.map((l) => l.label)).toEqual(["Run score", "Opening Bell"]);
  });

  it("settling the Daily board pays placement SP", async () => {
    at("2026-12-10T00:10:00Z");
    // The 12-09 field: the wild-day daily above (no verified run) -> add a verified one.
    const { token } = await signIn(ctx);
    const m = await me(token);
    await ctx.db.query(
      `INSERT INTO runs (player_id, mode, daily_date, config, rules_version, status, score, floors_cleared, submitted_at, created_at)
       VALUES ($1, 'daily', '2026-12-09', '{}', 'x', 'verified', 5000, 12, '2026-12-09T10:00:00Z', '2026-12-09T09:00:00Z')`,
      [m.playerId],
    );
    const res = await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-09/settle", headers: admin });
    expect(res.statusCode).toBe(200);
    const sp = await ctx.db.query("SELECT amount, reason FROM season_points WHERE player_id = $1", [m.playerId]);
    expect(sp.rows).toEqual([{ amount: 300, reason: "daily_rank" }]);
  });

  it("the daily cron needs its secret, builds the seed, settles yesterday, and is safe to repeat", async () => {
    at("2026-12-11T00:05:00Z");
    expect((await ctx.app.inject({ method: "GET", url: "/cron/daily" })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: "/cron/daily", headers: auth("wrong-secret-000000000") })).statusCode).toBe(403);
    const first = await ctx.app.inject({ method: "GET", url: "/cron/daily", headers: auth(CRON) });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ today: "2026-12-11", seed: { date: "2026-12-11", source: "stub" } });
    const second = await ctx.app.inject({ method: "GET", url: "/cron/daily", headers: auth(CRON) });
    expect(second.json().seed).toEqual(first.json().seed);
  });

  it("season settlement waits for the end + grace, freezes standings, hands out finish rewards, and closes the season", async () => {
    at("2027-01-04T01:00:00Z"); // day after the last day: still in grace
    expect((await ctx.app.inject({ method: "POST", url: "/admin/seasons/1/settle", headers: admin })).statusCode).toBe(409);

    // A run started on the season's last day but finished in grace still counts.
    at("2027-01-03T22:00:00Z");
    const { token } = await signIn(ctx);
    const late = (await start(token, { mode: "free" })).json().run.id;
    at("2027-01-04T02:00:00Z");
    const ok = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(late), fake({ score: 16000, floorsCleared: 30 }), ctx.clock.now));
    expect(ok.points).toBe(1600); // Closing Bell week, but no bosses beaten: no bonus. Silver is 1,500.
    expect(ok.items).toContain("s1_silver");

    at("2027-01-05T00:05:00Z");
    const cron = (await ctx.app.inject({ method: "GET", url: "/cron/daily", headers: auth(CRON) })).json();
    expect(cron.seasons).toEqual([expect.objectContaining({ season: 1 })]);
    const board = (await ctx.app.inject({ method: "GET", url: "/seasons/1/standings" })).json();
    expect(board.final).toBe(true);
    expect(board.entries[0]).toMatchObject({ rank: 1, points: 1600, tier: "silver" });
    const locker = (await ctx.app.inject({ method: "GET", url: "/me/locker", headers: auth(token) })).json();
    const ids = locker.items.map((i: { id: string }) => i.id);
    // Top 10 at Silver+ gets the trophy; the crown needs a 10-player field.
    expect(ids).toContain("s1_top10");
    expect(ids).not.toContain("s1_champion");
    // Only Silver+ players get top-10 trophies.
    const lowTrophies = await ctx.db.query(
      `SELECT count(*)::int AS n FROM locker_items li JOIN season_results sr ON sr.player_id = li.player_id AND sr.season = 1
       WHERE li.item_id = 's1_top10' AND sr.points < $1`,
      [SEASON_TIERS[2].at],
    );
    expect(lowTrophies.rows[0].n).toBe(0);

    // Closed: a straggler from Season 1 earns nothing now, and settling again changes nothing.
    at("2027-01-03T23:00:00Z");
    const straggler = (await start(token, { mode: "free" })).json().run.id;
    at("2027-01-05T03:00:00Z");
    const closed = await withTx(ctx.db, async (c) => awardRunSeason(c, await runRow(straggler), fake({ score: 9000 }), ctx.clock.now));
    expect(closed).toMatchObject({ points: 0, skipped: "season_closed" });
    const again = (await ctx.app.inject({ method: "POST", url: "/admin/seasons/1/settle", headers: admin })).json();
    expect(again).toMatchObject({ alreadySettled: true });

    // Season 2 starts from zero (reset); Season 1 items stay in the locker.
    const s2 = (await ctx.app.inject({ method: "GET", url: "/me/season", headers: auth(token) })).json();
    expect(s2).toMatchObject({ season: 2, points: 0, rank: null, tier: "paper" });
  });

  it("the champion's crown needs 10 players at Bronze or better (throwaway wallets don't count)", async () => {
    const addPlayers = async (season: number, n: number, points: number, tag: string) => {
      const ids: number[] = [];
      for (let i = 0; i < n; i++) {
        const addr = "0x" + (tag + i.toString(16)).padStart(40, "0");
        const p = await ctx.db.query("INSERT INTO players (address) VALUES ($1) RETURNING id", [addr]);
        ids.push(p.rows[0].id);
        await ctx.db.query(
          "INSERT INTO season_points (season, player_id, amount, reason, idempotency_key) VALUES ($1, $2, $3, 'run', $4)",
          [season, p.rows[0].id, points + (n - i), `t:${tag}:${i}`],
        );
      }
      return ids;
    };
    // Season 2: a Silver leader, 8 more Bronze players and 30 one-run wallets. Not a real field.
    const s2 = await addPlayers(2, 9, 1600, "b");
    await addPlayers(2, 30, 20, "bb");
    // Season 3: 10 players at Bronze+.
    const s3 = await addPlayers(3, 10, 1600, "c");
    at("2027-03-03T00:10:00Z");
    expect((await ctx.app.inject({ method: "POST", url: "/admin/seasons/2/settle", headers: admin })).json().players).toBe(39);
    expect((await ctx.app.inject({ method: "POST", url: "/admin/seasons/3/settle", headers: admin })).statusCode).toBe(200);
    const crowns = await ctx.db.query("SELECT player_id, item_id FROM locker_items WHERE item_id LIKE 's%_champion' ORDER BY item_id");
    expect(crowns.rows).toEqual([{ player_id: s3[0], item_id: "s3_champion" }]);
    expect(s2.length).toBe(9);
  });

  it("can't read standings of a season that hasn't started", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/seasons/9/standings" })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: "/seasons/abc" })).statusCode).toBe(400);
  });
});

describe("real price failures", () => {
  it("doesn't read the day's prices in the first minute after midnight", async () => {
    const app = buildApp({ config: ctx.config, db: ctx.db, prices: { name: "x", snapshot: async () => ({ asOf: "", assets: [] }) }, now: () => new Date("2027-03-01T00:00:20Z") });
    await app.ready();
    expect((await app.inject({ method: "GET", url: "/seeds/today" })).json().error).toBe("market_opening");
    await app.close();
  });

  it("a price feed outage gives a 503 and stores nothing (no fake-price day)", async () => {
    const broken: PriceSource = { name: "chainlink", snapshot: async (): Promise<MarketSnapshot> => { throw new Error("rpc down"); } };
    const app = buildApp({ config: ctx.config, db: ctx.db, prices: broken, now: () => new Date("2027-02-01T00:10:00Z") });
    await app.ready();
    const res = await app.inject({ method: "GET", url: "/seeds/today" });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("market_unavailable");
    expect((await ctx.db.query("SELECT 1 FROM daily_seeds WHERE date = '2027-02-01'")).rowCount).toBe(0);
    await app.close();
  });
});
