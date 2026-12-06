import { describe, expect, it } from "vitest";
import {
  applyAction,
  CARDS,
  cardKeywords,
  cardText,
  EFFECT_DRAW_CAP,
  EngineError,
  rewardPool,
  TRADERS,
  type RunState,
} from "../src/index.js";
import { fightWith, uidOf } from "./helpers.js";

const play = (run: RunState, id: string, extra: { target?: number; positionId?: number } = {}) =>
  applyAction(run, { type: "play_card", uid: uidOf(run, id), ...extra });

describe("card text (group A)", () => {
  it("shows the real upgraded numbers", () => {
    expect(cardText("big_short", true)).toContain("Open a Short 4");
    expect(cardText("panic_sell", true)).toContain("75%");
    expect(cardText("short_squeeze", true)).toContain("double");
    expect(cardText("coin_flip", true)).toContain("17 damage");
    expect(cardText("moonshot", true)).toContain("26 damage");
    expect(cardText("latency_arb", true)).toContain("Draw 1 card");
    expect(cardText("degen_play", true)).toContain("Draw 1 card");
    expect(cardText("open_long", true)).toBe("Open a Long 6. It grows by 6 each turn.");
    expect(cardText("hodl", false)).toContain("(max 24)");
  });

  it("every card has text and every keyword has a definition", () => {
    for (const id of Object.keys(CARDS)) {
      for (const up of [false, true]) {
        expect(cardText(id, up).length).toBeGreaterThan(5);
        for (const k of cardKeywords(id, up)) expect(k.text.length).toBeGreaterThan(5);
      }
    }
  });

  it("shows fixed damage already multiplied by leverage", () => {
    expect(cardText("market_order", false, { mult: 2 })).toBe("Deal 12 damage.");
  });

  it("Copy Trader counts only non-Skill cards", () => {
    const run = fightWith({ hand: ["copy_trader", "market_order", "market_order", "buy_the_rumor", "market_order"] });
    run.combat!.hype = 10;
    play(run, "copy_trader");
    play(run, "market_order");
    play(run, "market_order");
    play(run, "buy_the_rumor");
    play(run, "market_order"); // 3rd non-Skill card: played twice
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 6 * 4);
  });

  it("blocks cards that would do nothing", () => {
    const run = fightWith({ hand: ["dca", "to_the_moon", "short_ladder", "bull_run"] });
    expect(() => play(JSON.parse(JSON.stringify(run)), "dca")).toThrow(/no open Long/);
    expect(() => play(JSON.parse(JSON.stringify(run)), "to_the_moon")).toThrow(/no open Long/);
    expect(() => play(JSON.parse(JSON.stringify(run)), "short_ladder")).toThrow(/no open Short/);
    expect(() => play(JSON.parse(JSON.stringify(run)), "bull_run")).not.toThrow(); // still draws a card
  });
});

describe("positions for every trader and combo cards (group B + combos)", () => {
  it("Open Long and Take Profit can be drafted, Shorts are Whale-only", () => {
    for (const t of ["bull", "quant", "degen", "whale"]) {
      expect(rewardPool(t, "common")).toContain("open_long");
      expect(rewardPool(t, "common")).toContain("take_profit");
      expect(rewardPool(t, "common").includes("big_short")).toBe(t === "whale");
    }
    expect(TRADERS.whale!.startingDeck).toContain("take_profit");
  });

  it("Take Profit draws a card at 2x or higher", () => {
    const run = fightWith({ hand: ["open_long", "take_profit"] });
    play(run, "open_long");
    run.combat!.leverageIndex = 1;
    const before = run.combat!.hand.length;
    play(run, "take_profit");
    expect(run.combat!.hand.length).toBe(before - 1 + 1);
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 8);
  });

  it("Mean Reversion closes for free and draws", () => {
    const run = fightWith({ hand: ["open_long", "mean_reversion"] });
    play(run, "open_long");
    play(run, "mean_reversion");
    expect(run.combat!.hype).toBe(2);
    expect(run.combat!.positions).toHaveLength(0);
    expect(run.combat!.enemies[0]!.hp).toBe(36);
  });

  it("Confirmation Signal plays the next non-Skill card twice", () => {
    const run = fightWith({ hand: ["confirmation_signal", "market_order"] });
    play(run, "confirmation_signal");
    play(run, "market_order");
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 12);
    expect(run.combat!.hedge).toBe(6);
  });

  it("Shill feeds Ape In", () => {
    const run = fightWith({ hand: ["shill", "ape_in"] });
    play(run, "shill");
    expect(run.combat!.hype).toBe(4);
    play(run, "ape_in");
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 18 - 4);
  });

  it("Pump and Dump always closes the position; Lucky Streak pays on every flip", () => {
    let heads = 0;
    for (let i = 0; i < 20; i++) {
      const run = fightWith({ hand: ["lucky_streak", "open_long", "pump_and_dump"], cfg: { seed: `pd-${i}` } });
      run.combat!.hype = 3;
      play(run, "lucky_streak");
      play(run, "open_long");
      play(run, "pump_and_dump");
      expect(run.combat!.positions).toHaveLength(0);
      const hp = run.combat!.enemies[0]!.hp;
      if (hp === 32) {
        heads++;
        expect(run.combat!.hype).toBe(1);
      } else {
        expect(hp).toBe(40);
        expect(run.combat!.hedge).toBe(4);
      }
    }
    expect(heads).toBeGreaterThan(0);
    expect(heads).toBeLessThan(20);
  });

  it("card effects draw at most EFFECT_DRAW_CAP cards a turn", () => {
    const run = fightWith({ hand: ["overfit", "overfit", "overfit", "overfit"] });
    run.combat!.hype = 10;
    run.combat!.drawPile.push(...Array.from({ length: 30 }, (_, i) => {
      const card = { uid: 500 + i, id: "scalp", upgraded: false };
      run.deck.push(card);
      return card.uid;
    }));
    for (let i = 0; i < 4; i++) {
      try {
        play(run, "overfit");
      } catch (err) {
        if (!(err instanceof EngineError)) throw err;
      }
    }
    expect(run.combat!.effectDraws).toBe(EFFECT_DRAW_CAP);
  });

  it("card rewards always offer one card that fits the deck's combos", () => {
    for (let i = 0; i < 25; i++) {
      const run = fightWith({ hand: ["scalp"], enemies: [{ hp: 1 }], cfg: { seed: `combo-${i}` } });
      play(run, "scalp");
      expect(run.phase).toBe("reward");
      expect(run.reward!.cardChoices.some((id) => (CARDS[id]!.tags ?? []).includes("chain"))).toBe(true);
    }
  });
});

describe("leverage (group C) and simpler rules (group G)", () => {
  it("raising leverage on the killing blow pays no bonus", () => {
    const run = fightWith({ hand: ["market_order"], enemies: [{ hp: 10 }] });
    applyAction(run, { type: "shift_leverage", dir: "up" });
    play(run, "market_order");
    expect(run.phase).toBe("reward");
    expect(run.stats.leverageFinishes).toBe(0);
  });

  it("leverage held through an enemy turn pays the bonus", () => {
    const run = fightWith({ hand: ["hedge"], enemies: [{ hp: 10, intent: { move: "x" } }] });
    applyAction(run, { type: "shift_leverage", dir: "up" });
    applyAction(run, { type: "end_turn" });
    run.combat!.hand = [];
    run.deck.push({ uid: 900, id: "market_order", upgraded: false });
    run.combat!.hand.push(900);
    applyAction(run, { type: "play_card", uid: 900 });
    expect(run.phase).toBe("reward");
    expect(run.stats.leverageFinishes).toBe(1);
  });

  it("leverage can't come back down in a turn it went up", () => {
    const run = fightWith({ hand: ["margin_relief"] });
    applyAction(run, { type: "shift_leverage", dir: "up" });
    play(run, "margin_relief");
    expect(run.combat!.leverageIndex).toBe(1);
    expect(run.combat!.hedge).toBe(7);
  });

  it("leverage tops out at 3x", () => {
    const run = fightWith({ hand: ["max_leverage"] });
    play(run, "max_leverage");
    expect(run.combat!.leverageIndex).toBe(2);
  });

  it("Liquidate takes only your biggest position unless Hedge covers it", () => {
    const liquidate = { move: "liquidate", liquidate: true };
    const run = fightWith({ hand: ["open_long", "golden_cross"], enemies: [{ intent: liquidate }] });
    play(run, "open_long");
    play(run, "golden_cross"); // Long 5 and 5 Hedge: the Hedge covers the biggest, so nothing goes
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.positions.map((p) => p.value)).toEqual([8, 10]);
    const bare = fightWith({ hand: ["open_long", "leveraged_long"], enemies: [{ intent: liquidate }] });
    play(bare, "open_long");
    play(bare, "leveraged_long");
    bare.combat!.leverageIndex = 0;
    applyAction(bare, { type: "end_turn" });
    expect(bare.combat!.positions.map((p) => p.value)).toEqual([8]);
  });

  it("Market Seed: sector up grows Longs faster, sector down hits harder", () => {
    const up = fightWith({ hand: ["open_long"], enemies: [{ intent: { move: "x" } }], cfg: { modifiers: { volatility: "calm", sectorsUp: ["tech"], sectorsDown: [], bigMover: null, cryptoDown: false } } });
    play(up, "open_long");
    applyAction(up, { type: "end_turn" });
    expect(up.combat!.positions[0]!.value).toBe(9);
    const down = fightWith({ hand: [], cfg: { modifiers: { volatility: "calm", sectorsUp: [], sectorsDown: ["crypto"], bigMover: null, cryptoDown: true } } });
    applyAction(down, { type: "end_turn" });
    expect(down.capital).toBe(70 - 9);
  });

  it("only FUD and Bag are left as junk", () => {
    const junk = Object.values(CARDS).filter((c) => c.type === "junk").map((c) => c.id).sort();
    expect(junk).toEqual(["bag", "fud"]);
  });
});
