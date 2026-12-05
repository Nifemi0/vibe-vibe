import type { EnemyDef } from "../types.js";

const list: EnemyDef[] = [
  // --- Act 1 normals --------------------------------------------------------
  {
    id: "bear_cub", name: "Bear Cub", act: 1, kind: "normal", hp: [38, 42], tags: ["bear"],
    moves: {
      swipe: { move: "swipe", attack: { damage: 8, times: 1 } },
      maul: { move: "maul", attack: { damage: 10, times: 1 } },
      liquidate: { move: "liquidate", liquidate: true, attack: { damage: 6, times: 1 } },
    },
    pattern: ["swipe", "maul", "liquidate"],
    text: "Attacks for 8 to 10; every third turn Liquidates.",
  },
  {
    id: "paper_hands", name: "Paper Hands", act: 1, kind: "normal", hp: [23, 27],
    moves: {
      jab: { move: "jab", attack: { damage: 5, times: 1 } },
      cower: { move: "cower", block: 6 },
      flee: { move: "flee", flee: { stealCash: 15 } },
    },
    pattern: ["jab", "jab", "cower", "flee"],
    text: "Weak, but flees with some of your Cash if not killed in 4 turns.",
  },
  {
    id: "panic_seller", name: "Panic Seller", act: 1, kind: "normal", hp: [30, 34],
    moves: {
      dump: { move: "dump", attack: { damage: 4, times: 2 } },
      sell_signal: { move: "sell_signal", attack: { damage: 4, times: 1 }, addJunk: { card: "fud", count: 1 } },
      brace: { move: "brace", block: 6, strength: 1 },
    },
    pattern: ["dump", "sell_signal", "brace"],
    text: "Dumps on you and spreads FUD into your discard pile.",
  },
  {
    id: "fud_spreader", name: "FUD Spreader", act: 1, kind: "normal", hp: [20, 24],
    moves: {
      rumor: { move: "rumor", panic: 1, attack: { damage: 3, times: 1 } },
      poke: { move: "poke", attack: { damage: 6, times: 1 } },
    },
    pattern: ["rumor", "poke"],
    text: "Causes Panic (draw 1 fewer card) and pokes for 6.",
  },

  // --- Act 1 elites ---------------------------------------------------------
  {
    id: "leverage_shark", name: "Leverage Shark", act: 1, kind: "elite", hp: [68, 72],
    moves: {
      margin_call: { move: "margin_call", leverageUp: true, attack: { damage: 5, times: 1 } },
      bite: { move: "bite", attack: { damage: 7, times: 1 } },
      frenzy: { move: "frenzy", attack: { damage: 3, times: 3 } },
    },
    pattern: ["margin_call", "bite", "frenzy"],
    text: "Forces your leverage up and punishes you for it.",
  },
  {
    id: "bull_trap", name: "Bull Trap", act: 1, kind: "elite", hp: [74, 78], tags: ["bear"],
    moves: {
      bait: { move: "bait", block: 10, strength: 2 },
      snap: { move: "snap", attack: { damage: 11, times: 1 } },
      spring: { move: "spring", liquidate: true, attack: { damage: 9, times: 1 } },
    },
    pattern: ["bait", "snap", "spring"],
    text: "Gets stronger every cycle and Liquidates your positions.",
  },

  // --- Act 1 boss -----------------------------------------------------------
  {
    id: "great_bear", name: "The Great Bear", act: 1, kind: "boss", hp: [220, 220], tags: ["bear"],
    moves: {
      heavy_swipe: { move: "heavy_swipe", attack: { damage: 16, times: 1 } },
      roar: { move: "roar", strength: 3, block: 15 },
      double_maul: { move: "double_maul", attack: { damage: 9, times: 2 } },
      crash: { move: "crash", liquidate: true, attack: { damage: 12, times: 1 } },
    },
    pattern: ["heavy_swipe", "roar", "double_maul", "crash"],
    phase2Pattern: ["double_maul", "crash", "heavy_swipe"],
    text: "Below 50% health enters Bear Market: your Longs shrink each turn instead of growing.",
  },
];

export const ENEMIES: Readonly<Record<string, EnemyDef>> = Object.freeze(
  Object.fromEntries(list.map((e) => [e.id, e])),
);

export function getEnemy(id: string): EnemyDef {
  const e = ENEMIES[id];
  if (!e) throw new Error(`Unknown enemy: ${id}`);
  return e;
}

export interface Encounter {
  enemies: string[];
  weight: number;
}

/** Encounter tables per act. The first `easyFights` fights of an act use the easy table. */
export const ENCOUNTERS: Record<number, { easyFights: number; easy: Encounter[]; normal: Encounter[]; elite: Encounter[]; boss: Encounter[] }> = {
  1: {
    easyFights: 2,
    easy: [
      { enemies: ["bear_cub"], weight: 2 },
      { enemies: ["paper_hands", "paper_hands"], weight: 1 },
      { enemies: ["fud_spreader", "paper_hands"], weight: 1 },
    ],
    normal: [
      { enemies: ["bear_cub", "paper_hands"], weight: 2 },
      { enemies: ["panic_seller", "fud_spreader"], weight: 2 },
      { enemies: ["bear_cub", "fud_spreader"], weight: 1 },
      { enemies: ["panic_seller", "paper_hands", "paper_hands"], weight: 1 },
    ],
    elite: [
      { enemies: ["leverage_shark"], weight: 1 },
      { enemies: ["bull_trap"], weight: 1 },
    ],
    boss: [{ enemies: ["great_bear"], weight: 1 }],
  },
};
