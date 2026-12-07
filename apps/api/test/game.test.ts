import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyAction, botAction, createRun, deriveDailySeed, deriveModifiers, hashHex, needsEntropy, playBotRun, seedRng, summarize, withEntropy, type Action, type RunConfig, type RunSummary } from "@degen/engine";
import { auth, playRanked, setup, signIn, teardown, type TestCtx } from "./helpers.js";
import { awardRunVibe, runVibe, VIBE_RULES } from "../src/services/vibe.js";
import { withTx } from "../src/db/pool.js";

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(() => teardown(ctx));

function botPlay(config: RunConfig, botSeed: string) {
  return playBotRun(createRun(config), botSeed);
}

async function startRun(token: string, payload: object) {
  return ctx.app.inject({ method: "POST", url: "/runs", headers: auth(token), payload });
}

async function submit(token: string, runId: string, actions: Action[], checksum?: string) {
  return ctx.app.inject({ method: "POST", url: `/runs/${runId}/submit`, headers: auth(token), payload: { actions, checksum } });
}

describe("daily Market Seed", () => {
  it("builds today's seed from prices, publishes everything needed to check it, and keeps it stable", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/seeds/today" });
    expect(res.statusCode).toBe(200);
    const seed = res.json();
    expect(seed.date).toBe("2026-12-05");
    expect(seed.snapshot.assets).toHaveLength(7);
    expect(seed.modifiers).toEqual(deriveModifiers(seed.snapshot));
    expect(seed.seed).toBe(deriveDailySeed(seed.date, seed.snapshot, seed.nonce));
    const again = (await ctx.app.inject({ method: "GET", url: "/seeds/2026-12-05" })).json();
    expect(again.seed).toBe(seed.seed);
  });

  it("does not invent past or future seeds on read", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/seeds/2026-12-01" })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: "/seeds/not-a-date" })).statusCode).toBe(400);
  });

  it("admin stats count wallet players and need the admin token", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/admin/stats" })).statusCode).toBe(403);
    const before = (await ctx.app.inject({ method: "GET", url: "/admin/stats", headers: auth("admin-secret") })).json();
    await signIn(ctx);
    const after = await ctx.app.inject({ method: "GET", url: "/admin/stats", headers: auth("admin-secret") });
    expect(after.statusCode).toBe(200);
    expect(after.json().players).toBe(before.players + 1);
    expect(after.json().signedInLast24h).toBe(before.signedInLast24h + 1);
  });

  it("admin routes need the admin token", async () => {
    expect((await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-04" })).statusCode).toBe(403);
    const ok = await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-04", headers: auth("admin-secret") });
    expect(ok.statusCode).toBe(200);
    const future = await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-09", headers: auth("admin-secret") });
    expect(future.statusCode).toBe(400);
  });
});

describe("ranked daily runs", () => {
  it("commits turn by turn, verifies, ranks, awards Degen Points, and allows only one attempt", async () => {
    const { token, address } = await signIn(ctx);
    const started = await startRun(token, { mode: "daily" });
    expect(started.statusCode).toBe(201);
    const run = started.json().run;
    expect(run.config).toMatchObject({ mode: "daily", entropy: "server" });
    expect(run.ranked).toBe(true);
    expect(JSON.stringify(started.json())).not.toContain("secret");

    const play = await playRanked(ctx, token, run, "player-1");
    expect(play.submit!.statusCode).toBe(200);
    const body = play.submit!.json();
    expect(body.run.status).toBe("verified");
    expect(body.summary.checksum).toBe(summarize(play.state).checksum);
    expect(body.vibeAwarded).toBe(runVibe(body.summary));

    const lb = (await ctx.app.inject({ method: "GET", url: "/leaderboard/daily/today" })).json();
    expect(lb.entries[0]).toMatchObject({ rank: 1, address, score: body.summary.score });

    expect((await startRun(token, { mode: "daily" })).statusCode).toBe(409);
    // Re-sending the same finished log is harmless; anything else is refused.
    expect((await submit(token, run.id, play.log)).statusCode).toBe(200);
    expect((await submit(token, run.id, play.log.slice(0, -1))).statusCode).toBe(409);

    // A daily replay stays private until the day is settled.
    const pub = await ctx.app.inject({ method: "GET", url: `/runs/${run.id}` });
    expect(pub.statusCode).toBe(200);
    expect(pub.json().actions).toBeUndefined();
  });

  it("a reload resumes from the last committed turn instead of starting over", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "daily" })).json().run;
    const part = await playRanked(ctx, token, run, "reloader", { stopAfter: 40 });
    expect(part.committed).toBeGreaterThan(5);

    const again = await startRun(token, { mode: "daily" });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ resumed: true, run: { id: run.id } });
    expect(again.json().actions).toEqual(JSON.parse(JSON.stringify(part.log.slice(0, part.committed))));

    // Trying to replay the committed turns differently is refused.
    const fork = await ctx.app.inject({
      method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token),
      payload: { from: 0, actions: [{ type: "pick_bonus", index: 0 }] },
    });
    expect(fork.statusCode).toBe(409);
    expect(fork.json().error).toBe("out_of_sync");

    const done = await playRanked(ctx, token, run, "reloader-2", { resume: again.json().actions });
    expect(done.submit!.statusCode).toBe(200);
  });

  it("a game update mid-run: the run carries on under the new rules when its moves still replay", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free", trader: "whale" })).json().run;
    const part = await playRanked(ctx, token, run, "mid-update", { stopAfter: 30 });
    await ctx.db.query("UPDATE runs SET rules_version = '0.0.0-old' WHERE id = $1", [run.id]);

    const next = await ctx.app.inject({
      method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token),
      payload: { from: part.committed, actions: [...part.log.slice(part.committed), { type: "end_turn" }] },
    });
    expect(next.statusCode).toBe(409);
    expect(next.json()).toMatchObject({ error: "rules_changed", details: { resumable: true } });
    const kept = next.json().details.actions;
    expect(kept).toEqual(JSON.parse(JSON.stringify(part.log.slice(0, part.committed))));

    const done = await playRanked(ctx, token, run, "mid-update-2", { resume: kept });
    expect(done.submit!.statusCode).toBe(200);
  });

  it("a game update mid-run that breaks the run sets it aside without using up a earning slot", async () => {
    const { token } = await signIn(ctx);
    const me = (await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json();
    const run = (await startRun(token, { mode: "free" })).json().run;
    await playRanked(ctx, token, run, "broken-by-update", { stopAfter: 20 });
    // Under the "new rules" the committed moves no longer replay.
    await ctx.db.query(
      `UPDATE runs SET rules_version = '0.0.0-old', actions = '[{"type":"pick_bonus","index":99}]'::jsonb WHERE id = $1`, [run.id]);
    const next = await ctx.app.inject({
      method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token), payload: { from: 1, actions: [{ type: "end_turn" }] },
    });
    expect(next.statusCode).toBe(409);
    expect(next.json()).toMatchObject({ error: "rules_changed", details: { resumable: false } });
    const row = (await ctx.db.query("SELECT status, reject_reason FROM runs WHERE id = $1", [run.id])).rows[0];
    expect(row).toEqual({ status: "abandoned", reject_reason: "rules_changed" });

    // Five more ranked runs today all still earn: the broken one didn't take a slot.
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await startRun(token, { mode: "free" })).json().run.id);
    const fifth = await withTx(ctx.db, (c) => awardRunVibe(c, me.playerId, ids[4]!, fake({ floorsCleared: 10 }), ctx.clock.now));
    expect(fifth).toBe(VIBE_RULES.base);
  });

  it("a Daily Run broken by a game update starts fresh instead of being lost for the day", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "daily" })).json().run;
    await ctx.db.query(
      `UPDATE runs SET rules_version = '0.0.0-old', actions = '[{"type":"pick_bonus","index":99}]'::jsonb WHERE id = $1`, [run.id]);
    const again = await startRun(token, { mode: "daily" });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toMatchObject({ resumed: false, run: { id: run.id, status: "active" }, actions: [] });
    const done = await playRanked(ctx, token, again.json().run, "daily-after-update");
    expect(done.submit!.statusCode).toBe(200);
  });

  it("a log copied from another player on the same daily doesn't verify", async () => {
    const a = await signIn(ctx);
    const b = await signIn(ctx);
    const runA = (await startRun(a.token, { mode: "daily" })).json().run;
    const runB = (await startRun(b.token, { mode: "daily" })).json().run;
    expect(runB.config.seed).toBe(runA.config.seed); // same dungeon...
    const playA = await playRanked(ctx, a.token, runA, "leader");
    expect(playA.submit!.statusCode).toBe(200);
    const stolen = await submit(b.token, runB.id, playA.log); // ...but A's moves are bound to A's run
    expect(stolen.statusCode).toBe(422);
    expect(stolen.json().error).toBe("replay_rejected");
  });

  it("the client can't supply its own entropy or skip a commit", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free" })).json().run;
    const state = createRun(run.config);
    const commit = (from: number, actions: Action[]) =>
      ctx.app.inject({ method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token), payload: { from, actions } });

    const node = Object.values(state.map.nodes).find((n) => n.floor === 1)!.id;
    const forged = await commit(0, [{ type: "pick_bonus", index: 0 }, withEntropy({ type: "choose_node", nodeId: node }, hashHex("mine"))]);
    expect(forged.statusCode).toBe(422);
    const midBatch = await commit(0, [{ type: "pick_bonus", index: 0 }, { type: "choose_node", nodeId: node }, { type: "end_turn" }]);
    expect(midBatch.statusCode).toBe(422);
    // Refused batches don't burn the run.
    const ok = await commit(0, [{ type: "pick_bonus", index: 0 }, { type: "choose_node", nodeId: node }]);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ committed: 2, entropy: expect.stringMatching(/^[0-9a-f]{32}$/) });

    // Submitting a log with a move that was never committed is final.
    const log: Action[] = [{ type: "pick_bonus", index: 0 }, withEntropy({ type: "choose_node", nodeId: node }, ok.json().entropy), { type: "end_turn", entropy: hashHex("guess") }];
    const res = await submit(token, run.id, log);
    expect(res.statusCode).toBe(422);
    expect((await commit(2, [{ type: "end_turn" }])).statusCode).toBe(409);
  });

  it("rejects a run whose client checksum disagrees with the server", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free", seed: "liar" })).json().run;
    const { actions } = botPlay(run.config, "liar");
    expect((await submit(token, run.id, actions, "0".repeat(32))).statusCode).toBe(422);
    expect((await submit(token, run.id, actions)).statusCode).toBe(409);
  });

  it("refuses an unfinished run without burning it", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free" })).json().run;
    const part = await playRanked(ctx, token, run, "slow", { stopAfter: 30 });
    const early = await submit(token, run.id, part.log.slice(0, part.committed));
    expect(early.statusCode).toBe(400);
    const done = await playRanked(ctx, token, run, "slow-2", { resume: part.log.slice(0, part.committed) });
    expect(done.submit!.statusCode).toBe(200);
  });

  it("only lets the owner commit or submit", async () => {
    const a = await signIn(ctx);
    const b = await signIn(ctx);
    const run = (await startRun(a.token, { mode: "free", seed: "owned" })).json().run;
    const { actions } = botPlay(run.config, "x");
    expect((await submit(b.token, run.id, actions)).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/actions`, headers: auth(b.token), payload: { from: 0, actions: [{ type: "pick_bonus", index: 0 }] } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: `/runs/${run.id}`, headers: auth(b.token) })).statusCode).toBe(404);
  });

  it("validates the action payload shape", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free" })).json().run;
    const res = await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token), payload: { actions: [{ type: "win_game" }] } });
    expect(res.statusCode).toBe(400);
  });
});

describe("practice runs", () => {
  it("custom seeds and past days are practice: replayed at the end, no Degen Points", async () => {
    const { token } = await signIn(ctx);
    const res = await startRun(token, { mode: "free", date: "2026-12-04" });
    expect(res.statusCode).toBe(201);
    const past = (await ctx.app.inject({ method: "GET", url: "/seeds/2026-12-04" })).json();
    expect(res.json().run).toMatchObject({ ranked: false, config: { mode: "free", seed: past.seed, modifiers: past.modifiers, entropy: "seed" } });
    expect((await startRun(token, { mode: "daily", seed: "nope" })).statusCode).toBe(400);

    const practice = (await startRun(token, { mode: "free", seed: "my-solved-seed" })).json().run;
    expect(practice.ranked).toBe(false);
    const { actions } = botPlay(practice.config, "p");
    const done = await submit(token, practice.id, actions);
    expect(done.statusCode).toBe(200);
    expect(done.json().vibeAwarded).toBe(0);
    // Practice runs aren't committed turn by turn.
    expect((await ctx.app.inject({ method: "POST", url: `/runs/${practice.id}/actions`, headers: auth(token), payload: { from: 0, actions: [actions[0]] } })).statusCode).toBe(409);
  });

  it("starting a new Free Run abandons the previous one", async () => {
    const { token } = await signIn(ctx);
    const first = (await startRun(token, { mode: "free" })).json().run;
    await startRun(token, { mode: "free" });
    const row = await ctx.db.query("SELECT status FROM runs WHERE id = $1", [first.id]);
    expect(row.rows[0].status).toBe("abandoned");
  });
});

const fake = (over: Partial<RunSummary> & { bosses?: number }): RunSummary =>
  ({ status: "gameover", act: 1, floor: 1, floorsCleared: 0, capital: 0, score: 0, actions: 1, checksum: "x", breakdown: {} as never,
     stats: { bossesKilled: over.bosses ?? 0 } as never, ...over }) as RunSummary;

describe("Degen Points rules", () => {

  it("pays nothing for a run that dies early, and pays for bosses and wins", () => {
    expect(runVibe(fake({ floorsCleared: 1 }))).toBe(0);
    expect(runVibe(fake({ floorsCleared: 6 }))).toBe(VIBE_RULES.base);
    expect(runVibe(fake({ floorsCleared: 15, status: "victory", bosses: 1 }))).toBe(VIBE_RULES.base + VIBE_RULES.perActCleared + VIBE_RULES.winBonus);
  });

  it("caps run Degen Points at 5 runs per day, even when submitted in parallel", async () => {
    const { token } = await signIn(ctx);
    const me = (await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json();
    const runIds: string[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await ctx.db.query(
        `INSERT INTO runs (player_id, mode, config, rules_version) VALUES ($1, 'free', '{}', 'x') RETURNING id`, [me.playerId]);
      runIds.push(r.rows[0].id);
    }
    const awarded = await Promise.all(
      runIds.map((id) => withTx(ctx.db, (c) => awardRunVibe(c, me.playerId, id, fake({ floorsCleared: 10 }), ctx.clock.now))),
    );
    expect(awarded.filter((n) => n > 0)).toHaveLength(VIBE_RULES.runsPerDay);
    const vibe = (await ctx.app.inject({ method: "GET", url: "/me/vibe", headers: auth(token) })).json();
    expect(vibe.balance).toBe(VIBE_RULES.runsPerDay * VIBE_RULES.base);
  });
});

async function committedCount(runId: string): Promise<number> {
  const r = await ctx.db.query("SELECT COALESCE(jsonb_array_length(actions), 0)::int AS n FROM runs WHERE id = $1", [runId]);
  return r.rows[0].n as number;
}

describe("traders and acts", () => {
  it("lets Free Runs pick a trader, keeps Daily Runs on The Bull, and plays three acts", async () => {
    const { token } = await signIn(ctx);
    const free = await startRun(token, { mode: "free", trader: "whale" });
    expect(free.statusCode).toBe(201);
    expect(free.json().run.config).toMatchObject({ trader: "whale", ascension: 0, acts: 3 });
    expect((await startRun(token, { mode: "free", trader: "nobody" })).statusCode).toBe(400);
    expect((await startRun(token, { mode: "daily", trader: "degen" })).statusCode).toBe(400);
    const rules = (await ctx.app.inject({ method: "GET", url: "/rules" })).json();
    expect(rules.acts).toBe(3);
  });

  it("seals gamble cards: a Degen's coin flips are committed and get server entropy, and the run verifies", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free", trader: "degen" })).json().run;
    const play = await playRanked(ctx, token, run, "degen-gambler");
    const flips = play.log.filter((a) => a.type === "play_card" && "entropy" in a && a.entropy);
    expect(flips.length).toBeGreaterThan(0);
    expect(play.submit!.statusCode).toBe(200);
  });

  it("refuses a gamble card that skips the commit", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free", trader: "degen" })).json().run;
    const state = createRun(run.config);
    const log: Action[] = [];
    const rng = seedRng("degen-cheat", "bot");
    for (;;) {
      expect(state.phase).not.toBe("gameover");
      let a = botAction(state, rng);
      if (needsEntropy(state, a)) {
        if (a.type === "play_card") {
          // A cheating client flips locally instead of committing, then submits.
          log.push(withEntropy(a, "f".repeat(32)));
          break;
        }
        const from = await committedCount(run.id);
        const res = await ctx.app.inject({
          method: "POST", url: `/runs/${run.id}/actions`, headers: auth(token),
          payload: { from, actions: [...log.slice(from), a] },
        });
        expect(res.statusCode).toBe(200);
        a = withEntropy(a, res.json().entropy);
      }
      applyAction(state, a);
      log.push(a);
    }
    const res = await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token), payload: { actions: log } });
    expect(res.statusCode).toBe(422);
    expect(res.json().message).toMatch(/never committed/);
  });

  it("unlocks ranked Ascension one level per ranked win; practice runs can pick any level", async () => {
    const { token } = await signIn(ctx);
    const me = (await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json();
    expect(me.ascensionUnlocked).toBe(0);
    const locked = await startRun(token, { mode: "free", ascension: 1 });
    expect(locked.statusCode).toBe(403);
    expect(locked.json().error).toBe("ascension_locked");
    // A custom seed is practice (no Degen Points), so any level is fine.
    expect((await startRun(token, { mode: "free", seed: "practice", ascension: 15 })).statusCode).toBe(201);
    // A practice win unlocks nothing; a ranked win at A0 opens A1, and only A1.
    const win = (asc: number, entropy: string) =>
      ctx.db.query(
        `INSERT INTO runs (player_id, mode, config, rules_version, status, outcome) VALUES ($1, 'free', $2, 'x', 'verified', 'victory')`,
        [me.playerId, JSON.stringify({ ascension: asc, entropy })],
      );
    await win(9, "seed");
    expect((await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json().ascensionUnlocked).toBe(0);
    await win(0, "server");
    expect((await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json().ascensionUnlocked).toBe(1);
    expect((await startRun(token, { mode: "free", ascension: 1 })).statusCode).toBe(201);
    expect((await startRun(token, { mode: "free", ascension: 2 })).statusCode).toBe(403);
  });

  it("counts every ranked run started today toward the Degen Points daily run cap, finished or not", async () => {
    const { token } = await signIn(ctx);
    const me = (await ctx.app.inject({ method: "GET", url: "/me", headers: auth(token) })).json();
    // Re-roll six Free Runs (each start abandons the last), then finish the seventh.
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      ctx.clock.now = new Date(ctx.clock.now.getTime() + 1000); // runs start at the app clock's time
      ids.push((await startRun(token, { mode: "free" })).json().run.id);
    }
    const late = await withTx(ctx.db, (c) => awardRunVibe(c, me.playerId, ids[6]!, fake({ floorsCleared: 10 }), ctx.clock.now));
    expect(late).toBe(0);
    const early = await withTx(ctx.db, (c) => awardRunVibe(c, me.playerId, ids[0]!, fake({ floorsCleared: 10 }), ctx.clock.now));
    expect(early).toBe(VIBE_RULES.base);
  });

  it("pays +10 Degen Points per Ascension level on a win", () => {
    const win = { floorsCleared: 45, status: "victory", stats: { bossesKilled: 3 } } as unknown as RunSummary;
    expect(runVibe(win, 5) - runVibe(win, 0)).toBe(50);
  });
});

describe("daily settlement", () => {
  it("refuses to settle a day that isn't over, skips token runs, and is idempotent", async () => {
    const admin = auth("admin-secret");
    expect((await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-05/settle", headers: admin })).statusCode).toBe(409);

    // A field of 12 players on 2026-12-04 (seeded earlier), scores 1200 down to 100.
    const players: number[] = [];
    for (let i = 0; i < 12; i++) {
      const p = await ctx.db.query(`INSERT INTO players (address) VALUES ($1) RETURNING id`, [`0x${(i + 1).toString(16).padStart(40, "a")}`]);
      players.push(p.rows[0].id);
      await ctx.db.query(
        `INSERT INTO runs (player_id, mode, daily_date, config, rules_version, status, score, floors_cleared, submitted_at)
         VALUES ($1, 'daily', '2026-12-04', '{}', 'x', 'verified', $2, $3, $4)`,
        [p.rows[0].id, 1200 - i * 100, i === 1 ? 2 : 10, new Date("2026-12-04T10:00:00Z")],
      );
    }
    const first = await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-04/settle", headers: admin });
    expect(first.statusCode).toBe(200);
    const awards = first.json().awards;
    // #1 of 12 gets the first prize; #2 only cleared 2 floors so gets nothing.
    expect(awards[0]).toMatchObject({ playerId: players[0], rank: 1, amount: VIBE_RULES.daily.first });
    expect(awards.find((a: { playerId: number }) => a.playerId === players[1])).toBeUndefined();
    const second = (await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-04/settle", headers: admin })).json();
    expect(second.alreadySettled).toBe(true);
    const sum = await ctx.db.query("SELECT sum(amount)::int AS n FROM vibe_ledger WHERE player_id = $1", [players[0]]);
    expect(sum.rows[0].n).toBe(VIBE_RULES.daily.first);
  });

  it("a small field doesn't pay the first prize", async () => {
    const admin = auth("admin-secret");
    ctx.clock.now = new Date("2026-12-06T00:05:00Z");
    const lb = (await ctx.app.inject({ method: "GET", url: "/leaderboard/daily/2026-12-05" })).json();
    expect(lb.total).toBeLessThan(VIBE_RULES.daily.minPlayersForFirst);
    const res = (await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-05/settle", headers: admin })).json();
    for (const a of res.awards) expect(a.amount).toBeLessThan(VIBE_RULES.daily.first);
    // Now settled, the day's replays are public.
    const id = lb.entries[0].runId;
    expect((await ctx.app.inject({ method: "GET", url: `/runs/${id}` })).json().actions.length).toBeGreaterThan(0);
  });
});
