import type { RngState } from "./rng.js";

// ---------------------------------------------------------------------------
// Content definitions (data)
// ---------------------------------------------------------------------------

export type CardType = "order" | "hedge" | "position" | "close" | "play" | "junk";
export type Rarity = "starter" | "common" | "uncommon" | "rare" | "junk";
export type TraderId = "bull";
export type CardPool = "shared" | TraderId;

/** Every card effect is data, interpreted by the combat engine. */
export type Effect =
  | { op: "damage"; amount: number; times?: number; target?: "chosen" | "random" | "all" }
  /** Damage equal to the total value of open Longs (positions stay open). */
  | { op: "damageFromLongs" }
  | { op: "hedge"; amount: number }
  /** Hedge equal to a share of open position value, plus a flat amount. */
  | { op: "hedgeFromPositions"; flat: number; max: number }
  | { op: "retainHedge"; share: number }
  | { op: "openLong"; value: number; valueIfLowCapital?: number }
  | { op: "openShort"; value: number; growthPerTurn: number }
  | { op: "addToLongs"; amount: number }
  | { op: "multiplyLongs"; factor: number }
  | { op: "closePosition"; bonus?: number }
  | { op: "closeAll"; share: number }
  | { op: "rollOver" }
  | { op: "draw"; n: number }
  | { op: "gainHype"; n: number }
  | { op: "weaken"; amount: number }
  | { op: "status"; status: PlayerStatus; turns: number }
  | { op: "power"; power: PowerId }
  | { op: "addJunk"; card: string; to: "deck" | "discard" }
  | { op: "exhaustJunkInHand"; hedgeEach: number }
  | { op: "shiftLeverage"; dir: "up" | "down" };

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  rarity: Rarity;
  pool: CardPool;
  cost: number;
  /** "enemy" cards need a target enemy when more than one is alive. */
  target: "enemy" | "none";
  effects: Effect[];
  exhaust?: boolean;
  unplayable?: boolean;
  /** Lose this much Capital at end of turn if the card is still in hand. */
  heldPenalty?: number;
  upgrade?: { cost?: number; effects?: Effect[]; name?: string };
  text: string;
}

export type PowerId = "diamondHands" | "compoundInterest" | "copyTrader";
export type PlayerStatus = "fomo" | "panic" | "diamondHands";

export interface Intent {
  move: string;
  attack?: { damage: number; times: number };
  block?: number;
  strength?: number;
  liquidate?: boolean;
  addJunk?: { card: string; count: number };
  panic?: number;
  leverageUp?: boolean;
  /** Flee the fight, taking this much Cash with it. */
  flee?: { stealCash: number };
  /** Remove all of the player's Hedge before attacking. */
  rug?: boolean;
}

export interface EnemyDef {
  id: string;
  name: string;
  act: number;
  kind: "normal" | "elite" | "boss";
  hp: [number, number];
  /** Moves are looked up by name from `moves`. */
  moves: Record<string, Intent>;
  /** Pattern cycled each turn. */
  pattern: string[];
  /** Pattern used once the enemy is under half health (bosses). */
  phase2Pattern?: string[];
  tags?: string[];
  text: string;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: "starter" | "common" | "uncommon" | "rare";
  text: string;
}

export interface TraderDef {
  id: TraderId;
  name: string;
  capital: number;
  startingRelic: string;
  startingDeck: string[];
}

// ---------------------------------------------------------------------------
// Market seed
// ---------------------------------------------------------------------------

export type Sector = "tech" | "consumer" | "crypto";
export type Volatility = "calm" | "choppy" | "wild";

export interface AssetQuote {
  symbol: string;
  sector: Sector;
  /** Price now, as a decimal number (already scaled by the feed's decimals). */
  price: number;
  /** Price about 24 hours earlier. */
  price24hAgo: number;
}

export interface MarketSnapshot {
  /** ISO timestamp of when the prices were read. */
  asOf: string;
  assets: AssetQuote[];
}

export interface MarketModifiers {
  volatility: Volatility;
  sectorsUp: Sector[];
  sectorsDown: Sector[];
  bigMover: { symbol: string; changePct: number } | null;
  cryptoDown: boolean;
}

// ---------------------------------------------------------------------------
// Run configuration and state
// ---------------------------------------------------------------------------

export type RunMode = "free" | "daily";

export interface RunConfig {
  seed: string;
  mode: RunMode;
  trader: TraderId;
  ascension: number;
  modifiers: MarketModifiers;
  /** How many acts this build of the game contains (only Act 1 exists today). */
  acts: number;
  /**
   * Where hidden randomness comes from.
   * - "seed" (default): everything derives from `seed`. Anyone holding the seed can
   *   simulate the whole run ahead of time, so these runs are practice only.
   * - "server": ranked runs. Shuffles, draws, enemy volatility and event gambles come
   *   from `entropy` the server reveals only after the player commits each turn
   *   (see ENTROPY_ACTIONS). The map, encounters, rewards and shops still come from
   *   `seed`, so every daily player walks the same dungeon.
   */
  entropy?: "seed" | "server";
}

export type RoomType =
  | "fight"
  | "elite"
  | "shop"
  | "rest"
  | "event"
  | "market_event"
  | "treasure"
  | "boss";

export interface MapNode {
  id: string;
  floor: number;
  lane: number;
  type: RoomType;
  next: string[];
}

export interface ActMap {
  act: number;
  floors: number;
  nodes: Record<string, MapNode>;
}

export interface CardInstance {
  uid: number;
  id: string;
  upgraded: boolean;
}

export interface Position {
  id: number;
  kind: "long" | "short";
  value: number;
  growthPerTurn: number;
  /** Protected from Liquidate (Diamond Hands Glove). */
  protected: boolean;
}

export interface EnemyState {
  uid: number;
  defId: string;
  hp: number;
  maxHp: number;
  block: number;
  strength: number;
  patternIndex: number;
  phase2: boolean;
  intent: Intent;
  alive: boolean;
  fled: boolean;
}

export interface CombatState {
  room: "fight" | "elite" | "boss";
  rng: RngState;
  turn: number;
  hype: number;
  hedge: number;
  /** Share of Hedge kept into the next turn (Stablecoin). */
  retainHedge: number;
  leverageIndex: number;
  leverageShiftedThisTurn: boolean;
  drawPile: number[];
  hand: number[];
  discard: number[];
  exhausted: number[];
  /** Cards that exist only for this fight (junk added by enemies). */
  tempCards: CardInstance[];
  nextTempUid: number;
  positions: Position[];
  nextPositionId: number;
  enemies: EnemyState[];
  statuses: Record<PlayerStatus, number>;
  powers: Record<PowerId, boolean>;
  cardsPlayed: number;
  firstLongOpened: boolean;
  firstPositionOpened: boolean;
  bearMarket: boolean;
  cashStolen: number;
}

export interface RewardState {
  cash: number;
  cardChoices: string[];
  relic: string | null;
  fromBoss: boolean;
}

export interface ShopState {
  cards: { id: string; price: number; sold: boolean }[];
  relic: { id: string; price: number; sold: boolean } | null;
  removePrice: number;
  removeUsed: boolean;
}

export interface EventState {
  id: string;
}

export interface RunStats {
  floorsCleared: number;
  fightsWon: number;
  elitesKilled: number;
  bossesKilled: number;
  turns: number;
  damageDealt: number;
  damageTaken: number;
  /** Sum of leverage cash-bonus steps over fights won (2x=1, 3x=2, 5x=3). */
  leverageFinishes: number;
  cardsPlayed: number;
}

export type Phase =
  | "bonus"
  | "map"
  | "combat"
  | "reward"
  | "rest"
  | "shop"
  | "event"
  | "gameover"
  | "victory";

export interface RunState {
  version: 1;
  config: RunConfig;
  phase: Phase;
  act: number;
  floor: number;
  map: ActMap;
  currentNode: string | null;
  capital: number;
  maxCapital: number;
  cash: number;
  deck: CardInstance[];
  nextUid: number;
  relics: string[];
  bonusOptions: string[];
  combat: CombatState | null;
  reward: RewardState | null;
  shop: ShopState | null;
  event: EventState | null;
  /** Free Long opened at the start of each of the next N fights (Market Event). */
  carryLongFights: number;
  removals: number;
  stats: RunStats;
  /** Number of actions applied so far. */
  actionCount: number;
}

// ---------------------------------------------------------------------------
// Actions: the complete input log of a run. Replaying them reproduces the run.
// ---------------------------------------------------------------------------

export type Action =
  | { type: "pick_bonus"; index: number }
  | { type: "choose_node"; nodeId: string; entropy?: string }
  | { type: "play_card"; uid: number; target?: number; positionId?: number }
  | { type: "shift_leverage"; dir: "up" | "down" }
  | { type: "end_turn"; entropy?: string }
  | { type: "pick_card_reward"; index: number | null }
  | { type: "rest_heal" }
  | { type: "rest_upgrade"; uid: number }
  | { type: "shop_buy_card"; slot: number }
  | { type: "shop_buy_relic" }
  | { type: "shop_remove_card"; uid: number }
  | { type: "event_choice"; index: number; entropy?: string }
  | { type: "leave" };
