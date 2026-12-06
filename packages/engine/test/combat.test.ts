import { describe, expect, it } from "vitest";
import { applyAction, EngineError, step } from "../src/index.js";
import { fightWith, uidOf } from "./helpers.js";

describe("combat: the design doc's worked example (Bull vs Bear Cub)", () => {
  it("plays out turn by turn with the documented numbers", () => {
    // Turn 1: Leverage 1x. Open Long (Long 4), Hedge, Hedge (10 Hedge). Enemy attacks 8: all blocked.
    const run = fightWith({ hand: ["open_long", "hedge", "hedge", "market_order", "market_order"] });
    const c = () => run.combat!;
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "hedge") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "hedge") });
    expect(c().hedge).toBe(10);
    expect(c().positions).toMatchObject([{ kind: "long", value: 4 }]);
    applyAction(run, { type: "end_turn" });
    expect(run.capital).toBe(70);

    // Turn 2: Long grew to 8. Enemy intends Maul 10. Leverage 2x, Take Profit = 16, Market Order = 12, Hedge 5.
    expect(c().positions[0]!.value).toBe(8);
    expect(c().enemies[0]!.intent).toMatchObject({ move: "maul", attack: { damage: 10 } });
    c().hand = [];
    const tp = run.deck.length + 1;
    run.deck.push({ uid: tp, id: "take_profit", upgraded: false }, { uid: tp + 1, id: "market_order", upgraded: false }, { uid: tp + 2, id: "hedge", upgraded: false });
    c().hand = [tp, tp + 1, tp + 2];
    applyAction(run, { type: "shift_leverage", dir: "up" });
    applyAction(run, { type: "play_card", uid: tp });
    applyAction(run, { type: "play_card", uid: tp + 1 });
    applyAction(run, { type: "play_card", uid: tp + 2 });
    expect(c().enemies[0]!.hp).toBe(12);
    applyAction(run, { type: "end_turn" });
    // 10 x2 = 20, minus 5 Hedge = 15. Capital 70 -> 55.
    expect(run.capital).toBe(55);

    // Turn 3: still 2x. Market Order hits for 12 and the Bear Cub (12 left) dies before it acts.
    expect(c().enemies[0]!.intent.liquidate).toBe(true);
    const mo = run.deck.length + 1;
    run.deck.push({ uid: mo, id: "market_order", upgraded: false }, { uid: mo + 1, id: "market_order", upgraded: false });
    c().hand = [mo, mo + 1];
    applyAction(run, { type: "play_card", uid: mo });
    expect(run.phase).toBe("reward");
    expect(run.combat).toBeNull();
    expect(run.stats.leverageFinishes).toBe(1);
    expect(run.reward!.cardChoices).toHaveLength(3);
  });
});

describe("combat rules", () => {
  it("moves leverage once per turn and multiplies damage dealt", () => {
    const run = fightWith({ hand: ["market_order"] });
    applyAction(run, { type: "shift_leverage", dir: "up" });
    expect(() => step(run, { type: "shift_leverage", dir: "up" })).toThrow(EngineError);
    applyAction(run, { type: "play_card", uid: uidOf(run, "market_order") });
    expect(run.combat!.enemies[0]!.hp).toBe(28);
    expect(() => step(run, { type: "shift_leverage", dir: "down" })).toThrow(/already/);
  });

  it("can't go below 1x or above 5x", () => {
    const run = fightWith({ hand: [] });
    expect(() => step(run, { type: "shift_leverage", dir: "down" })).toThrow(EngineError);
    run.combat!.leverageIndex = 3;
    expect(() => step(run, { type: "shift_leverage", dir: "up" })).toThrow(EngineError);
  });

  it("multiplies damage taken before Hedge", () => {
    const run = fightWith({ hand: ["hedge"] });
    run.combat!.leverageIndex = 2; // 3x
    applyAction(run, { type: "play_card", uid: uidOf(run, "hedge") });
    applyAction(run, { type: "end_turn" });
    expect(run.capital).toBe(70 - (8 * 3 - 5));
  });

  it("caps hits at 15 with Stop Loss at 3x", () => {
    const run = fightWith({ hand: [], enemies: [{ intent: { move: "x", attack: { damage: 12, times: 1 } } }] });
    run.relics.push("stop_loss");
    run.combat!.leverageIndex = 2;
    applyAction(run, { type: "end_turn" });
    expect(run.capital).toBe(55);
  });

  it("Liquidate wipes positions unless Hedge covers their value", () => {
    const liquidate = { move: "liquidate", liquidate: true, attack: { damage: 6, times: 1 } };
    const wiped = fightWith({ hand: ["open_long"], enemies: [{ intent: liquidate }] });
    applyAction(wiped, { type: "play_card", uid: uidOf(wiped, "open_long") });
    applyAction(wiped, { type: "end_turn" });
    expect(wiped.combat!.positions).toHaveLength(0);

    const covered = fightWith({ hand: ["open_long", "hedge"], enemies: [{ intent: liquidate }] });
    applyAction(covered, { type: "play_card", uid: uidOf(covered, "open_long") });
    applyAction(covered, { type: "play_card", uid: uidOf(covered, "hedge") });
    applyAction(covered, { type: "end_turn" });
    expect(covered.combat!.positions).toHaveLength(1);
  });

  it("Diamond Hands protects positions from Liquidate", () => {
    const run = fightWith({ hand: ["open_long", "diamond_hands"], enemies: [{ intent: { move: "liquidate", liquidate: true } }] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "diamond_hands") });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.positions).toHaveLength(1);
  });

  it("Shorts grow by 3 each time you take damage and each turn (Big Short)", () => {
    const run = fightWith({ hand: ["big_short"], enemies: [{ intent: { move: "x", attack: { damage: 3, times: 2 } } }] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "big_short") });
    applyAction(run, { type: "end_turn" });
    // 2 hits (+3 each) then +3 at the start of the turn.
    expect(run.combat!.positions[0]!.value).toBe(9);
  });

  it("Lucky Horn doubles the first Long of each fight", () => {
    const run = fightWith({ hand: ["open_long", "open_long"], keepRelics: true });
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long", 0) });
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long", 0) });
    expect(run.combat!.positions.map((p) => p.value)).toEqual([8, 4]);
  });

  it("holds at most 3 positions", () => {
    const run = fightWith({ hand: ["open_long", "open_long", "open_long", "scalp"] });
    run.combat!.hype = 10;
    run.deck.push({ uid: 999, id: "open_long", upgraded: false });
    run.combat!.hand.push(999);
    for (let i = 0; i < 3; i++) applyAction(run, { type: "play_card", uid: uidOf(run, "open_long", 0) });
    expect(() => step(run, { type: "play_card", uid: 999 })).toThrow(/at most 3/);
  });

  it("rejects cards it can't afford, cards not in hand, and missing targets", () => {
    const run = fightWith({ hand: ["pump_it", "market_order"], enemies: [{}, { uid: 2 }] });
    run.combat!.hype = 1;
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "pump_it") })).toThrow(/Hype/);
    expect(() => step(run, { type: "play_card", uid: 4242 })).toThrow(/not in hand/);
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "market_order") })).toThrow(/target/);
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "market_order"), target: 7 })).toThrow(/target/);
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "market_order"), target: 2 })).not.toThrow();
  });

  it("Take Profit needs an open position", () => {
    const run = fightWith({ hand: ["take_profit"] });
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "take_profit") })).toThrow(/No open position/);
  });

  it("Bag costs 2 Capital if held at end of turn; FUD can't be played", () => {
    const run = fightWith({ hand: ["bag", "fud"], enemies: [{ intent: { move: "wait" } }] });
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "fud") })).toThrow(/can't be played/);
    applyAction(run, { type: "end_turn" });
    expect(run.capital).toBe(68);
  });

  it("FOMO adds 50% damage dealt and 25% damage taken", () => {
    const run = fightWith({ hand: ["fomo_in", "market_order"] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "fomo_in") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "market_order") });
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 9);
    applyAction(run, { type: "end_turn" });
    expect(run.capital).toBe(70 - 10);
  });

  it("losing all Capital ends the run", () => {
    const run = fightWith({ hand: [], enemies: [{ intent: { move: "x", attack: { damage: 100, times: 1 } } }] });
    applyAction(run, { type: "end_turn" });
    expect(run.phase).toBe("gameover");
    expect(() => step(run, { type: "end_turn" })).toThrow(/over/);
  });

  it("Paper Hands flees with Cash", () => {
    const run = fightWith({ hand: [], enemies: [{ defId: "paper_hands", intent: { move: "flee", flee: { stealCash: 15 } } }] });
    run.cash = 40;
    applyAction(run, { type: "end_turn" });
    expect(run.cash).toBeLessThan(40 + 25); // stole 15 then earned the fight reward
    expect(run.phase).toBe("reward");
  });

  it("The Great Bear enters Bear Market below half health and Longs shrink", () => {
    const run = fightWith({
      hand: ["open_long", "pump_it"],
      enemies: [{ defId: "great_bear", hp: 120, maxHp: 220, intent: { move: "roar", strength: 3, block: 15 } }],
    });
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "pump_it") });
    expect(run.combat!.bearMarket).toBe(true);
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.positions[0]!.value).toBe(1);
  });
});
