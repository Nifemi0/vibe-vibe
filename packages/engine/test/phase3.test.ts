import { describe, expect, it } from "vitest";
import {
  applyAction,
  ascensionRules,
  createRun,
  ENCOUNTERS,
  ENEMIES,
  getCard,
  getEnemy,
  MAX_ENEMIES,
  playBotRun,
  replayRun,
  RULES_VERSION,
  startCombat,
  startNodes,
  step,
  summarize,
  TRADER_IDS,
  TRADERS,
  type RunState,
} from "../src/index.js";
import { config, fightWith, uidOf } from "./helpers.js";

/** A run standing in a fight against exactly these enemies. */
function bossFight(ids: string[], over: Partial<Parameters<typeof config>[0]> = {}, relics: string[] = []): RunState {
  const run = createRun(config({ acts: 3, ...over }));
  run.relics = relics;
  run.phase = "combat";
  const node = startNodes(run.map)[0]!;
  run.currentNode = node.id;
  startCombat(run, "boss", ids, node.id);
  return run;
}

describe("content tables", () => {
  it("has three acts with normals, elites and a boss pool each", () => {
    for (const act of [1, 2, 3]) {
      const t = ENCOUNTERS[act]!;
      expect(t.easy.length).toBeGreaterThan(0);
      expect(t.normal.length).toBeGreaterThan(0);
      expect(t.elite.length).toBeGreaterThan(0);
      expect(t.boss.length).toBeGreaterThan(0);
      for (const enc of [...t.easy, ...t.normal, ...t.elite, ...t.boss]) for (const id of enc.enemies) expect(getEnemy(id)).toBeTruthy();
    }
    expect(ENCOUNTERS[2]!.boss.length).toBe(2);
    expect(ENCOUNTERS[3]!.boss.length).toBe(3);
  });

  it("only uses moves and summons that exist", () => {
    for (const e of Object.values(ENEMIES)) {
      for (const m of [...e.pattern, ...(e.phase2Pattern ?? [])]) expect(e.moves[m], `${e.id}.${m}`).toBeTruthy();
      for (const mv of Object.values(e.moves)) {
        if (mv.summon) expect(ENEMIES[mv.summon]).toBeTruthy();
        if (mv.addJunk) expect(getCard(mv.addJunk.card).type).toBe("junk");
      }
    }
  });

  it("has four traders whose decks and relics exist", () => {
    expect(TRADER_IDS).toEqual(["bull", "quant", "degen", "whale"]);
    for (const t of Object.values(TRADERS)) {
      for (const id of t.startingDeck) expect(getCard(id)).toBeTruthy();
      const run = createRun(config({ trader: t.id }));
      expect(run.relics).toEqual([t.startingRelic]);
      expect(run.maxCapital).toBe(t.capital);
    }
  });

  it("lists 15 ascension rules, cumulative", () => {
    expect(ascensionRules(0)).toEqual([]);
    expect(ascensionRules(15)).toHaveLength(15);
    expect(ascensionRules(4)).toHaveLength(4);
  });

  it("bumped the rules version", () => {
    expect(RULES_VERSION).toBe("0.3.0");
  });
});

describe("three-act runs", () => {
  it("every trader can play a full 3-act run that replays exactly", () => {
    for (const trader of TRADER_IDS) {
      for (const asc of [0, 15]) {
        const cfg = config({ seed: `three-${trader}-${asc}`, trader, ascension: asc, acts: 3, modifiers: { volatility: "wild", sectorsUp: [], sectorsDown: [], bigMover: null, cryptoDown: false } });
        const { actions, state } = playBotRun(createRun(cfg), `bot-${trader}`);
        expect(["victory", "gameover"]).toContain(state.phase);
        const r = replayRun(cfg, actions);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.summary).toEqual(summarize(state));
      }
    }
  });

  it("moves to Act 2 after the Act 1 boss, with a fresh map", () => {
    const run = createRun(config({ acts: 3 }));
    run.phase = "reward";
    run.reward = { cash: 0, cardChoices: [], relic: null, fromBoss: true };
    run.capital = 30;
    applyAction(run, { type: "leave" });
    expect(run.act).toBe(2);
    expect(run.phase).toBe("map");
    expect(Object.keys(run.map.nodes)[0]!.startsWith("2-")).toBe(true);
    expect(run.capital).toBe(50); // healed half the missing 40
  });

  it("A5 halves the heal between acts", () => {
    const run = createRun(config({ acts: 3, ascension: 5 }));
    run.phase = "reward";
    run.reward = { cash: 0, cardChoices: [], relic: null, fromBoss: true };
    run.capital = 30;
    applyAction(run, { type: "leave" });
    expect(run.capital).toBe(40);
  });
});

describe("ascension", () => {
  it("cuts starting Capital at A6 and A14", () => {
    expect(createRun(config({ ascension: 5 })).maxCapital).toBe(70);
    expect(createRun(config({ ascension: 6 })).maxCapital).toBe(65);
    expect(createRun(config({ ascension: 14 })).maxCapital).toBe(60);
  });

  it("adds a Bag at A10", () => {
    expect(createRun(config({ ascension: 10 })).deck.some((c) => c.id === "bag")).toBe(true);
  });

  it("gives bosses more health at A8 and a second wind at A15", () => {
    expect(bossFight(["great_bear"]).combat!.enemies[0]!.maxHp).toBe(220);
    expect(bossFight(["great_bear"], { ascension: 8 }).combat!.enemies[0]!.maxHp).toBe(242);

    const run = fightWith({ hand: ["market_order"], cfg: { ascension: 15 }, enemies: [{ defId: "great_bear", hp: 112, maxHp: 220 }] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "market_order") });
    const boss = run.combat!.enemies[0]!;
    expect(boss.phase2).toBe(true);
    expect(boss.strength).toBe(3);
    expect(boss.block).toBe(20);
  });

  it("adds an extra junk card at A12", () => {
    const run = fightWith({ hand: [], cfg: { ascension: 12 }, enemies: [{ defId: "shill_bot", intent: { move: "shill", addJunk: { card: "fud", count: 1 } } }] });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.tempCards.filter((c) => c.id === "fud")).toHaveLength(2);
  });
});

describe("Act 2 mechanics", () => {
  it("the Rug Lord steals a relic and the Liquidity Pool gives it back", () => {
    const run = bossFight(["liquidity_pool", "rug_lord"], {}, ["deep_pockets"]);
    const c = run.combat!;
    expect(c.stolenRelic).toBe("deep_pockets");
    expect(run.relics).toEqual([]);
    expect(c.hedge).toBe(0); // the stolen relic doesn't work this fight
    const pool = c.enemies.find((e) => e.defId === "liquidity_pool")!;
    pool.hp = 1;
    c.hand.push(run.deck.find((x) => x.id === "market_order")!.uid);
    c.hype = 3;
    applyAction(run, { type: "play_card", uid: c.hand[c.hand.length - 1]!, target: pool.uid });
    expect(run.relics).toEqual(["deep_pockets"]);
    expect(run.combat!.stolenRelic).toBeNull();
  });

  it("summons stop at the table limit", () => {
    const run = fightWith({
      hand: [],
      enemies: [
        { defId: "wash_trader", hp: 250, maxHp: 250, intent: { move: "fake_volume", summon: "shill_bot" } },
        { defId: "shill_bot", hp: 15, maxHp: 15, intent: { move: "boost", block: 5 } },
      ],
    });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.enemies.filter((e) => e.alive)).toHaveLength(3);
    expect(MAX_ENEMIES).toBe(4);
  });

  it("thieves take Cash; Cold Wallet blocks the first theft", () => {
    const thief = { defId: "phisher", hp: 40, maxHp: 40, intent: { move: "reel", stealCash: 8 } };
    const run = fightWith({ hand: [], enemies: [thief] });
    run.cash = 50;
    applyAction(run, { type: "end_turn" });
    expect(run.cash).toBe(42);

    const safe = fightWith({ hand: [], enemies: [thief], keepRelics: true });
    safe.relics.push("cold_wallet");
    safe.cash = 50;
    applyAction(safe, { type: "end_turn" });
    expect(safe.cash).toBe(50);
  });

  it("Front-Runner drains Hype next turn", () => {
    const run = fightWith({ hand: [], enemies: [{ defId: "front_runner", intent: { move: "front_run", drainHype: 1 } }] });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.hype).toBe(2);
  });
});

describe("Act 3 mechanics", () => {
  it("rate hikes slow Long growth", () => {
    const run = fightWith({ hand: ["open_long"], enemies: [{ defId: "central_banker", hp: 330, maxHp: 330, intent: { move: "rate_hike", rateHike: 2 } }] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.positions[0]!.value).toBe(6); // 4 + (4 - 2)
  });

  it("Margin Spiral pushes leverage up each turn; Margin Buffer stops it", () => {
    const run = fightWith({ hand: [], enemies: [{ defId: "liquidator", hp: 330, maxHp: 330, intent: { move: "collateral", block: 1 } }] });
    run.combat!.marginSpiral = true;
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.leverageIndex).toBe(1);

    const safe = fightWith({ hand: [], enemies: [{ defId: "liquidator", hp: 330, maxHp: 330, intent: { move: "collateral", block: 1 } }] });
    safe.relics.push("margin_buffer");
    safe.combat!.marginSpiral = true;
    applyAction(safe, { type: "end_turn" });
    expect(safe.combat!.leverageIndex).toBe(0);
  });

  it("the Liquidator enters Margin Spiral at half health", () => {
    const run = fightWith({ hand: ["market_order"], enemies: [{ defId: "liquidator", hp: 168, maxHp: 330 }] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "market_order") });
    expect(run.combat!.marginSpiral).toBe(true);
    expect(run.combat!.bearMarket).toBe(false);
  });

  it("a Swan Event doubles or wipes every position", () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const run = fightWith({ hand: ["open_long"], cfg: { seed: `swan-${i}` }, enemies: [{ defId: "black_swan", hp: 380, maxHp: 380, intent: { move: "swan_event", swan: true } }] });
      applyAction(run, { type: "play_card", uid: uidOf(run, "open_long") });
      applyAction(run, { type: "end_turn" });
      const p = run.combat?.positions ?? [];
      outcomes.add(p.length === 0 ? "wiped" : String(p[0]!.value));
    }
    expect(outcomes).toEqual(new Set(["wiped", "12"])); // 4 doubled = 8, then grows 4
  });

  it("the Black Swan makes the fight Wild", () => {
    expect(bossFight(["black_swan"]).combat!.wild).toBe(true);
  });

  it("Margin Notice raises leverage when held at end of turn", () => {
    const run = fightWith({ hand: ["margin_notice"], enemies: [{ intent: { move: "x" } }] });
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.leverageIndex).toBe(1);
  });
});

describe("trader mechanics", () => {
  it("Lucky Dice re-rolls one intent once per fight", () => {
    const run = fightWith({ hand: [], cfg: { trader: "degen" }, keepRelics: true, enemies: [{ defId: "bull_trap", intent: { move: "snap", attack: { damage: 11, times: 1 } } }] });
    run.combat!.rerollAvailable = true;
    const next = step(run, { type: "reroll_intent", target: 1 });
    expect(next.combat!.enemies[0]!.intent.move).not.toBe("snap");
    expect(() => step(next, { type: "reroll_intent", target: 1 })).toThrow(/No re-roll/);
    expect(() => step(fightWith({ hand: [] }), { type: "reroll_intent", target: 1 })).toThrow(/No re-roll/);
  });

  it("Coin Flip lands heads or tails, the same way on replay", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const run = fightWith({ hand: ["coin_flip"], cfg: { seed: `flip-${i}` } });
      const a = step(run, { type: "play_card", uid: uidOf(run, "coin_flip") });
      const b = step(run, { type: "play_card", uid: uidOf(run, "coin_flip") });
      expect(a).toEqual(b);
      seen.add(a.combat!.hedge > 0 ? "tails" : "heads");
    }
    expect(seen).toEqual(new Set(["heads", "tails"]));
  });

  it("High Frequency scales with cards played this turn", () => {
    const run = fightWith({ hand: ["scalp", "scalp", "high_frequency"] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "scalp") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "scalp") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "high_frequency") });
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 3 - 3 - 6);
  });

  it("Market Mover hits for your Hedge; Short Squeeze needs a Short", () => {
    const run = fightWith({ hand: ["wall_of_money", "market_mover", "short_squeeze"] });
    run.combat!.hype = 5;
    applyAction(run, { type: "play_card", uid: uidOf(run, "wall_of_money") });
    applyAction(run, { type: "play_card", uid: uidOf(run, "market_mover") });
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 14);
    expect(run.combat!.hedge).toBe(14);
    expect(() => step(run, { type: "play_card", uid: uidOf(run, "short_squeeze") })).toThrow(/No open position/);
  });

  it("the Whale's Shorts start 2 higher and Iceberg keeps half the Hedge", () => {
    const run = fightWith({ hand: ["big_short", "iceberg_order"], keepRelics: true, cfg: { trader: "whale" } });
    run.combat!.hype = 5;
    run.combat!.hedge = 20;
    applyAction(run, { type: "play_card", uid: uidOf(run, "big_short") });
    expect(run.combat!.positions[0]!.value).toBe(2);
    applyAction(run, { type: "play_card", uid: uidOf(run, "iceberg_order") });
    run.combat!.enemies[0]!.intent = { move: "x" };
    applyAction(run, { type: "end_turn" });
    expect(run.combat!.hedge).toBe(10);
  });

  it("Ape In turns junk in hand into damage", () => {
    const run = fightWith({ hand: ["ape_in", "fud", "fud"] });
    applyAction(run, { type: "play_card", uid: uidOf(run, "ape_in") });
    expect(run.combat!.enemies[0]!.hp).toBe(40 - 18 - 4);
    expect(run.combat!.hand).toHaveLength(0);
  });
});
