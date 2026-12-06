import { describe, expect, it } from "vitest";
import {
  applyAction,
  EngineError,
  HIDDEN_MOVE,
  isGambleCard,
  needsEntropy,
  step,
  withEntropy,
  type Action,
  type RunState,
} from "../src/index.js";
import { fightWith, uidOf } from "./helpers.js";

const ent = (c: string) => c.repeat(32);

/** The same fight, but as a sealed (ranked) run from here on. */
function sealed(run: RunState): RunState {
  run.config = { ...run.config, entropy: "server" };
  return run;
}

describe("Phase 3 loophole fixes", () => {
  it("gamble cards need server entropy in ranked runs, so a flip can't be previewed and taken back", () => {
    expect(isGambleCard("coin_flip", false)).toBe(true);
    expect(isGambleCard("double_or_nothing", false)).toBe(true);
    expect(isGambleCard("hedge", false)).toBe(false);

    const run = sealed(fightWith({ hand: ["coin_flip", "hedge"] }));
    const flip: Action = { type: "play_card", uid: uidOf(run, "coin_flip"), target: 1 };
    expect(needsEntropy(run, flip)).toBe(true);
    expect(needsEntropy(run, { type: "play_card", uid: uidOf(run, "hedge") })).toBe(false);
    expect(() => step(run, flip)).toThrow(EngineError);

    // The flip follows the server's value: across values both sides come up.
    const outcomes = new Set<number>();
    for (const c of "0123456789abcdef") outcomes.add(step(run, withEntropy(flip, ent(c))).combat!.enemies[0]!.hp);
    expect(outcomes.size).toBe(2);
  });

  it("Lucky Dice re-rolls need entropy and can't target a hidden intent", () => {
    const run = sealed(
      fightWith({
        hand: [],
        enemies: [
          { defId: "bear_cub" },
          { defId: "front_runner", hp: 46, maxHp: 46, intent: { move: HIDDEN_MOVE } },
        ],
      }),
    );
    run.combat!.rerollAvailable = true;
    expect(needsEntropy(run, { type: "reroll_intent", target: 1 })).toBe(true);
    expect(() => step(run, { type: "reroll_intent", target: 1 })).toThrow(/needs entropy/);
    expect(() => step(run, { type: "reroll_intent", target: 2, entropy: ent("a") })).toThrow(/can't see/);
    expect(() => step(run, { type: "reroll_intent", target: 1, entropy: ent("a") })).not.toThrow();
  });

  it("hidden intents are not in the game state; the move is rolled when the enemy acts", () => {
    const run = fightWith({ hand: [], enemies: [{ defId: "front_runner", hp: 46, maxHp: 46, intent: { move: HIDDEN_MOVE } }] });
    const before = run.capital;
    applyAction(run, { type: "end_turn" });
    // It acted (every Front-Runner move attacks) and shows nothing for next turn.
    expect(run.capital).toBeLessThan(before);
    expect(run.combat!.enemies[0]!.intent).toEqual({ move: HIDDEN_MOVE });
  });

  it("hidden enemies have no fixed cycle to learn", () => {
    const moves = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const run = fightWith({ hand: [], cfg: { seed: `hide-${i}` }, enemies: [{ defId: "front_runner", hp: 46, maxHp: 46, intent: { move: HIDDEN_MOVE } }] });
      const before = run.capital;
      applyAction(run, { type: "end_turn" });
      moves.add(before - run.capital);
    }
    expect(moves.size).toBeGreaterThan(1);
  });

  it("the Dark Pool Scanner shows the hidden move a turn ahead", () => {
    const run = fightWith({ hand: [], enemies: [{ defId: "front_runner", hp: 46, maxHp: 46, intent: { move: HIDDEN_MOVE } }] });
    run.relics.push("dark_pool_scanner");
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.enemies[0]!.intent.move).not.toBe(HIDDEN_MOVE);
    expect(run.combat!.enemies[0]!.intent.attack).toBeTruthy();
  });

  it("a Black Swan's flip uses the end-of-turn entropy, not randomness the client already holds", () => {
    const results = new Set<string>();
    for (const c of "0123456789abcdef") {
      const run = sealed(
        fightWith({ hand: ["open_long"], enemies: [{ defId: "black_swan", hp: 380, maxHp: 380, intent: { move: "swan_event", swan: true } }] }),
      );
      applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
      applyAction(run, { type: "end_turn", entropy: ent(c) });
      results.add(run.combat!.positions.length === 0 ? "wiped" : "doubled");
    }
    expect(results).toEqual(new Set(["wiped", "doubled"]));
  });

  it("an enemy summoned this turn waits until next turn to act", () => {
    const run = fightWith({
      hand: [],
      enemies: [{ defId: "wash_trader", hp: 250, maxHp: 250, intent: { move: "fake_volume", summon: "shill_bot" } }],
    });
    run.combat!.hedge = 0;
    const before = run.capital;
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.enemies.filter((e) => e.alive)).toHaveLength(2);
    // Fake Volume itself doesn't attack, and the new Shill Bot hasn't had a turn yet.
    expect(run.capital).toBe(before);
    // ...and it opens with the first move of its pattern (none skipped).
    const bot = run.combat!.enemies[1]!;
    expect(bot.patternIndex).toBe(1);
    expect(bot.intent.move).toBe("shill");
  });
});
