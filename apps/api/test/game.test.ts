import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRun, deriveDailySeed, deriveModifiers, playBotRun, type Action, type RunConfig } from "@degen/engine";
import { auth, setup, signIn, teardown, type TestCtx } from "./helpers.js";
import { VIBE_RULES } from "../src/services/vibe.js";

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

  it("admin routes need the admin token", async () => {
    expect((await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-04" })).statusCode).toBe(403);
    const ok = await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-04", headers: auth("admin-secret") });
    expect(ok.statusCode).toBe(200);
    const future = await ctx.app.inject({ method: "POST", url: "/admin/seeds/2026-12-09", headers: auth("admin-secret") });
    expect(future.statusCode).toBe(400);
  });
});

describe("daily runs, replay verification and the leaderboard", () => {
  it("verifies a real run, ranks it, awards VIBE, and allows only one ranked attempt", async () => {
    const { token, address } = await signIn(ctx);
    const started = await startRun(token, { mode: "daily" });
    expect(started.statusCode).toBe(201);
    const run = started.json().run;
    expect(run.config.mode).toBe("daily");

    // Reloading before submitting resumes the same run.
    const resumed = await startRun(token, { mode: "daily" });
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json().run.id).toBe(run.id);

    const { actions, state } = botPlay(run.config, "player-1");
    const res = await submit(token, run.id, actions);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.run.status).toBe("verified");
    expect(body.summary.status).toBe(state.phase === "victory" ? "victory" : "gameover");
    expect(body.vibeAwarded).toBe(body.summary.act * VIBE_RULES.perActReached + (body.summary.status === "victory" ? 20 : 0));

    const lb = (await ctx.app.inject({ method: "GET", url: "/leaderboard/daily/today" })).json();
    expect(lb.entries[0]).toMatchObject({ rank: 1, address, score: body.summary.score });

    expect((await startRun(token, { mode: "daily" })).statusCode).toBe(409);
    expect((await submit(token, run.id, actions)).statusCode).toBe(409);

    // Verified runs are public replays.
    const pub = await ctx.app.inject({ method: "GET", url: `/runs/${run.id}` });
    expect(pub.statusCode).toBe(200);
    expect(pub.json().actions).toHaveLength(actions.length);
  });

  it("rejects a tampered action log for good", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "daily" })).json().run;
    const { actions } = botPlay(run.config, "cheater");
    const forged = [...actions];
    forged.splice(5, 0, { type: "play_card", uid: 424242 });
    const res = await submit(token, run.id, forged);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("replay_rejected");
    expect((await submit(token, run.id, actions)).statusCode).toBe(409);
    const lb = (await ctx.app.inject({ method: "GET", url: "/leaderboard/daily/2026-12-05" })).json();
    expect(lb.total).toBe(1);
  });

  it("rejects a run whose client checksum disagrees with the server", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "daily" })).json().run;
    const { actions } = botPlay(run.config, "liar");
    expect((await submit(token, run.id, actions, "0".repeat(32))).statusCode).toBe(422);
  });

  it("refuses an unfinished run without burning it", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "daily" })).json().run;
    const { actions } = botPlay(run.config, "slow");
    const partial = await submit(token, run.id, actions.slice(0, 3));
    expect(partial.statusCode).toBe(400);
    expect((await submit(token, run.id, actions)).statusCode).toBe(200);
  });

  it("only lets the owner submit", async () => {
    const a = await signIn(ctx);
    const b = await signIn(ctx);
    const run = (await startRun(a.token, { mode: "free", seed: "owned" })).json().run;
    const { actions } = botPlay(run.config, "x");
    expect((await submit(b.token, run.id, actions)).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: `/runs/${run.id}`, headers: auth(b.token) })).statusCode).toBe(404);
  });

  it("validates the action payload shape", async () => {
    const { token } = await signIn(ctx);
    const run = (await startRun(token, { mode: "free" })).json().run;
    const res = await ctx.app.inject({ method: "POST", url: `/runs/${run.id}/submit`, headers: auth(token), payload: { actions: [{ type: "win_game" }] } });
    expect(res.statusCode).toBe(400);
  });
});

describe("free runs and VIBE", () => {
  it("caps run VIBE at 5 runs per day", async () => {
    const { token } = await signIn(ctx);
    let earned = 0;
    for (let i = 0; i < 6; i++) {
      const run = (await startRun(token, { mode: "free", seed: `cap-${i}` })).json().run;
      const { actions } = botPlay(run.config, `cap-${i}`);
      const res = await submit(token, run.id, actions);
      expect(res.statusCode).toBe(200);
      if (i === 5) expect(res.json().vibeAwarded).toBe(0);
      earned += res.json().vibeAwarded;
    }
    const me = (await ctx.app.inject({ method: "GET", url: "/me/vibe", headers: auth(token) })).json();
    expect(me.balance).toBe(earned);
    expect(me.history).toHaveLength(5);
  });

  it("replays a past day's seed as an unranked Free Run", async () => {
    const { token } = await signIn(ctx);
    const res = await startRun(token, { mode: "free", date: "2026-12-04" });
    expect(res.statusCode).toBe(201);
    const past = (await ctx.app.inject({ method: "GET", url: "/seeds/2026-12-04" })).json();
    expect(res.json().run.config).toMatchObject({ mode: "free", seed: past.seed, modifiers: past.modifiers });
    expect((await startRun(token, { mode: "daily", seed: "nope" })).statusCode).toBe(400);
  });
});

describe("daily settlement", () => {
  it("refuses to settle a day that isn't over, then pays #1 and is idempotent", async () => {
    const admin = auth("admin-secret");
    expect((await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-05/settle", headers: admin })).statusCode).toBe(409);

    const lb = (await ctx.app.inject({ method: "GET", url: "/leaderboard/daily/2026-12-05" })).json();
    const winner = lb.entries[0].address;
    ctx.clock.now = new Date("2026-12-06T00:05:00Z");
    const first = await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-05/settle", headers: admin });
    expect(first.statusCode).toBe(200);
    expect(first.json().awards[0]).toMatchObject({ rank: 1, amount: VIBE_RULES.daily.first });
    const second = (await ctx.app.inject({ method: "POST", url: "/admin/daily/2026-12-05/settle", headers: admin })).json();
    expect(second.alreadySettled).toBe(true);

    const bal = await ctx.db.query(
      "SELECT sum(amount)::int AS n FROM vibe_ledger l JOIN players p ON p.id = l.player_id WHERE p.address = $1 AND reason = 'daily_rank'",
      [winner],
    );
    expect(bal.rows[0].n).toBe(VIBE_RULES.daily.first);
  });
});
