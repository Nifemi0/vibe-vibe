import type { RelicDef, TraderDef } from "../types.js";

const relics: RelicDef[] = [
  { id: "lucky_horn", name: "Lucky Horn", rarity: "starter", text: "Your first Long each fight opens at double value." },
  { id: "backtest", name: "Backtest", rarity: "starter", text: "See the top 3 cards of your draw pile at all times." },
  { id: "lucky_dice", name: "Lucky Dice", rarity: "starter", text: "Once per fight, re-roll an enemy's intent." },
  { id: "whale_wallet", name: "Whale Wallet", rarity: "starter", text: "Start each fight with 10 Hedge. Your Shorts start 2 higher." },
  { id: "diamond_hands_glove", name: "Diamond Hands Glove", rarity: "common", text: "Your first position each fight can't be liquidated." },
  { id: "stop_loss", name: "Stop Loss", rarity: "uncommon", text: "Damage you take at 5x leverage is capped at 20 per hit." },
  { id: "insider_tip", name: "Insider Tip", rarity: "uncommon", text: "See enemy intents 2 turns ahead." },
  { id: "bag_holder", name: "Bag Holder", rarity: "common", text: "Junk cards give 3 Hedge when drawn." },
  { id: "paper_shredder", name: "Paper Shredder", rarity: "uncommon", text: "Whenever you exhaust a card, draw 2." },
  { id: "deep_pockets", name: "Deep Pockets", rarity: "common", text: "Start each fight with 10 Hedge." },
  { id: "golden_parachute", name: "Golden Parachute", rarity: "common", text: "Heal 6 Capital after each fight." },
  { id: "energy_drink", name: "Energy Drink", rarity: "common", text: "Gain 1 extra Hype on the first turn of each fight." },
  { id: "seed_round", name: "Seed Round", rarity: "rare", text: "Start each fight with a Long 3 open." },
  { id: "cold_wallet", name: "Cold Wallet", rarity: "common", text: "The first time an enemy would take your Cash each fight, it gets nothing." },
  { id: "dark_pool_scanner", name: "Dark Pool Scanner", rarity: "uncommon", text: "Hidden enemy intents are revealed." },
  { id: "margin_buffer", name: "Margin Buffer", rarity: "uncommon", text: "Enemies can't raise your leverage." },
  { id: "circuit_fuse", name: "Circuit Fuse", rarity: "rare", text: "Once per fight, a hit that would drop you to 0 Capital leaves you at 1." },
];

export const RELICS: Readonly<Record<string, RelicDef>> = Object.freeze(
  Object.fromEntries(relics.map((r) => [r.id, r])),
);

export function getRelic(id: string): RelicDef {
  const r = RELICS[id];
  if (!r) throw new Error(`Unknown relic: ${id}`);
  return r;
}

/** Relics that can drop in a run (not starters). */
export const DROPPABLE_RELICS: readonly string[] = relics.filter((r) => r.rarity !== "starter").map((r) => r.id);

export const TRADERS: Readonly<Record<string, TraderDef>> = Object.freeze({
  bull: {
    id: "bull",
    name: "The Bull",
    capital: 70,
    startingRelic: "lucky_horn",
    startingDeck: [
      "market_order", "market_order", "market_order", "market_order",
      "hedge", "hedge", "hedge", "hedge",
      "open_long", "take_profit",
    ],
    style: "Build big Longs, cash out at the perfect moment.",
  },
  quant: {
    id: "quant",
    name: "The Quant",
    capital: 64,
    startingRelic: "backtest",
    startingDeck: [
      "market_order", "market_order", "market_order",
      "hedge", "hedge", "hedge", "hedge",
      "algorithm", "algorithm", "arbitrage",
    ],
    style: "Draw, combos and zero-cost chains. Sees what's coming.",
  },
  degen: {
    id: "degen",
    name: "The Degen",
    capital: 65,
    startingRelic: "lucky_dice",
    startingDeck: [
      "market_order", "market_order", "market_order", "market_order",
      "hedge", "hedge", "hedge", "hedge",
      "yolo", "coin_flip",
    ],
    style: "Coin flips, high leverage, junk turned into damage.",
  },
  whale: {
    id: "whale",
    name: "The Whale",
    capital: 85,
    startingRelic: "whale_wallet",
    startingDeck: [
      "market_order", "market_order", "market_order", "market_order",
      "hedge", "hedge", "hedge", "hedge",
      "big_short", "wall_of_money",
    ],
    style: "Slow and tanky. Huge Shorts that grow as you soak up hits.",
  },
});

export const TRADER_IDS = Object.keys(TRADERS) as TraderDef["id"][];

export function getTrader(id: string): TraderDef {
  const t = TRADERS[id];
  if (!t) throw new Error(`Unknown trader: ${id}`);
  return t;
}
