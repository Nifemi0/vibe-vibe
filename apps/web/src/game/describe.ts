import {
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
  rarity: CardDef["rarity"];
  cost: number;
  text: string;
  upgraded: boolean;
  unplayable: boolean;
  needsEnemy: boolean;
  closesPosition: boolean;
}

export function cardView(card: CardInstance): CardView {
  const def = getCard(card.id);
  const { cost, effects } = cardStats(card.id, card.upgraded);
  return {
    uid: card.uid,
    id: card.id,
    name: def.name + (card.upgraded ? "+" : ""),
    type: def.type,
    rarity: def.rarity,
    cost,
    text: card.upgraded && def.upgrade ? upgradedText(def, effects) : def.text,
    upgraded: card.upgraded,
    unplayable: !!def.unplayable,
    needsEnemy: def.target === "enemy",
    closesPosition: effects.some((e) => e.op === "closePosition" || e.op === "rollOver"),
  };
}

/** Card text is written for the base card; patch the first number that the upgrade changes. */
function upgradedText(def: CardDef, effects: CardDef["effects"]): string {
  const base = def.effects;
  let text = def.text;
  for (let i = 0; i < Math.min(base.length, effects.length); i++) {
    const a = base[i] as Record<string, unknown>;
    const b = effects[i] as Record<string, unknown>;
    for (const key of Object.keys(b)) {
      if (typeof a[key] === "number" && typeof b[key] === "number" && a[key] !== b[key]) {
        text = text.replace(String(a[key]), String(b[key]));
      } else if (a[key] === undefined && key === "bonus") {
        text += ` +${b[key]} bonus.`;
      }
    }
  }
  return text;
}

export function handViews(run: RunState): CardView[] {
  const c = run.combat;
  if (!c) return [];
  return c.hand.map((uid) => cardView(findCard(run, uid)));
}

export const TYPE_COLORS: Record<CardDef["type"], string> = {
  order: "#d23f2b",
  hedge: "#2a7fd2",
  position: "#2fb36b",
  close: "#d2a12a",
  play: "#9a5ad2",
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
  if (it.liquidate) parts.push({ icon: "⚠", text: "Liquidate positions", danger: true });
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
  if (parts.length === 0) parts.push({ icon: "…", text: it.move, danger: false });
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
