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
    id: "open_long", name: "Open Long", type: "position", rarity: "common", tags: ["trend"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "openLong", value: 4 }], upgrade: { effects: [{ op: "openLong", value: 6 }] },
    text: "Open a Long 4. It grows by 4 at the start of each of your turns.",
  },
  {
    id: "take_profit", name: "Take Profit", type: "close", rarity: "common", tags: ["trend", "squeeze"], pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "closePosition" }, { op: "drawIfLeveraged", minIndex: 1, n: 1 }],
    upgrade: { effects: [{ op: "closePosition", bonus: 4 }, { op: "drawIfLeveraged", minIndex: 1, n: 1 }] },
    text: "Close a position and deal its value as damage. If your leverage is 2x or higher, draw 1 card.",
  },

  // --- Shared commons -------------------------------------------------------
  {
    id: "pump_it", name: "Pump It", type: "order", rarity: "common", pool: "shared", cost: 2, target: "enemy",
    effects: [{ op: "damage", amount: 4, times: 3 }], upgrade: { effects: [{ op: "damage", amount: 5, times: 3 }] },
    text: "Deal 4 damage 3 times.",
  },
  {
    id: "fat_finger", name: "Fat Finger", type: "order", rarity: "common", tags: ["junk"], pool: "shared", cost: 0, target: "none",
    effects: [{ op: "damage", amount: 10, target: "random" }, { op: "addJunk", card: "fud", to: "discard" }],
    upgrade: { effects: [{ op: "damage", amount: 14, target: "random" }, { op: "addJunk", card: "fud", to: "discard" }] },
    text: "Deal 10 damage to a random enemy. Add a FUD to your discard pile.",
  },
  {
    id: "scalp", name: "Scalp", type: "order", rarity: "common", tags: ["chain"], pool: "shared", cost: 0, target: "enemy",
    effects: [{ op: "damage", amount: 3 }], upgrade: { effects: [{ op: "damage", amount: 5 }] },
    text: "Deal 3 damage.",
  },
  {
    id: "quick_flip", name: "Quick Flip", type: "order", rarity: "common", tags: ["chain"], pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 5 }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "damage", amount: 7 }, { op: "draw", n: 1 }] },
    text: "Deal 5 damage. Draw 1 card.",
  },
  {
    id: "stablecoin", name: "Stablecoin", type: "hedge", rarity: "common", tags: ["wall"], pool: "shared", cost: 2, target: "none",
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
    id: "dca", name: "DCA", type: "position", rarity: "common", tags: ["trend"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "addToLongs", amount: 2 }], upgrade: { effects: [{ op: "addToLongs", amount: 3 }] },
    text: "Add 2 to every open Long.",
  },
  {
    id: "big_short", name: "Big Short", type: "position", rarity: "common", tags: ["squeeze"], pool: "whale", cost: 2, target: "none",
    effects: [{ op: "openShort", value: 0, growthPerTurn: 3 }],
    upgrade: { effects: [{ op: "openShort", value: 4, growthPerTurn: 3 }] },
    text: "Open a Short. It grows by 3 each turn and by 3 each time you take damage.",
  },
  {
    id: "panic_sell", name: "Panic Sell", type: "close", rarity: "common", tags: ["trend", "squeeze"], pool: "shared", cost: 0, target: "enemy",
    effects: [{ op: "closeAll", share: 0.5 }], upgrade: { effects: [{ op: "closeAll", share: 0.75 }] },
    text: "Close all positions at half value, dealing that as damage.",
  },
  {
    id: "roll_over", name: "Roll Over", type: "close", rarity: "common", tags: ["trend"], pool: "shared", cost: 1, target: "enemy",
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
    id: "cut_losses", name: "Cut Losses", type: "hedge", rarity: "common", tags: ["junk"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "exhaustJunkInHand", hedgeEach: 4 }, { op: "hedge", amount: 3 }],
    upgrade: { effects: [{ op: "exhaustJunkInHand", hedgeEach: 6 }, { op: "hedge", amount: 5 }] },
    text: "Exhaust every junk card in your hand and gain 4 Hedge for each. Gain 3 Hedge.",
  },

  // --- Shared uncommons -----------------------------------------------------
  {
    id: "diamond_hands", name: "Diamond Hands", type: "play", rarity: "uncommon", tags: ["trend"], pool: "shared", cost: 2, target: "none",
    effects: [{ op: "power", power: "diamondHands" }], upgrade: { cost: 1 },
    text: "For the rest of the fight, your positions can't be liquidated.",
  },
  {
    id: "compound_interest", name: "Compound Interest", type: "play", rarity: "uncommon", tags: ["trend"], pool: "shared", cost: 3, target: "none",
    effects: [{ op: "power", power: "compoundInterest" }], upgrade: { cost: 2 },
    text: "For the rest of the fight, Longs grow 50% faster.",
  },
  {
    id: "copy_trader", name: "Copy Trader", type: "play", rarity: "uncommon", tags: ["chain"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "power", power: "copyTrader" }], upgrade: { cost: 0 },
    text: "For the rest of the fight, every 3rd non-Skill card you play is played twice.",
  },
  {
    id: "whale_alert", name: "Whale Alert", type: "order", rarity: "uncommon", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "damage", amount: 8, target: "all" }], upgrade: { effects: [{ op: "damage", amount: 11, target: "all" }] },
    text: "Deal 8 damage to every enemy.",
  },
  {
    id: "hodl", name: "HODL", type: "hedge", rarity: "uncommon", tags: ["trend", "squeeze"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "hedgeFromPositions", flat: 4, max: 24 }], upgrade: { effects: [{ op: "hedgeFromPositions", flat: 8, max: 30 }] },
    text: "Gain 4 Hedge plus half the value of your open positions (max 24).",
  },
  {
    id: "leveraged_long", name: "Leveraged Long", type: "position", rarity: "uncommon", tags: ["trend", "leverage"], pool: "shared", cost: 2, target: "none",
    effects: [{ op: "openLong", value: 6 }, { op: "shiftLeverage", dir: "up" }],
    upgrade: { effects: [{ op: "openLong", value: 9 }, { op: "shiftLeverage", dir: "up" }] },
    text: "Open a Long 6. Raise your leverage one step.",
  },

  // --- Bull cards -----------------------------------------------------------
  {
    id: "buy_the_dip", name: "Buy the Dip", type: "position", rarity: "uncommon", tags: ["trend"], pool: "bull", cost: 1, target: "none",
    effects: [{ op: "openLong", value: 4, valueIfLowCapital: 8 }],
    upgrade: { effects: [{ op: "openLong", value: 6, valueIfLowCapital: 12 }] },
    text: "Open a Long 4. If your Capital is below half, open a Long 8 instead.",
  },
  {
    id: "stampede", name: "Stampede", type: "order", rarity: "uncommon", tags: ["trend"], pool: "bull", cost: 2, target: "enemy",
    effects: [{ op: "damageFromLongs" }], upgrade: { cost: 1 },
    text: "Deal damage equal to the total value of your Longs. They stay open.",
  },
  {
    id: "to_the_moon", name: "To the Moon", type: "position", rarity: "rare", tags: ["trend"], pool: "bull", cost: 3, target: "none",
    effects: [{ op: "multiplyLongs", factor: 2 }], exhaust: true, upgrade: { cost: 2 },
    text: "Double the value of every open Long. Exhaust.",
  },

  // --- Shared Act 2-3 cards -------------------------------------------------
  {
    id: "flash_crash", name: "Flash Crash", type: "order", rarity: "uncommon", pool: "shared", cost: 2, target: "none",
    effects: [{ op: "damage", amount: 12, target: "all" }, { op: "addJunk", card: "fud", to: "discard" }],
    upgrade: { effects: [{ op: "damage", amount: 16, target: "all" }, { op: "addJunk", card: "fud", to: "discard" }] },
    text: "Deal 12 damage to every enemy. Add a FUD to your discard pile.",
  },
  {
    id: "margin_relief", name: "Margin Relief", type: "hedge", rarity: "common", tags: ["leverage"], pool: "shared", cost: 1, target: "none",
    effects: [{ op: "shiftLeverage", dir: "down" }, { op: "hedge", amount: 7 }],
    upgrade: { effects: [{ op: "shiftLeverage", dir: "down" }, { op: "hedge", amount: 10 }] },
    text: "Lower your leverage one step. Gain 7 Hedge.",
  },
  {
    id: "circuit_breaker", name: "Circuit Breaker", type: "hedge", rarity: "uncommon", tags: ["leverage"], pool: "shared", cost: 2, target: "none",
    effects: [{ op: "hedge", amount: 10 }, { op: "status", status: "diamondHands", turns: 1 }],
    upgrade: { effects: [{ op: "hedge", amount: 14 }, { op: "status", status: "diamondHands", turns: 1 }] },
    text: "Gain 10 Hedge. Your positions can't be liquidated until your next turn.",
  },
  {
    id: "dead_cat_bounce", name: "Dead Cat Bounce", type: "order", rarity: "common", pool: "shared", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 9 }], upgrade: { effects: [{ op: "damage", amount: 12 }] },
    text: "Deal 9 damage.",
  },

  // --- Quant cards ----------------------------------------------------------
  {
    id: "algorithm", name: "Algorithm", type: "order", rarity: "starter", tags: ["chain"], pool: "quant", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 4 }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "damage", amount: 6 }, { op: "draw", n: 1 }] },
    text: "Deal 4 damage. Draw 1 card.",
  },
  {
    id: "arbitrage", name: "Arbitrage", type: "order", rarity: "starter", tags: ["chain"], pool: "quant", cost: 0, target: "enemy",
    effects: [{ op: "damage", amount: 3 }, { op: "hedge", amount: 3 }],
    upgrade: { effects: [{ op: "damage", amount: 4 }, { op: "hedge", amount: 4 }] },
    text: "Deal 3 damage. Gain 3 Hedge.",
  },
  {
    id: "high_frequency", name: "High Frequency", type: "order", rarity: "uncommon", tags: ["chain"], pool: "quant", cost: 1, target: "enemy",
    effects: [{ op: "damagePerCardPlayed", amount: 3 }], upgrade: { effects: [{ op: "damagePerCardPlayed", amount: 4 }] },
    text: "Deal 3 damage for every card you've played this turn, this one included.",
  },
  {
    id: "sharpe_ratio", name: "Sharpe Ratio", type: "hedge", rarity: "common", pool: "quant", cost: 1, target: "none",
    effects: [{ op: "hedge", amount: 4 }, { op: "gainHype", n: 1 }],
    upgrade: { effects: [{ op: "hedge", amount: 6 }, { op: "gainHype", n: 1 }] },
    text: "Gain 4 Hedge and 1 Hype.",
  },
  {
    id: "latency_arb", name: "Latency Arb", type: "order", rarity: "common", tags: ["chain"], pool: "quant", cost: 0, target: "enemy",
    effects: [{ op: "damage", amount: 4 }], upgrade: { effects: [{ op: "damage", amount: 4 }, { op: "draw", n: 1 }] },
    text: "Deal 4 damage.",
  },
  {
    id: "black_box", name: "Black Box", type: "play", rarity: "uncommon", tags: ["chain"], pool: "quant", cost: 1, target: "none",
    effects: [{ op: "power", power: "algoTrading" }], upgrade: { cost: 0 },
    text: "For the rest of the fight, whenever you play a 0-cost card, draw 1.",
  },
  {
    id: "flash_loan", name: "Flash Loan", type: "play", rarity: "rare", tags: ["chain"], pool: "quant", cost: 0, target: "none",
    effects: [{ op: "gainHype", n: 2 }, { op: "draw", n: 2 }], exhaust: true,
    upgrade: { effects: [{ op: "gainHype", n: 3 }, { op: "draw", n: 2 }] },
    text: "Gain 2 Hype. Draw 2 cards. Exhaust.",
  },
  {
    id: "overfit", name: "Overfit", type: "play", rarity: "rare", tags: ["chain"], pool: "quant", cost: 1, target: "none",
    effects: [{ op: "draw", n: 4 }, { op: "addJunk", card: "fud", to: "discard" }],
    upgrade: { cost: 0 },
    text: "Draw 4 cards. Add a FUD to your discard pile.",
  },

  // --- Degen cards ----------------------------------------------------------
  {
    id: "yolo", name: "YOLO", type: "order", rarity: "starter", tags: ["leverage"], pool: "degen", cost: 1, target: "enemy",
    effects: [{ op: "shiftLeverage", dir: "up" }, { op: "damage", amount: 5 }],
    upgrade: { effects: [{ op: "shiftLeverage", dir: "up" }, { op: "damage", amount: 8 }] },
    text: "Raise your leverage one step, then deal 5 damage.",
  },
  {
    id: "coin_flip", name: "Coin Flip", type: "order", rarity: "starter", tags: ["flip"], pool: "degen", cost: 1, target: "enemy",
    effects: [{ op: "coinFlip", heads: [{ op: "damage", amount: 13 }], tails: [{ op: "hedge", amount: 8 }] }],
    upgrade: { effects: [{ op: "coinFlip", heads: [{ op: "damage", amount: 17 }], tails: [{ op: "hedge", amount: 11 }] }] },
    text: "Heads: deal 13 damage. Tails: gain 8 Hedge.",
  },
  {
    id: "ape_in", name: "Ape In", type: "order", rarity: "uncommon", tags: ["junk"], pool: "degen", cost: 1, target: "enemy",
    effects: [{ op: "exhaustJunkInHand", hedgeEach: 0, damageEach: 9 }, { op: "damage", amount: 4 }],
    upgrade: { effects: [{ op: "exhaustJunkInHand", hedgeEach: 0, damageEach: 12 }, { op: "damage", amount: 6 }] },
    text: "Exhaust every junk card in your hand and deal 9 damage for each. Deal 4 damage.",
  },
  {
    id: "degen_play", name: "Degen Play", type: "play", rarity: "common", tags: ["junk", "chain"], pool: "degen", cost: 0, target: "none",
    effects: [{ op: "gainHype", n: 1 }, { op: "addJunk", card: "fud", to: "discard" }],
    upgrade: { effects: [{ op: "gainHype", n: 1 }, { op: "draw", n: 1 }, { op: "addJunk", card: "fud", to: "discard" }] },
    text: "Gain 1 Hype. Add a FUD to your discard pile.",
  },
  {
    id: "moonshot", name: "Moonshot", type: "order", rarity: "common", tags: ["flip"], pool: "degen", cost: 1, target: "enemy",
    effects: [{ op: "coinFlip", heads: [{ op: "damage", amount: 20 }], tails: [{ op: "damage", amount: 2 }] }],
    upgrade: { effects: [{ op: "coinFlip", heads: [{ op: "damage", amount: 26 }], tails: [{ op: "damage", amount: 4 }] }] },
    text: "Heads: deal 20 damage. Tails: deal 2.",
  },
  {
    id: "max_leverage", name: "Max Leverage", type: "play", rarity: "rare", tags: ["leverage"], pool: "degen", cost: 1, target: "none",
    effects: [{ op: "setLeverage", index: 2 }, { op: "hedge", amount: 10 }], exhaust: true,
    upgrade: { effects: [{ op: "setLeverage", index: 2 }, { op: "hedge", amount: 16 }] },
    text: "Set your leverage to 3x. Gain 10 Hedge. Exhaust.",
  },
  {
    id: "double_or_nothing", name: "Double or Nothing", type: "position", rarity: "rare", tags: ["flip", "trend"], pool: "degen", cost: 1, target: "none",
    effects: [{ op: "coinFlip", heads: [{ op: "multiplyLongs", factor: 2 }], tails: [{ op: "loseLongs" }] }], upgrade: { cost: 0 },
    text: "Heads: double every open Long. Tails: lose them all.",
  },

  // --- Whale cards ----------------------------------------------------------
  {
    id: "wall_of_money", name: "Wall of Money", type: "hedge", rarity: "starter", tags: ["wall"], pool: "whale", cost: 2, target: "none",
    effects: [{ op: "hedge", amount: 14 }], upgrade: { effects: [{ op: "hedge", amount: 19 }] },
    text: "Gain 14 Hedge.",
  },
  {
    id: "spoof", name: "Spoof", type: "hedge", rarity: "common", pool: "whale", cost: 1, target: "enemy",
    effects: [{ op: "hedge", amount: 5 }, { op: "weaken", amount: 3 }],
    upgrade: { effects: [{ op: "hedge", amount: 7 }, { op: "weaken", amount: 4 }] },
    text: "Gain 5 Hedge. The enemy loses 3 Strength.",
  },
  {
    id: "absorb", name: "Absorb", type: "hedge", rarity: "common", tags: ["squeeze"], pool: "whale", cost: 1, target: "none",
    effects: [{ op: "hedge", amount: 6 }, { op: "addToShorts", amount: 2 }],
    upgrade: { effects: [{ op: "hedge", amount: 8 }, { op: "addToShorts", amount: 3 }] },
    text: "Gain 6 Hedge. Add 2 to every open Short.",
  },
  {
    id: "short_ladder", name: "Short Ladder", type: "position", rarity: "uncommon", tags: ["squeeze"], pool: "whale", cost: 1, target: "none",
    effects: [{ op: "addToShorts", amount: 5 }], upgrade: { effects: [{ op: "addToShorts", amount: 8 }] },
    text: "Add 5 to every open Short.",
  },
  {
    id: "iceberg_order", name: "Iceberg Order", type: "play", rarity: "uncommon", tags: ["wall"], pool: "whale", cost: 2, target: "none",
    effects: [{ op: "power", power: "iceberg" }], upgrade: { cost: 1 },
    text: "For the rest of the fight, keep half your Hedge at the start of each turn.",
  },
  {
    id: "market_mover", name: "Market Mover", type: "order", rarity: "rare", tags: ["wall"], pool: "whale", cost: 2, target: "enemy",
    effects: [{ op: "damageFromHedge", share: 1, spend: 0.5 }], upgrade: { cost: 1 },
    text: "Deal damage equal to your Hedge, then lose half of it.",
  },
  {
    id: "short_squeeze", name: "Short Squeeze", type: "close", rarity: "uncommon", tags: ["squeeze"], pool: "whale", cost: 1, target: "enemy",
    effects: [{ op: "closeAll", share: 1.5, kind: "short" }], upgrade: { effects: [{ op: "closeAll", share: 2, kind: "short" }] },
    text: "Close every Short and deal 150% of their value as damage.",
  },

  {
    id: "bull_run", name: "Bull Run", type: "position", rarity: "common", tags: ["trend"], pool: "bull", cost: 1, target: "none",
    effects: [{ op: "addToLongs", amount: 3 }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "addToLongs", amount: 4 }, { op: "draw", n: 1 }] },
    text: "Add 3 to every open Long. Draw 1 card.",
  },
  {
    id: "golden_cross", name: "Golden Cross", type: "position", rarity: "uncommon", tags: ["trend"], pool: "bull", cost: 1, target: "none",
    effects: [{ op: "openLong", value: 5 }, { op: "hedge", amount: 5 }],
    upgrade: { effects: [{ op: "openLong", value: 7 }, { op: "hedge", amount: 7 }] },
    text: "Open a Long 5. Gain 5 Hedge.",
  },
  {
    id: "horn_charge", name: "Horn Charge", type: "order", rarity: "common", pool: "bull", cost: 1, target: "enemy",
    effects: [{ op: "damage", amount: 4, times: 2 }], upgrade: { effects: [{ op: "damage", amount: 6, times: 2 }] },
    text: "Deal 4 damage twice.",
  },

  // --- Combo cards (rules 0.4.0) ---------------------------------------------
  {
    id: "mean_reversion", name: "Mean Reversion", type: "close", rarity: "uncommon", tags: ["chain", "trend"], pool: "quant", cost: 0, target: "enemy",
    effects: [{ op: "closePosition" }, { op: "draw", n: 1 }],
    upgrade: { effects: [{ op: "closePosition", bonus: 3 }, { op: "draw", n: 1 }] },
    text: "Close a position and deal its value as damage. Draw 1 card.",
  },
  {
    id: "confirmation_signal", name: "Confirmation Signal", type: "hedge", rarity: "common", tags: ["chain"], pool: "quant", cost: 1, target: "none",
    effects: [{ op: "hedge", amount: 6 }, { op: "doubleNext" }],
    upgrade: { effects: [{ op: "hedge", amount: 9 }, { op: "doubleNext" }] },
    text: "Gain 6 Hedge. The next non-Skill card you play this turn is played twice.",
  },
  {
    id: "pump_and_dump", name: "Pump and Dump", type: "close", rarity: "uncommon", tags: ["flip", "trend"], pool: "degen", cost: 1, target: "enemy",
    effects: [{ op: "coinFlip", heads: [{ op: "closePosition", mult: 2 }], tails: [{ op: "closePosition", mult: 0 }] }],
    upgrade: { cost: 0 },
    text: "Close a position. Heads: deal double its value as damage. Tails: deal nothing.",
  },
  {
    id: "shill", name: "Shill", type: "play", rarity: "common", tags: ["junk"], pool: "degen", cost: 0, target: "none",
    effects: [{ op: "addJunk", card: "fud", to: "hand", count: 2 }, { op: "gainHype", n: 1 }], exhaust: true,
    upgrade: { effects: [{ op: "addJunk", card: "fud", to: "hand", count: 2 }, { op: "gainHype", n: 2 }] },
    text: "Add 2 FUD to your hand. Gain 1 Hype. Exhaust.",
  },
  {
    id: "lucky_streak", name: "Lucky Streak", type: "play", rarity: "uncommon", tags: ["flip"], pool: "degen", cost: 1, target: "none",
    effects: [{ op: "power", power: "luckyStreak" }], upgrade: { cost: 0 },
    text: "For the rest of the fight, each Heads gives you 1 Hype and each Tails gives you 4 Hedge.",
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

/** Combo tags on a card. */
export function cardTags(id: string): readonly string[] {
  return getCard(id).tags ?? [];
}

/** Cards that can show up as rewards or in shops for a trader. */
export function rewardPool(trader: string, rarity: "common" | "uncommon" | "rare"): string[] {
  return list
    .filter((c) => c.rarity === rarity && (c.pool === "shared" || c.pool === trader))
    .map((c) => c.id);
}
