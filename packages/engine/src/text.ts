import { LEVERAGE_STEPS } from "./combat.js";
import { cardStats, getCard } from "./content/cards.js";
import type { CardType, Effect, PlayerStatus, PowerId } from "./types.js";

/**
 * Card rules text, generated from the card's effects so it can never drift from the numbers
 * (upgrades included). `mult` is the damage multiplier in play right now (leverage, FOMO):
 * fixed damage numbers are shown already multiplied, as the card will actually deal them.
 */
export function cardText(id: string, upgraded: boolean, opts: { mult?: number } = {}): string {
  const def = getCard(id);
  if (def.unplayable) return junkText(id);
  const { effects } = cardStats(id, upgraded);
  const mult = opts.mult ?? 1;
  const parts = effects.map((e) => sentence(effect(e, mult)));
  if (def.exhaust) parts.push("Exhaust.");
  return parts.join(" ");
}

function junkText(id: string): string {
  const def = getCard(id);
  if (def.heldPenalty) return `Unplayable. Lose ${def.heldPenalty} Capital at end of turn while held.`;
  if (def.heldLeverageUp) return "Unplayable. Raises your leverage one step at end of turn while held.";
  return "Unplayable. Clogs your hand.";
}

const sentence = (s: string) => (s.endsWith(".") ? s : `${s}.`);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dmg = (n: number, mult: number) => Math.floor(n * mult);

function share(x: number): string {
  if (x === 0.5) return "half";
  if (x === 1) return "all";
  if (x === 2) return "double";
  return `${Math.round(x * 100)}%`;
}

const STATUS_TEXT: Record<PlayerStatus, string> = {
  fomo: "Gain FOMO until your next turn (deal 50% more damage, take 25% more)",
  diamondHands: "Your positions can't be liquidated until your next turn",
  panic: "Draw fewer cards next turn",
};

const POWER_TEXT: Record<PowerId, string> = {
  diamondHands: "For the rest of the fight, your positions can't be liquidated",
  compoundInterest: "For the rest of the fight, Longs grow 50% faster",
  copyTrader: "For the rest of the fight, every 3rd non-Skill card you play is played twice",
  algoTrading: "For the rest of the fight, whenever you play a 0-cost card, draw 1",
  iceberg: "For the rest of the fight, keep half your Hedge at the start of each turn",
  luckyStreak: "For the rest of the fight, each Heads gives you 1 Hype and each Tails gives you 4 Hedge",
};

function effect(e: Effect, mult: number): string {
  switch (e.op) {
    case "damage": {
      const n = dmg(e.amount, mult);
      const who = e.target === "all" ? " to every enemy" : e.target === "random" ? " to a random enemy" : "";
      const times = (e.times ?? 1) > 1 ? (e.times === 2 ? " twice" : ` ${e.times} times`) : "";
      return `Deal ${n} damage${who}${times}`;
    }
    case "damageFromLongs":
      return "Deal damage equal to the total value of your Longs. They stay open";
    case "hedge":
      return `Gain ${e.amount} Hedge`;
    case "hedgeFromPositions":
      return `Gain ${e.flat} Hedge plus half the value of your open positions (max ${e.max})`;
    case "retainHedge":
      return `Keep ${share(e.share)} your Hedge next turn`;
    case "openLong": {
      const base = `Open a Long ${e.value}. It grows by ${e.value} each turn`;
      return e.valueIfLowCapital !== undefined
        ? `${base}. If your Capital is below half, open a Long ${e.valueIfLowCapital} instead`
        : base;
    }
    case "openShort":
      return `Open a Short${e.value ? ` ${e.value}` : ""}. It grows by ${e.growthPerTurn} each turn and by 3 each time you take damage`;
    case "addToLongs":
      return `Add ${e.amount} to every open Long`;
    case "multiplyLongs":
      return e.factor === 2 ? "Double the value of every open Long" : `Multiply every open Long by ${e.factor}`;
    case "closePosition": {
      const m = e.mult ?? 1;
      if (m === 0) return "Close a position for nothing";
      const bonus = e.bonus ? ` plus ${e.bonus}` : "";
      const how = m === 1 ? "its value" : m === 2 ? "double its value" : `${m}x its value`;
      return `Close a position and deal ${how}${bonus} as damage`;
    }
    case "closeAll": {
      const what = e.kind === "short" ? "every Short" : e.kind === "long" ? "every Long" : "every position";
      return e.share === 1
        ? `Close ${what} and deal their total value as damage`
        : `Close ${what} and deal ${share(e.share)} their total value as damage`;
    }
    case "damageFromHedge":
      return e.spend
        ? `Deal damage equal to ${e.share === 1 ? "" : `${share(e.share)} `}your Hedge, then lose ${share(e.spend)} of it`
        : `Deal damage equal to ${e.share === 1 ? "" : `${share(e.share)} `}your Hedge. You keep the Hedge`;
    case "damagePerCardPlayed":
      return `Deal ${dmg(e.amount, mult)} damage for every card you've played this turn, this one included`;
    case "addToShorts":
      return `Add ${e.amount} to every open Short`;
    case "setLeverage":
      return `Set your leverage to ${LEVERAGE_STEPS[e.index]}x`;
    case "coinFlip": {
      const side = (fx: Effect[]) => fx.map((x) => lowerFirst(effect(x, mult))).join(" and ");
      return `Flip a coin. Heads: ${side(e.heads)}. Tails: ${side(e.tails)}`;
    }
    case "loseLongs":
      return "Lose every open Long";
    case "rollOver":
      return "Close a position, deal its value as damage, and open a new Long at that value";
    case "draw":
      return `Draw ${plural(e.n, "card")}`;
    case "drawIfLeveraged":
      return `If your leverage is ${LEVERAGE_STEPS[e.minIndex]}x or higher, draw ${plural(e.n, "card")}`;
    case "doubleNext":
      return "The next non-Skill card you play this turn is played twice";
    case "gainHype":
      return `Gain ${e.n} Hype`;
    case "weaken":
      return `The enemy loses ${e.amount} Strength`;
    case "status":
      return STATUS_TEXT[e.status];
    case "power":
      return POWER_TEXT[e.power];
    case "addJunk": {
      const n = e.count ?? 1;
      const what = n === 1 ? `a ${junkName(e.card)}` : `${n} ${junkName(e.card)}`;
      if (e.to === "deck") return `Add ${what} to your deck for the rest of the run`;
      return `Add ${what} to your ${e.to === "hand" ? "hand" : "discard pile"}`;
    }
    case "exhaustJunkInHand": {
      const gains = [
        e.hedgeEach ? `gain ${e.hedgeEach} Hedge` : "",
        e.damageEach ? `deal ${dmg(e.damageEach, mult)} damage` : "",
      ].filter(Boolean);
      return `Exhaust every junk card in your hand${gains.length ? ` and ${gains.join(" and ")} for each` : ""}`;
    }
    case "shiftLeverage":
      return `${e.dir === "up" ? "Raise" : "Lower"} your leverage one step`;
  }
}

function junkName(id: string): string {
  return getCard(id).name;
}

// ---------------------------------------------------------------------------
// Keywords
// ---------------------------------------------------------------------------

export interface Keyword {
  term: string;
  text: string;
}

export const KEYWORDS: Readonly<Record<string, string>> = Object.freeze({
  Capital: "Your health. Hit 0 and the run is over.",
  Hype: "Your energy. You get 3 each turn to play cards.",
  Hedge: "Block. Soaks up damage, then is gone at the start of your next turn.",
  Leverage: "1x, 2x or 3x. Multiplies the damage you deal AND the damage you take.",
  Long: "A position that grows every turn. It only hurts enemies when you close it.",
  Short: "A position that grows every turn and every time you take damage. Close it to deal its value.",
  Close: "Cash out a position: it's removed and deals its value as damage.",
  Liquidate: "An enemy move: wipes your positions unless your Hedge is at least their total value.",
  Exhaust: "Removed for the rest of this fight after you play it.",
  FOMO: "Deal 50% more damage and take 25% more until your next turn.",
  Strength: "Added to every hit an enemy makes. Lowering it weakens their attacks.",
  Junk: "Clutter cards. Most can't be played; some hurt you while you hold them.",
  "Coin flip": "50/50. Heads or Tails decides which effect happens.",
  Skill: "A purple card that changes the rules instead of attacking or defending.",
});

/** Keywords a card uses, for its tooltip. */
export function cardKeywords(id: string, upgraded: boolean): Keyword[] {
  const def = getCard(id);
  const terms = new Set<string>();
  const walk = (fx: Effect[]) => {
    for (const e of fx) {
      switch (e.op) {
        case "openLong": case "addToLongs": case "multiplyLongs": case "damageFromLongs": case "loseLongs":
          terms.add("Long"); break;
        case "openShort": case "addToShorts":
          terms.add("Short"); break;
        case "closePosition": case "closeAll": case "rollOver":
          terms.add("Close"); break;
        case "hedge": case "hedgeFromPositions": case "retainHedge": case "damageFromHedge":
          terms.add("Hedge"); break;
        case "setLeverage": case "shiftLeverage": case "drawIfLeveraged":
          terms.add("Leverage"); break;
        case "gainHype":
          terms.add("Hype"); break;
        case "weaken":
          terms.add("Strength"); break;
        case "status":
          if (e.status === "fomo") terms.add("FOMO");
          if (e.status === "diamondHands") terms.add("Liquidate");
          break;
        case "power":
          if (e.power === "diamondHands") terms.add("Liquidate");
          break;
        case "addJunk": case "exhaustJunkInHand":
          terms.add("Junk"); break;
        case "coinFlip":
          terms.add("Coin flip");
          walk(e.heads);
          walk(e.tails);
          break;
      }
    }
  };
  walk(cardStats(id, upgraded).effects);
  if (def.exhaust) terms.add("Exhaust");
  if (def.type === "junk") terms.add("Junk");
  if (def.type === "play") terms.add("Skill");
  return [...terms].map((term) => ({ term, text: KEYWORDS[term]! }));
}

/** Plain names for card types (the data keeps the trading-flavored ids). */
export const CARD_TYPE_LABELS: Readonly<Record<CardType, string>> = Object.freeze({
  order: "Attack",
  hedge: "Defend",
  position: "Position",
  close: "Cash Out",
  play: "Skill",
  junk: "Junk",
});

/** True if the card deals damage the leverage multiplier changes. */
export function cardDealsDamage(id: string, upgraded: boolean): boolean {
  const ops = new Set<Effect["op"]>(["damage", "damageFromLongs", "closePosition", "closeAll", "damageFromHedge", "damagePerCardPlayed", "rollOver", "exhaustJunkInHand"]);
  const walk = (fx: Effect[]): boolean => fx.some((e) => (e.op === "coinFlip" ? walk(e.heads) || walk(e.tails) : ops.has(e.op) && (e.op !== "exhaustJunkInHand" || !!e.damageEach)));
  return walk(cardStats(id, upgraded).effects);
}
