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
    phase2Effect: "bearMarket",
    text: "Below 50% health enters Bear Market: your Longs shrink each turn instead of growing.",
  },
  // =========================================================================
  // Act 2: The Dark Pool. Scammers and bots: junk cards, stolen Cash, hidden orders.
  // =========================================================================
  {
    id: "shill_bot", name: "Shill Bot", act: 2, kind: "normal", hp: [15, 18], tags: ["bot"],
    moves: {
      shill: { move: "shill", attack: { damage: 4, times: 1 }, addJunk: { card: "fud", count: 1 } },
      spam: { move: "spam", attack: { damage: 3, times: 2 }, addJunk: { card: "spam", count: 1 } },
      boost: { move: "boost", block: 5, rallyAllies: 1 },
    },
    pattern: ["shill", "spam", "boost"],
    text: "Comes in packs. Floods your discard pile with FUD and Spam.",
  },
  {
    id: "phisher", name: "Phisher", act: 2, kind: "normal", hp: [40, 44],
    moves: {
      phish: { move: "phish", stealCash: 12, attack: { damage: 6, times: 1 } },
      hook: { move: "hook", attack: { damage: 11, times: 1 } },
      reel: { move: "reel", block: 8, stealCash: 8 },
    },
    pattern: ["phish", "hook", "reel"],
    text: "Lifts Cash from your wallet every time it gets close.",
  },
  {
    id: "front_runner", name: "Front-Runner", act: 2, kind: "normal", hp: [44, 48], hiddenIntent: true, tags: ["bot"],
    moves: {
      front_run: { move: "front_run", attack: { damage: 7, times: 1 }, drainHype: 1 },
      snipe: { move: "snipe", attack: { damage: 13, times: 1 } },
      sandwich: { move: "sandwich", attack: { damage: 5, times: 2 } },
    },
    pattern: ["front_run", "snipe", "sandwich"],
    text: "A dark pool order: its intent is hidden. Front-runs you, costing you Hype next turn.",
  },
  {
    id: "pump_dumper", name: "Pump & Dumper", act: 2, kind: "normal", hp: [42, 46],
    moves: {
      pump: { move: "pump", block: 8, strength: 1 },
      pump_more: { move: "pump_more", block: 6, strength: 1 },
      dump: { move: "dump", attack: { damage: 14, times: 1 } },
    },
    pattern: ["pump", "pump_more", "dump"],
    text: "Pumps itself twice, then dumps everything on you.",
  },

  // --- Act 2 elites ---------------------------------------------------------
  {
    id: "rug_puller", name: "Rug Puller", act: 2, kind: "elite", hp: [80, 84],
    moves: {
      charge: { move: "charge", block: 12 },
      charge_more: { move: "charge_more", block: 12, strength: 1 },
      rug_pull: { move: "rug_pull", rug: true, attack: { damage: 22, times: 1 } },
      slap: { move: "slap", attack: { damage: 8, times: 1 } },
    },
    pattern: ["charge", "charge_more", "rug_pull", "slap"],
    text: "Charges for 2 turns, then Rug Pulls: wipes your Hedge and hits for 22.",
  },
  {
    id: "spoofer", name: "The Spoofer", act: 2, kind: "elite", hp: [80, 84], hiddenIntent: true,
    moves: {
      wall: { move: "wall", block: 20 },
      pull: { move: "pull", attack: { damage: 6, times: 3 } },
      fake_out: { move: "fake_out", attack: { damage: 14, times: 1 }, addJunk: { card: "fud", count: 1 } },
    },
    pattern: ["wall", "pull", "fake_out"],
    text: "Hides its intent behind fake walls of orders.",
  },
  {
    id: "honeypot", name: "Honeypot", act: 2, kind: "elite", hp: [100, 106],
    moves: {
      lure: { move: "lure", block: 10, addJunk: { card: "bag", count: 2 } },
      snap: { move: "snap", attack: { damage: 14, times: 1 } },
      drain: { move: "drain", stealCash: 20, attack: { damage: 7, times: 1 } },
    },
    pattern: ["lure", "snap", "drain"],
    text: "Lures Bags into your deck and drains your Cash.",
  },

  // --- Act 2 bosses ---------------------------------------------------------
  {
    id: "liquidity_pool", name: "Liquidity Pool", act: 2, kind: "normal", hp: [44, 44], holdsRelic: true,
    moves: {
      provide: { move: "provide", shieldAllies: 8 },
      skim: { move: "skim", attack: { damage: 5, times: 1 }, block: 6 },
    },
    pattern: ["provide", "skim"],
    text: "Holds the relic the Rug Lord stole. Shields its boss. Pop it to get your relic back.",
  },
  {
    id: "rug_lord", name: "The Rug Lord", act: 2, kind: "boss", hp: [210, 210], onSpawn: ["stealRelic"],
    moves: {
      rug_pull: { move: "rug_pull", rug: true, attack: { damage: 20, times: 1 } },
      shill_army: { move: "shill_army", summon: "shill_bot", block: 12 },
      exit_scam: { move: "exit_scam", attack: { damage: 6, times: 3 } },
      lock_liquidity: { move: "lock_liquidity", block: 20, strength: 2 },
    },
    pattern: ["exit_scam", "shill_army", "lock_liquidity", "rug_pull"],
    phase2Pattern: ["rug_pull", "exit_scam", "shill_army"],
    text: "Steals one of your relics for the fight; kill its Liquidity Pool to get it back.",
  },
  {
    id: "wash_trader", name: "The Wash Trader", act: 2, kind: "boss", hp: [250, 250],
    moves: {
      wash: { move: "wash", heal: 10, block: 10 },
      fake_volume: { move: "fake_volume", summon: "shill_bot", attack: { damage: 6, times: 1 } },
      pump: { move: "pump", strength: 3, block: 8 },
      dump: { move: "dump", attack: { damage: 9, times: 2 } },
      big_dump: { move: "big_dump", attack: { damage: 26, times: 1 } },
    },
    pattern: ["dump", "fake_volume", "pump", "wash"],
    phase2Pattern: ["big_dump", "wash", "dump", "fake_volume"],
    text: "Trades with itself: heals, fakes volume with Shill Bots and pumps before it dumps.",
  },

  // =========================================================================
  // Act 3: The Liquidation Core. Institutions and margin machines.
  // =========================================================================
  {
    id: "margin_clerk", name: "Margin Clerk", act: 3, kind: "normal", hp: [56, 60],
    moves: {
      margin_call: { move: "margin_call", leverageUp: true, attack: { damage: 6, times: 1 } },
      stamp: { move: "stamp", attack: { damage: 11, times: 1 } },
      paperwork: { move: "paperwork", block: 10, addJunk: { card: "margin_notice", count: 1 } },
    },
    pattern: ["margin_call", "stamp", "paperwork"],
    text: "Forces your leverage up, then stamps you while you're exposed.",
  },
  {
    id: "liquidation_bot", name: "Liquidation Bot", act: 3, kind: "normal", hp: [50, 54], tags: ["bot"],
    moves: {
      scan: { move: "scan", attack: { damage: 5, times: 2 } },
      liquidate: { move: "liquidate", liquidate: true, attack: { damage: 7, times: 1 } },
    },
    pattern: ["scan", "liquidate"],
    text: "Liquidates your positions every other turn.",
  },
  {
    id: "risk_officer", name: "Risk Officer", act: 3, kind: "normal", hp: [58, 62],
    moves: {
      freeze: { move: "freeze", attack: { damage: 5, times: 1 }, panic: 1 },
      fine: { move: "fine", attack: { damage: 12, times: 1 } },
      comply: { move: "comply", block: 14, strength: 1 },
    },
    pattern: ["freeze", "fine", "comply"],
    text: "Freezes your account (draw 1 fewer) and fines you hard.",
  },
  {
    id: "hft_bot", name: "HFT Bot", act: 3, kind: "normal", hp: [36, 40], tags: ["bot"],
    moves: {
      burst: { move: "burst", attack: { damage: 2, times: 4 } },
      recalibrate: { move: "recalibrate", strength: 1, block: 6 },
    },
    pattern: ["burst", "burst", "recalibrate"],
    text: "Many tiny hits. Hedge soaks them; leverage multiplies every one.",
  },

  // --- Act 3 elites ---------------------------------------------------------
  {
    id: "margin_engine", name: "Margin Engine", act: 3, kind: "elite", hp: [128, 134],
    moves: {
      spin_up: { move: "spin_up", leverageUp: true, attack: { damage: 8, times: 1 } },
      crunch: { move: "crunch", liquidate: true, attack: { damage: 15, times: 1 } },
      grind: { move: "grind", attack: { damage: 5, times: 3 } },
    },
    pattern: ["spin_up", "grind", "crunch"],
    text: "A machine that ratchets your leverage up and liquidates whatever you hold.",
  },
  {
    id: "bear_raider", name: "Bear Raider", act: 3, kind: "elite", hp: [108, 114], tags: ["bear"],
    moves: {
      raid: { move: "raid", attack: { damage: 15, times: 1 } },
      howl: { move: "howl", strength: 2, block: 12, panic: 1 },
      maul: { move: "maul", attack: { damage: 7, times: 2 }, liquidate: true },
    },
    pattern: ["raid", "howl", "maul"],
    text: "The Great Bear's enforcer. Hits like a crash.",
  },
  {
    id: "hedge_fund", name: "Hedge Fund", act: 3, kind: "elite", hp: [110, 114],
    moves: {
      allocate: { move: "allocate", block: 24 },
      short_you: { move: "short_you", attack: { damage: 11, times: 2 } },
      fees: { move: "fees", stealCash: 15, attack: { damage: 8, times: 1 }, addJunk: { card: "bag", count: 1 } },
    },
    pattern: ["allocate", "short_you", "fees"],
    text: "Two and twenty: hides behind huge Block, then shorts you and charges fees.",
  },

  // --- Act 3 bosses ---------------------------------------------------------
  {
    id: "liquidator", name: "The Liquidator", act: 3, kind: "boss", hp: [330, 330],
    moves: {
      margin_call: { move: "margin_call", leverageUp: true, attack: { damage: 10, times: 1 } },
      mass_liquidation: { move: "mass_liquidation", liquidate: true, attack: { damage: 16, times: 1 } },
      collateral: { move: "collateral", block: 24, summon: "liquidation_bot" },
      seize: { move: "seize", attack: { damage: 7, times: 3 } },
    },
    pattern: ["margin_call", "seize", "collateral", "mass_liquidation"],
    phase2Pattern: ["mass_liquidation", "seize", "margin_call"],
    phase2Effect: "marginSpiral",
    text: "Mass Liquidates and calls in bots. At half health: Margin Spiral, your leverage climbs every turn.",
  },
  {
    id: "central_banker", name: "The Central Banker", act: 3, kind: "boss", hp: [330, 330],
    moves: {
      rate_hike: { move: "rate_hike", rateHike: 2, attack: { damage: 9, times: 1 } },
      print: { move: "print", heal: 20, rallyAllies: 2 },
      tighten: { move: "tighten", attack: { damage: 18, times: 1 } },
      guidance: { move: "guidance", block: 30, panic: 1 },
    },
    pattern: ["rate_hike", "tighten", "guidance", "print"],
    phase2Pattern: ["tighten", "rate_hike", "tighten", "print"],
    text: "Hikes rates (your Longs grow slower) and prints money to heal and get stronger.",
  },
  {
    id: "black_swan", name: "The Black Swan", act: 3, kind: "boss", hp: [380, 380], onSpawn: ["wildMarket"],
    moves: {
      dive: { move: "dive", attack: { damage: 15, times: 1 } },
      wing_beat: { move: "wing_beat", attack: { damage: 6, times: 3 } },
      swan_event: { move: "swan_event", swan: true, attack: { damage: 10, times: 1 } },
      molt: { move: "molt", block: 22, strength: 2 },
    },
    pattern: ["dive", "wing_beat", "swan_event", "molt", "wing_beat", "swan_event"],
    phase2Pattern: ["swan_event", "dive", "wing_beat"],
    text: "The market goes Wild. Every few turns a Swan Event doubles all positions or wipes them.",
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
  2: {
    easyFights: 2,
    easy: [
      { enemies: ["shill_bot", "shill_bot", "shill_bot"], weight: 2 },
      { enemies: ["phisher"], weight: 2 },
      { enemies: ["front_runner"], weight: 1 },
    ],
    normal: [
      { enemies: ["phisher", "shill_bot", "shill_bot"], weight: 2 },
      { enemies: ["front_runner", "shill_bot"], weight: 2 },
      { enemies: ["pump_dumper", "phisher"], weight: 1 },
      { enemies: ["pump_dumper", "shill_bot"], weight: 1 },
    ],
    elite: [
      { enemies: ["rug_puller"], weight: 1 },
      { enemies: ["spoofer"], weight: 1 },
      { enemies: ["honeypot"], weight: 1 },
    ],
    boss: [
      { enemies: ["liquidity_pool", "rug_lord"], weight: 1 },
      { enemies: ["wash_trader"], weight: 1 },
    ],
  },
  3: {
    easyFights: 2,
    easy: [
      { enemies: ["margin_clerk"], weight: 2 },
      { enemies: ["liquidation_bot"], weight: 1 },
      { enemies: ["risk_officer"], weight: 1 },
    ],
    normal: [
      { enemies: ["margin_clerk", "liquidation_bot"], weight: 2 },
      { enemies: ["risk_officer", "hft_bot"], weight: 2 },
      { enemies: ["liquidation_bot", "hft_bot"], weight: 2 },
      { enemies: ["hft_bot", "hft_bot"], weight: 1 },
      { enemies: ["margin_clerk", "risk_officer"], weight: 1 },
    ],
    elite: [
      { enemies: ["margin_engine"], weight: 1 },
      { enemies: ["bear_raider"], weight: 1 },
      { enemies: ["hedge_fund"], weight: 1 },
    ],
    boss: [
      { enemies: ["liquidator"], weight: 1 },
      { enemies: ["central_banker"], weight: 1 },
      { enemies: ["black_swan"], weight: 1 },
    ],
  },
};

/** Most enemies that can share the table (summons stop here). */
export const MAX_ENEMIES = 4;
