import type { RngState } from "./rng.js";

// ---------------------------------------------------------------------------
// Content definitions (data)
// ---------------------------------------------------------------------------

export type CardType = "order" | "hedge" | "position" | "close" | "play" | "junk";
/** Which combo a card belongs to. Card rewards always offer one card matching a tag in your deck. */
export type ComboTag = "trend" | "chain" | "junk" | "flip" | "squeeze" | "wall" | "leverage";
export type Rarity = "starter" | "common" | "uncommon" | "rare" | "junk";
export type TraderId = "bull" | "quant" | "degen" | "whale";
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
  /** `mult` scales the damage (Pump and Dump); default 1. */
  | { op: "closePosition"; bonus?: number; mult?: number }
  | { op: "closeAll"; share: number; kind?: "long" | "short" }
  /** Damage equal to your current Hedge (Hedge is kept). */
  | { op: "damageFromHedge"; share: number; /** Share of Hedge lost afterwards. */ spend?: number }
  /** Damage for every card already played this turn, counting this one. */
  | { op: "damagePerCardPlayed"; amount: number }
  | { op: "addToShorts"; amount: number }
  | { op: "setLeverage"; index: number }
  /** 50/50, decided by the fight's random stream. */
  | { op: "coinFlip"; heads: Effect[]; tails: Effect[] }
  | { op: "loseLongs" }
  | { op: "rollOver" }
  | { op: "draw"; n: number }
  /** Draw only when leverage is at this step or higher (index into LEVERAGE_STEPS). */
  | { op: "drawIfLeveraged"; minIndex: number; n: number }
  /** The next non-Skill card played this turn resolves twice (Confirmation Signal). */
  | { op: "doubleNext" }
  | { op: "gainHype"; n: number }
  | { op: "weaken"; amount: number }
  | { op: "status"; status: PlayerStatus; turns: number }
  | { op: "power"; power: PowerId }
  /** "deck" = for the rest of the run; "discard"/"hand" = this fight only. */
  | { op: "addJunk"; card: string; to: "deck" | "discard" | "hand"; count?: number }
  | { op: "exhaustJunkInHand"; hedgeEach: number; damageEach?: number }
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
  /** Raise leverage one step at end of turn if the card is still in hand. */
  heldLeverageUp?: boolean;
  upgrade?: { cost?: number; effects?: Effect[]; name?: string };
  /** Combos this card sets up or pays off. */
  tags?: ComboTag[];
  /** Flavor-free rules text for the base card. The game shows text generated from effects (see cardText). */
  text: string;
}

export type PowerId = "diamondHands" | "compoundInterest" | "copyTrader" | "algoTrading" | "iceberg" | "luckyStreak";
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
  /** Take this much Cash without leaving. */
  stealCash?: number;
  /** The player gets this much less Hype next turn. */
  drainHype?: number;
  heal?: number;
  /** Block for every other living enemy. */
  shieldAllies?: number;
  /** Strength for every living enemy, itself included. */
  rallyAllies?: number;
  /** Bring in a new enemy (if there is room at the table). */
  summon?: string;
  /** Every open Long grows this much slower for the rest of the fight. */
  rateHike?: number;
  /** A random market-wide shock: all positions double, or all are wiped. */
  swan?: boolean;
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
  /** What changes for the player when the boss hits half health. */
  phase2Effect?: "bearMarket" | "marginSpiral";
  /** Things the enemy does as the fight begins. */
  onSpawn?: ("stealRelic" | "wildMarket")[];
  /** Its intents are shown as "?" (Dark Pool orders). The Dark Pool Scanner relic reveals them. */
  hiddenIntent?: boolean;
  /** Killing it gives back the relic the boss stole. */
  holdsRelic?: boolean;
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
  style: string;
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
  /**
   * Where the prices came from, so anyone can check them on-chain. Not part of the
   * seed hash (see canonicalSnapshot), so it can grow without changing seeds.
   */
  feed?: {
    /** Chainlink AggregatorV3 proxy address. */
    address: string;
    chainId: number;
    /** Round read for `price` and for `price24hAgo` (decimal strings), with their update times. */
    round: string;
    updatedAt: string;
    round24hAgo: string;
    updatedAt24hAgo: string;
  };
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
  /** Leverage went up this turn (by hand or card), so it can't come back down until next turn. */
  leverageRaisedThisTurn?: boolean;
  /** Leverage held when the enemies last acted. The win bonus pays on this, not on the killing blow. */
  heldLeverageIndex?: number;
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
  /** Cards played this turn. */
  playedThisTurn: number;
  /** Non-Skill cards played this fight (Copy Trader counts these). */
  nonSkillPlayed?: number;
  /** Confirmation Signal: the next non-Skill card this turn resolves twice. */
  doubleNext?: boolean;
  /** Cards drawn by card effects this turn (capped at EFFECT_DRAW_CAP). */
  effectDraws?: number;
  /** Hype lost at the start of next turn (Front-Runner). */
  hypeDrain: number;
  /** Total growth removed from Longs by rate hikes. */
  rateHike: number;
  /** Liquidator phase 2: leverage is forced up every turn. */
  marginSpiral: boolean;
  /** Black Swan: the fight plays at Wild volatility whatever the day's market. */
  wild: boolean;
  /** Relic the Rug Lord took for this fight. */
  stolenRelic: string | null;
  /** Lucky Dice: an intent re-roll is still available this fight. */
  rerollAvailable: boolean;
  /** Cold Wallet: the first theft each fight is blocked. */
  theftBlocked: boolean;
  /** Circuit Fuse has saved you this fight. */
  fuseUsed: boolean;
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
  /** `entropy`: only on gamble cards in sealed runs (see needsEntropy). */
  | { type: "play_card"; uid: number; target?: number; positionId?: number; entropy?: string }
  | { type: "shift_leverage"; dir: "up" | "down" }
  /** Lucky Dice (The Degen): once per fight, re-roll one enemy's intent. */
  | { type: "reroll_intent"; target: number; entropy?: string }
  | { type: "end_turn"; entropy?: string }
  | { type: "pick_card_reward"; index: number | null }
  | { type: "rest_heal" }
  | { type: "rest_upgrade"; uid: number }
  | { type: "shop_buy_card"; slot: number }
  | { type: "shop_buy_relic" }
  | { type: "shop_remove_card"; uid: number }
  | { type: "event_choice"; index: number; entropy?: string }
  | { type: "leave" };
