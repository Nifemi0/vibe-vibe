import type { CardDef } from "../types.js";

/**
 * Card data. Balance changes happen here, not in engine code.
 * Numbers follow the design deep dive where it names them; the rest are first-pass values to tune.
 */
const list: CardDef[] = [
  // --- Bull starter deck ----------------------------------------------------
  {
    id: "market_order", name: "Market Order", type: "order", rarity: "starter", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 6 }], upgrade: { effects: [{ op: "damage", amount: 9 }] },
    text: "Deal 6 damage.",
  },
  {
    id: "hedge", name: "Hedge", type: "hedge", rarity: "starter", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "hedge", amount: 5 }], upgrade: { effects: [{ op: "hedge", amount: 8 }] },
    text: "Gain 5 Hedge.",
  },
  {
    id: "open_long", name: "Open Long", type: "position", rarity: "starter", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "openLong", value: 4 }], upgrade: { effects: [{ op: "openLong", value: 6 }] },
    text: "Open a Long 4. It grows by 4 at the start of each of your turns.",
  },
  {
    id: "take_profit", name: "Take Profit", type: "close", rarity: "starter", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "closePosition" }], upgrade: { effects: [{ op: "closePosition", bonus: 4 }] },
    text: "Close a position and deal its value as damage.",
  },

  // --- Shared commons -------------------------------------------------------
  {
    id: "pump_it", name: "Pump It", type: "order", rarity: "common", pool: "shared", cost: 2, target: "enemy",
    effects: [{ op: "damage", amount: 4, times: 3 }], upgrade: { effects: [{ op: "damage", amount: 5, times: 3 }] },
    text: "Deal 4 damage 3 times.",
  },
  {
    id: "fat_finger", name: "Fat Finger", type: "order", rarity: "common", pool: "shared", cost: 0, target: "none",
    effects: [{ op: "damage", amount: 12, target: "random" }, { op: "addJunk", card: "fud", to: "deck" }],
    upgrade: { effects: [{ op: "damage", amount: 16, target: "random" }, { op: "addJunk", card: "fud", to: "deck" }] },
    text: "Deal 12 damage to a random enemy. Add a FUD to your deck.",
  },
  {
    id: "scalp", name: "Scalp", type: "order", rarity: "common", pool: "shared", cost: 0, target: "enemy",
    effects: [{ op: "damage", amount: 3 }], upgrade: { effects: [{ op: "damage", amount: 5 }] },
    text: "Deal 3 damage.",
  },
  {
    id: "quick_flip", name: "Quick Flip", type: "order", rarity: "common", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 5 }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "damage", amount: 7 }, { op: "draw", n: 1 }] },
    text: "Deal 5 damage. Draw 1 card.",
  },
  {
    id: "stablecoin", name: "Stablecoin", type: "hedge", rarity: "common", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "hedge", amount: 12 }, { op: "retainHedge", share: 0.5 }],
    upgrade: { effects: [{ op: "hedge", amount: 16 }, { op: "retainHedge", share: 0.5 }] },
    text: "Gain 12 Hedge. Keep half your Hedge next turn.",
  },
  {
    id: "exit_liquidity", name: "Exit Liquidity", type: "hedge", rarity: "common", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "hedge", amount: 8 }, { op: "weaken", amount: 2 }],
    upgrade: { effects: [{ op: "hedge", amount: 11 }, { op: "weaken", amount: 3 }] },
    text: "Gain 8 Hedge. The enemy loses 2 strength.",
  },
  {
    id: "limit_order", name: "Limit Order", type: "hedge", rarity: "common", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "hedge", amount: 6 }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "hedge", amount: 8 }, { op: "draw", n: 1 }] },
    text: "Gain 6 Hedge. Draw 1 card.",
  },
  {
    id: "dca", name: "DCA", type: "position", rarity: "common", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "addToLongs", amount: 2 }], upgrade: { effects: [{ op: "addToLongs", amount: 3 }] },
    text: "Add 2 to every open Long.",
  },
  {
    id: "big_short", name: "Big Short", type: "position", rarity: "common", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "openShort", value: 0, growthPerTurn: 3 }],
    upgrade: { effects: [{ op: "openShort", value: 4, growthPerTurn: 3 }] },
    text: "Open a Short. It grows by 3 each turn and by 3 each time you take damage.",
  },
  {
    id: "panic_sell", name: "Panic Sell", type: "close", rarity: "common", pool: "shared", cost: 0, target: "enemy",
    effects: [{ op: "closeAll", share: 0.5 }], upgrade: { effects: [{ op: "closeAll", share: 0.75 }] },
    text: "Close all positions at half value, dealing that as damage.",
  },
  {
    id: "roll_over", name: "Roll Over", type: "close", rarity: "common", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "rollOver" }], upgrade: { cost: 0 },
    text: "Close a position, deal its value, and open a new Long at that value.",
  },
  {
    id: "fomo_in", name: "FOMO In", type: "play", rarity: "common", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "status", status: "fomo", turns: 1 }, { op: "draw", n: 2 }], upgrade: { cost: 0 },
    text: "Gain FOMO (deal 50% more, take 25% more until your next turn). Draw 2.",
  },
  {
    id: "buy_the_rumor", name: "Buy the Rumor", type: "play", rarity: "common", pool: "shared", cost: 0, target: "none",
    effects: [{ op: "gainHype", n: 2 }], exhaust: true, upgrade: { effects: [{ op: "gainHype", n: 3 }] },
    text: "Gain 2 Hype. Exhaust.",
  },
  {
    id: "cut_losses", name: "Cut Losses", type: "hedge", rarity: "common", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "exhaustJunkInHand", hedgeEach: 4 }, { op: "hedge", amount: 3 }],
    upgrade: { effects: [{ op: "exhaustJunkInHand", hedgeEach: 6 }, { op: "hedge", amount: 5 }] },
    text: "Exhaust every junk card in your hand and gain 4 Hedge for each. Gain 3 Hedge.",
  },

  // --- Shared uncommons -----------------------------------------------------
  {
    id: "diamond_hands", name: "Diamond Hands", type: "play", rarity: "uncommon", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "power", power: "diamondHands" }], upgrade: { cost: 1 },
    text: "For the rest of the fight, your positions can't be liquidated.",
  },
  {
    id: "compound_interest", name: "Compound Interest", type: "play", rarity: "uncommon", pool: "shared", cost: 3, target: "none",
    effects: [{ op: "power", power: "compoundInterest" }], upgrade: { cost: 2 },
    text: "For the rest of the fight, Longs grow 50% faster.",
  },
  {
    id: "copy_trader", name: "Copy Trader", type: "play", rarity: "uncommon", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "power", power: "copyTrader" }], upgrade: { cost: 0 },
    text: "For the rest of the fight, every 3rd card you play is played twice.",
  },
  {
    id: "whale_alert", name: "Whale Alert", type: "order", rarity: "uncommon", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "damage", amount: 8, target: "all" }], upgrade: { effects: [{ op: "damage", amount: 11, target: "all" }] },
    text: "Deal 8 damage to every enemy.",
  },
  {
    id: "hodl", name: "HODL", type: "hedge", rarity: "uncommon", pool: "shared", cost: 1, target: "none",
    effects: [{ op: "hedgeFromPositions", flat: 4, max: 24 }], upgrade: { effects: [{ op: "hedgeFromPositions", flat: 8, max: 30 }] },
    text: "Gain 4 Hedge plus half the value of your open positions.",
  },
  {
    id: "leveraged_long", name: "Leveraged Long", type: "position", rarity: "uncommon", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "openLong", value: 6 }, { op: "shiftLeverage", dir: "up" }],
    upgrade: { effects: [{ op: "openLong", value: 9 }, { op: "shiftLeverage", dir: "up" }] },
    text: "Open a Long 6. Raise your leverage one step.",
  },

  // --- Bull cards -----------------------------------------------------------
  {
    id: "buy_the_dip", name: "Buy the Dip", type: "position", rarity: "uncommon", pool: "bull", cost: 1, target: "none",
    effects: [{ op: "openLong", value: 4, valueIfLowCapital: 8 }],
    upgrade: { effects: [{ op: "openLong", value: 6, valueIfLowCapital: 12 }] },
    text: "Open a Long 4. If your Capital is below half, open a Long 8 instead.",
  },
  {
    id: "stampede", name: "Stampede", type: "order", rarity: "rare", pool: "bull", cost: 2, target: "enemy",
    effects: [{ op: "damageFromLongs" }], upgrade: { cost: 1 },
    text: "Deal damage equal to the total value of your Longs. They stay open.",
  },
  {
    id: "to_the_moon", name: "To the Moon", type: "position", rarity: "rare", pool: "bull", cost: 3, target: "none",
    effects: [{ op: "multiplyLongs", factor: 2 }], exhaust: true, upgrade: { cost: 2 },
    text: "Double the value of every open Long. Exhaust.",
  },

  // --- Junk -----------------------------------------------------------------
  {
    id: "fud", name: "FUD", type: "junk", rarity: "junk", pool: "shared", cost: 0, target: "none",
    effects: [], unplayable: true, text: "Unplayable. Clogs your hand.",
  },
  {
    id: "bag", name: "Bag", type: "junk", rarity: "junk", pool: "shared", cost: 0, target: "none",
    effects: [], unplayable: true, heldPenalty: 2, text: "Unplayable. Lose 2 Capital at end of turn while held.",
  },
];

export const CARDS: Readonly<Record<string, CardDef>> = Object.freeze(
  Object.fromEntries(list.map((c) => [c.id, c])),
);

export function getCard(id: string): CardDef {
  const c = CARDS[id];
  if (!c) throw new Error(`Unknown card: ${id}`);
  return c;
}

/** Card cost and effects, taking upgrades into account. */
export function cardStats(id: string, upgraded: boolean): { cost: number; effects: CardDef["effects"] } {
  const c = getCard(id);
  if (!upgraded || !c.upgrade) return { cost: c.cost, effects: c.effects };
  return { cost: c.upgrade.cost ?? c.cost, effects: c.upgrade.effects ?? c.effects };
}

/** Cards that can show up as rewards or in shops for a trader. */
export function rewardPool(trader: string, rarity: "common" | "uncommon" | "rare"): string[] {
  return list
    .filter((c) => c.rarity === rarity && (c.pool === "shared" || c.pool === trader))
    .map((c) => c.id);
}
