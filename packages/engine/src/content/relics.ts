import type { RelicDef, TraderDef } from "../types.js";

const relics: RelicDef[] = [
  { id: "lucky_horn", name: "Lucky Horn", rarity: "starter", text: "Your first Long each fight opens at double value." },
  { id: "diamond_hands_glove", name: "Diamond Hands Glove", rarity: "common", text: "Your first position each fight can't be liquidated." },
  { id: "stop_loss", name: "Stop Loss", rarity: "uncommon", text: "Damage you take at 5x leverage is capped at 20 per hit." },
  { id: "insider_tip", name: "Insider Tip", rarity: "uncommon", text: "See enemy intents 2 turns ahead." },
  { id: "bag_holder", name: "Bag Holder", rarity: "common", text: "Junk cards give 3 Hedge when drawn." },
  { id: "paper_shredder", name: "Paper Shredder", rarity: "uncommon", text: "Whenever you exhaust a card, draw 2." },
  { id: "deep_pockets", name: "Deep Pockets", rarity: "common", text: "Start each fight with 10 Hedge." },
  { id: "golden_parachute", name: "Golden Parachute", rarity: "common", text: "Heal 6 Capital after each fight." },
  { id: "energy_drink", name: "Energy Drink", rarity: "common", text: "Gain 1 extra Hype on the first turn of each fight." },
  { id: "seed_round", name: "Seed Round", rarity: "rare", text: "Start each fight with a Long 3 open." },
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
  },
});

export function getTrader(id: string): TraderDef {
  const t = TRADERS[id];
  if (!t) throw new Error(`Unknown trader: ${id}`);
  return t;
}
