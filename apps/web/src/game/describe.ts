import {
  CARD_TYPE_LABELS,
  cardDealsDamage,
  cardKeywords,
  cardText,
  flatEffects,
  liquidationTarget,
  type Effect,
  type Keyword,
  type MarketModifiers,
  cardStats,
  findCard,
  getCard,
  getEnemy,
  getRelic,
  leverage,
  upcomingMove,
  type CardDef,
  type CardInstance,
  type CombatState,
  type EnemyState,
  type Intent,
  type RunState,
} from "@degen/engine";

export interface CardView {
  uid: number;
  id: string;
  name: string;
  type: CardDef["type"];
  /** Plain type name shown on the card (Attack, Defend, Position, Cash Out, Skill, Junk). */
  typeLabel: string;
  rarity: CardDef["rarity"];
  cost: number;
  text: string;
  upgraded: boolean;
  unplayable: boolean;
  needsEnemy: boolean;
  closesPosition: boolean;
  keywords: Keyword[];
  /** Fixed damage on the card is shown multiplied by leverage/FOMO. */
  boosted: boolean;
  /** A combo payoff whose condition is met right now. */
  ready: boolean;
  /** Would kill an enemy if played now (best guess, before enemy Hedge/Block surprises). */
  lethal: boolean;
}

/** The damage multiplier the player has right now: leverage times FOMO. */
export function damageMult(c: CombatState | null): number {
  if (!c) return 1;
  return leverage(c) * (c.statuses.fomo > 0 ? 1.5 : 1);
}

export function cardView(card: CardInstance, run?: RunState): CardView {
  const def = getCard(card.id);
  const { cost, effects } = cardStats(card.id, card.upgraded);
  const c = run?.combat ?? null;
  const mult = damageMult(c);
  const est = c && run ? estimateDamage(run, card) : 0;
  return {
    uid: card.uid,
    id: card.id,
    name: def.name + (card.upgraded ? "+" : ""),
    type: def.type,
    typeLabel: CARD_TYPE_LABELS[def.type],
    rarity: def.rarity,
    cost,
    text: cardText(card.id, card.upgraded, { mult }),
    upgraded: card.upgraded,
    unplayable: !!def.unplayable,
    needsEnemy: def.target === "enemy",
    closesPosition: flatEffects(effects).some((e) => e.op === "closePosition" || e.op === "rollOver"),
    keywords: cardKeywords(card.id, card.upgraded),
    boosted: mult > 1 && cardDealsDamage(card.id, card.upgraded),
    ready: !!(c && run && payoffReady(run, card)),
    lethal: !!c && est > 0 && c.enemies.some((e) => e.alive && est >= e.hp + e.block),
  };
}

/**
 * A rough read of the damage this card would do to one enemy if played now, for the lethal
 * marker. Coin flips count their best side: the marker says "this can kill", not "this will".
 */
export function estimateDamage(run: RunState, card: CardInstance): number {
  const c = run.combat;
  if (!c) return 0;
  const { effects } = cardStats(card.id, card.upgraded);
  const longs = c.positions.filter((p) => p.kind === "long").reduce((s, p) => s + p.value, 0);
  const biggest = c.positions.reduce((m, p) => Math.max(m, p.value), 0);
  const junk = c.hand.filter((uid) => getCard(findCard(run, uid).id).type === "junk").length;
  const one = (e: Effect): number => {
    switch (e.op) {
      case "damage":
        return e.target === "random" ? 0 : e.amount * (e.times ?? 1);
      case "damageFromLongs":
        return longs;
      case "closePosition":
        return (biggest + (e.bonus ?? 0)) * (e.mult ?? 1);
      case "rollOver":
        return biggest;
      case "closeAll": {
        const total = c.positions.filter((p) => !e.kind || p.kind === e.kind).reduce((s, p) => s + p.value, 0);
        return Math.floor(total * e.share);
      }
      case "damageFromHedge":
        return Math.floor(c.hedge * e.share);
      case "damagePerCardPlayed":
        return e.amount * (c.playedThisTurn + 1);
      case "exhaustJunkInHand":
        return (e.damageEach ?? 0) * junk;
      case "coinFlip":
        return Math.max(e.heads.reduce((s, x) => s + one(x), 0), e.tails.reduce((s, x) => s + one(x), 0));
      default:
        return 0;
    }
  };
  return Math.floor(effects.reduce((s, e) => s + one(e), 0) * damageMult(c));
}

/** Combo payoffs light up when what they cash in is on the table. */
function payoffReady(run: RunState, card: CardInstance): boolean {
  const c = run.combat!;
  const { effects } = cardStats(card.id, card.upgraded);
  const flat = flatEffects(effects);
  const has = (op: Effect["op"]) => flat.some((e) => e.op === op);
  const longs = c.positions.some((p) => p.kind === "long");
  const shorts = c.positions.some((p) => p.kind === "short");
  if (has("closePosition") || has("rollOver")) return c.positions.length > 0;
  if (flat.some((e) => e.op === "closeAll" && e.kind === "short")) return shorts;
  if (has("closeAll")) return c.positions.length > 0;
  if (has("damageFromLongs") || has("multiplyLongs")) return longs;
  if (has("damageFromHedge")) return c.hedge >= 10;
  if (has("damagePerCardPlayed")) return c.playedThisTurn >= 2;
  if (flat.some((e) => e.op === "exhaustJunkInHand" && !!e.damageEach)) {
    return c.hand.some((uid) => getCard(findCard(run, uid).id).type === "junk");
  }
  return false;
}

export function handViews(run: RunState): CardView[] {
  const c = run.combat;
  if (!c) return [];
  return c.hand.map((uid) => cardView(findCard(run, uid), run));
}

export const TYPE_COLORS: Record<CardDef["type"], string> = {
  order: "#d23f2b",
  hedge: "#2a4aa8",
  position: "#2f9e64",
  close: "#e0a020",
  play: "#8a4fc0",
  junk: "#5c5c5c",
};

export function enemyName(e: EnemyState): string {
  return getEnemy(e.defId).name;
}

/** Damage the player would take from an attack intent after leverage and FOMO, before Hedge. */
export function incomingDamage(c: CombatState, e: EnemyState, intent: Intent = e.intent): number {
  if (!intent.attack) return 0;
  let per = Math.max(0, intent.attack.damage + e.strength) * leverage(c);
  if (c.statuses.fomo > 0) per *= 1.25;
  return Math.floor(per) * intent.attack.times;
}

/** Dark Pool orders hide their intent unless you hold the Dark Pool Scanner. */
export function intentHidden(relics: readonly string[], e: EnemyState): boolean {
  return !!getEnemy(e.defId).hiddenIntent && !relics.includes("dark_pool_scanner");
}

export function intentLabel(c: CombatState, e: EnemyState, relics: readonly string[] = []): { icon: string; text: string; danger: boolean }[] {
  const it = e.intent;
  const parts: { icon: string; text: string; danger: boolean }[] = [];
  if (intentHidden(relics, e)) return [{ icon: "❓", text: "Hidden order (Dark Pool)", danger: false }];
  if (it.flee) parts.push({ icon: "🏃", text: `Flee, steals ${it.flee.stealCash} Cash`, danger: false });
  if (it.rug) parts.push({ icon: "🧶", text: "Rug: wipes your Hedge", danger: true });
  if (it.liquidate) {
    const t = liquidationTarget(c);
    const safe = !t || c.powers.diamondHands || c.statuses.diamondHands > 0;
    parts.push(
      safe
        ? { icon: "⚠", text: t ? "Liquidate (your positions are protected)" : "Liquidate (you hold no positions)", danger: false }
        : { icon: "⚠", text: `Liquidate your ${t.kind === "long" ? "Long" : "Short"} ${t.value}: Hedge ${c.hedge}/${t.value}`, danger: c.hedge < t.value },
    );
  }
  if (it.leverageUp) parts.push({ icon: "⇧", text: "Forces leverage up", danger: true });
  if (it.attack) {
    const per = Math.floor(incomingDamage(c, e, { ...it, attack: { ...it.attack, times: 1 } }));
    const t = it.attack.times > 1 ? `${per}×${it.attack.times}` : `${per}`;
    parts.push({ icon: "⚔", text: t, danger: true });
  }
  if (it.block) parts.push({ icon: "🛡", text: `${it.block}`, danger: false });
  if (it.strength) parts.push({ icon: "💪", text: `+${it.strength}`, danger: false });
  if (it.addJunk) parts.push({ icon: "🗑", text: `+${it.addJunk.count} ${it.addJunk.card}`, danger: false });
  if (it.panic) parts.push({ icon: "😱", text: `Panic ${it.panic}`, danger: false });
  if (it.stealCash) parts.push({ icon: "💸", text: `Steals ${it.stealCash} Cash`, danger: false });
  if (it.drainHype) parts.push({ icon: "🔋", text: `-${it.drainHype} Hype next turn`, danger: true });
  if (it.heal) parts.push({ icon: "✚", text: `Heals ${it.heal}`, danger: false });
  if (it.shieldAllies) parts.push({ icon: "🛡", text: `Shields allies ${it.shieldAllies}`, danger: false });
  if (it.rallyAllies) parts.push({ icon: "📣", text: `All +${it.rallyAllies} Strength`, danger: false });
  if (it.summon) parts.push({ icon: "➕", text: `Calls in a ${getEnemy(it.summon).name}`, danger: false });
  if (it.rateHike) parts.push({ icon: "🏦", text: `Rate hike: Longs grow ${it.rateHike} slower`, danger: true });
  if (it.swan) parts.push({ icon: "🦢", text: "Swan Event: positions double or vanish", danger: true });
  if (parts.length === 0) parts.push({ icon: "…", text: `${it.move.replace(/_/g, " ")} (no attack)`, danger: false });
  return parts;
}

export function nextMoveName(run: RunState, e: EnemyState): string | null {
  // Dark Pool orders pick each move fresh, so there is no "next" to tip off.
  if (getEnemy(e.defId).hiddenIntent) return null;
  return run.relics.includes("insider_tip") ? upcomingMove(e) : null;
}

/** Fight-wide conditions to show on the HUD. */
export function combatConditions(run: RunState): { icon: string; text: string }[] {
  const c = run.combat;
  if (!c) return [];
  const out: { icon: string; text: string }[] = [];
  if (c.bearMarket) out.push({ icon: "🐻", text: "Bear Market: Longs shrink 3 a turn" });
  if (c.marginSpiral) out.push({ icon: "🌀", text: "Margin Spiral: leverage rises every turn" });
  if (c.rateHike > 0) out.push({ icon: "🏦", text: `Rates up: Longs grow ${c.rateHike} slower` });
  if (c.wild) out.push({ icon: "🌪", text: "Wild market: enemies act unpredictably" });
  if (c.stolenRelic) out.push({ icon: "🫳", text: `Rug Lord has your ${getRelic(c.stolenRelic).name}: pop the Liquidity Pool` });
  if (c.hypeDrain > 0) out.push({ icon: "🔋", text: `-${c.hypeDrain} Hype next turn` });
  return out;
}

export const ROOM_ICONS: Record<string, string> = {
  fight: "⚔",
  elite: "☠",
  shop: "$",
  rest: "☕",
  event: "?",
  market_event: "📈",
  treasure: "◆",
  boss: "♛",
};

export const ROOM_NAMES: Record<string, string> = {
  fight: "Fight",
  elite: "Elite",
  shop: "OTC Desk (shop)",
  rest: "Break Room (rest)",
  event: "Rumor",
  market_event: "Market Event",
  treasure: "Vault",
  boss: "Boss",
};

export const BONUS_LABELS: Record<string, { name: string; text: string }> = {
  capital_15: { name: "Fat Wallet", text: "+15 max Capital." },
  rare_card: { name: "Insider Card", text: "Add a random rare card to your deck." },
  cash_100: { name: "Seed Money", text: "Start with 100 Cash." },
};

/** Plain names and tooltips for statuses and powers shown on the HUD. */
export const STATUS_INFO: Record<string, { name: string; text: string }> = {
  fomo: { name: "FOMO", text: "Deal 50% more damage, take 25% more, until your next turn." },
  panic: { name: "Panic", text: "You draw fewer cards next turn." },
  diamondHands: { name: "Diamond Hands", text: "Your positions can't be liquidated until your next turn." },
};

export const POWER_INFO: Record<string, { name: string; text: string }> = {
  diamondHands: { name: "Diamond Hands", text: "Your positions can't be liquidated this fight." },
  compoundInterest: { name: "Compound Interest", text: "Longs grow 50% faster this fight." },
  copyTrader: { name: "Copy Trader", text: "Every 3rd non-Skill card you play is played twice." },
  algoTrading: { name: "Black Box", text: "Whenever you play a 0-cost card, draw 1." },
  iceberg: { name: "Iceberg", text: "Keep half your Hedge at the start of each turn." },
  luckyStreak: { name: "Lucky Streak", text: "Heads gives 1 Hype, Tails gives 4 Hedge." },
};

/** What today's Market Seed actually does to the run, in plain words. */
export function marketEffects(m: MarketModifiers): { icon: string; text: string }[] {
  const out: { icon: string; text: string }[] = [];
  if (m.volatility === "choppy") out.push({ icon: "〰", text: "Choppy: enemies sometimes switch moves (15% of turns)" });
  if (m.volatility === "wild") out.push({ icon: "🌪", text: "Wild: enemies often switch moves (35%), +25% Cash from fights" });
  if (m.sectorsUp.length) out.push({ icon: "📈", text: `${m.sectorsUp.join(", ")} up: your Longs grow 1 faster` });
  if (m.sectorsDown.length) out.push({ icon: "📉", text: `${m.sectorsDown.join(", ")} down: enemy hits deal 1 more` });
  if (m.bigMover) out.push({ icon: "🚀", text: `${m.bigMover.symbol} moved ${m.bigMover.changePct > 0 ? "+" : ""}${m.bigMover.changePct}%: a Market Event room mid-act` });
  if (out.length === 0) out.push({ icon: "•", text: "Calm market: no special rules today" });
  return out;
}

/** A position's line in the HUD panel. */
export function positionLine(c: CombatState, p: { kind: "long" | "short"; value: number; growthPerTurn: number; protected: boolean }, longBonus: number): string {
  const name = p.kind === "long" ? "Long" : "Short";
  let grow: string;
  if (p.kind === "short") grow = `+${p.growthPerTurn} a turn, +3 per hit you take`;
  else if (c.bearMarket) grow = "shrinks 3 a turn (Bear Market)";
  else {
    const base = c.powers.compoundInterest ? Math.floor(p.growthPerTurn * 1.5) : p.growthPerTurn;
    grow = `+${Math.max(0, base + longBonus - c.rateHike)} a turn`;
  }
  return `${name} ${p.value} · ${grow}${p.protected ? " · protected" : ""}`;
}
