import { describe, expect, it } from "vitest";
import {
  applyAction,
  availableNodes,
  createRun,
  playBotRun,
  replayRun,
  step,
  summarize,
  type Action,
} from "../src/index.js";
import { config } from "./helpers.js";

describe("run flow", () => {
  it("starts on the bonus screen with the Bull's deck and relic", () => {
    const run = createRun(config());
    expect(run.phase).toBe("bonus");
    expect(run.capital).toBe(80);
    expect(run.deck.map((c) => c.id).sort()).toEqual(
      ["hedge", "hedge", "hedge", "hedge", "market_order", "market_order", "market_order", "golden_cross", "open_long", "take_profit"].sort(),
    );
    expect(run.relics).toEqual(["lucky_horn"]);
  });

  it("applies the starting bonus and lets you enter floor 1", () => {
    const run = step(createRun(config()), { type: "pick_bonus", index: 0 });
    expect(run.maxCapital).toBe(95);
    expect(run.phase).toBe("map");
    const next = step(run, { type: "choose_node", nodeId: availableNodes(run)[0]! });
    expect(next.phase).toBe("combat");
    expect(next.combat!.hand).toHaveLength(5);
    expect(next.combat!.hype).toBe(3);
  });

  it("rejects actions for the wrong phase and unreachable nodes", () => {
    const run = createRun(config());
    expect(() => step(run, { type: "end_turn" })).toThrow(/pick_bonus/);
    const onMap = step(run, { type: "pick_bonus", index: 1 });
    expect(() => step(onMap, { type: "choose_node", nodeId: "1-15-0" })).toThrow(/Can't move/);
  });

  it("step never mutates its input", () => {
    const run = createRun(config());
    const snapshot = JSON.stringify(run);
    step(run, { type: "pick_bonus", index: 0 });
    expect(JSON.stringify(run)).toBe(snapshot);
  });

  it("gives every player the same map and first fight for a seed (daily fairness)", () => {
    const a = step(step(createRun(config({ seed: "daily" })), { type: "pick_bonus", index: 0 }), { type: "choose_node", nodeId: "1-1-0" });
    const b = step(step(createRun(config({ seed: "daily" })), { type: "pick_bonus", index: 2 }), { type: "choose_node", nodeId: "1-1-0" });
    expect(a.map).toEqual(b.map);
    expect(a.combat!.enemies).toEqual(b.combat!.enemies);
  });
});

describe("replay", () => {
  const seeds = Array.from({ length: 25 }, (_, i) => `replay-${i}`);

  it("reproduces bot runs exactly (same seed + actions = same result)", () => {
    for (const seed of seeds) {
      const cfg = config({ seed, modifiers: { volatility: "wild", sectorsUp: ["tech"], sectorsDown: ["crypto"], bigMover: { symbol: "NVDA", changePct: 9 }, cryptoDown: true } });
      const { actions, state } = playBotRun(createRun(cfg), `bot-${seed}`);
      expect(["victory", "gameover"]).toContain(state.phase);
      const r = replayRun(cfg, actions);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.summary).toEqual(summarize(state));
        expect(r.summary.score).toBeGreaterThanOrEqual(0);
      }
    }
  }, 20_000); // 25 full bot runs: ~5s on a CI runner, over the 5s default

  it("survives a JSON round trip of the action log", () => {
    const cfg = config({ seed: "json" });
    const { actions, state } = playBotRun(createRun(cfg), "bot");
    const r = replayRun(cfg, JSON.parse(JSON.stringify(actions)) as Action[]);
    expect(r.ok && r.summary.checksum).toBe(summarize(state).checksum);
  });

  it("rejects a tampered log and says where", () => {
    const cfg = config({ seed: "tamper" });
    const { actions } = playBotRun(createRun(cfg), "bot");
    const i = actions.findIndex((a) => a.type === "play_card");
    const forged = [...actions];
    forged.splice(i, 0, { type: "play_card", uid: 9999 });
    const r = replayRun(cfg, forged);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.actionIndex).toBe(i);
  });

  it("gives a different result on a different seed", () => {
    const { actions } = playBotRun(createRun(config({ seed: "one" })), "bot");
    const r = replayRun(config({ seed: "two" }), actions);
    expect(r.ok ? r.summary.checksum : "failed").not.toBe(summarize(playBotRun(createRun(config({ seed: "one" })), "bot").state).checksum);
  });

  it("refuses absurdly long logs", () => {
    const r = replayRun(config(), new Array(30).fill({ type: "end_turn" }), 10);
    expect(r.ok).toBe(false);
  });
});

describe("rest, shop and events", () => {
  it("rest heals 35% or upgrades a card", () => {
    const run = createRun(config());
    applyAction(run, { type: "pick_bonus", index: 2 });
    run.phase = "rest";
    run.capital = 20;
    const healed = step(run, { type: "rest_heal" });
    expect(healed.capital).toBe(48);
    const upgraded = step(run, { type: "rest_upgrade", uid: 1 });
    expect(upgraded.deck[0]!.upgraded).toBe(true);
    expect(() => step(upgraded, { type: "rest_upgrade", uid: 1 })).toThrow();
  });
});
