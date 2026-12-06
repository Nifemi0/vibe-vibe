import { clone } from "./clone.js";
import { cardStats, cardTags, getCard, rewardPool } from "./content/cards.js";
import { ENCOUNTERS, getEnemy } from "./content/enemies.js";
import { EVENTS, REGULAR_EVENTS } from "./content/events.js";
import { DROPPABLE_RELICS, getTrader } from "./content/relics.js";
import {
  combatOutcome,
  EngineError,
  endTurn,
  hasRelic,
  LEVERAGE_CASH_BONUS,
  playCard,
  rerollIntent,
  returnStolenRelic,
  shiftLeverage,
  startCombat,
} from "./combat.js";
import { takeEntropy } from "./entropy.js";
import { generateMap, startNodes } from "./map.js";
import { nextFloat, nextInt, pick, pickWeighted, seedRng, type RngState } from "./rng.js";
import type { Action, CardInstance, RewardState, RunConfig, RunState, ShopState } from "./types.js";

export const BONUS_OPTIONS = ["capital_15", "rare_card", "cash_100"] as const;
export const REST_HEAL_SHARE = 0.35;
/** Capital healed after every fight you win (below Ascension 6). */
export const WIN_HEAL = 5;
export const CARD_PRICES = { common: 50, uncommon: 75, rare: 150 } as const;
export const RELIC_PRICE = 150;
export const REMOVE_BASE_PRICE = 75;

function fail(msg: string): never {
  throw new EngineError(msg);
}

/** Create a brand new run. Pure function of the config. */
export function createRun(config: RunConfig): RunState {
  if (config.acts < 1) fail("A run needs at least one act");
  for (let a = 1; a <= config.acts; a++) if (!ENCOUNTERS[a]) fail(`Missing Act ${a} content`);
  const trader = getTrader(config.trader);
  const capital = trader.capital - (config.ascension >= 6 ? 5 : 0) - (config.ascension >= 14 ? 5 : 0);
  const deck: CardInstance[] = trader.startingDeck.map((id, i) => ({ uid: i + 1, id, upgraded: false }));
  let nextUid = deck.length + 1;
  if (config.ascension >= 10) deck.push({ uid: nextUid++, id: "bag", upgraded: false });

  return {
    version: 1,
    config: clone(config),
    phase: "bonus",
    act: 1,
    floor: 0,
    map: generateMap(config.seed, 1, config.modifiers, config.ascension),
    currentNode: null,
    capital,
    maxCapital: capital,
    cash: 0,
    deck,
    nextUid,
    relics: [trader.startingRelic],
    bonusOptions: [...BONUS_OPTIONS],
    combat: null,
    reward: null,
    shop: null,
    event: null,
    carryLongFights: 0,
    removals: 0,
    stats: {
      floorsCleared: 0,
      fightsWon: 0,
      elitesKilled: 0,
      bossesKilled: 0,
      turns: 0,
      damageDealt: 0,
      damageTaken: 0,
      leverageFinishes: 0,
      cardsPlayed: 0,
    },
    actionCount: 0,
  };
}

/** Apply one action and return the new state. The input state is not modified. */
export function step(state: RunState, action: Action): RunState {
  const next = clone(state);
  applyAction(next, action);
  return next;
}

/** Apply one action in place. Throws EngineError if the action isn't allowed. */
export function applyAction(run: RunState, action: Action): void {
  if (run.phase === "gameover" || run.phase === "victory") fail("The run is over");
  const entropy = takeEntropy(run, action);
  switch (run.phase) {
    case "bonus":
      if (action.type !== "pick_bonus") fail(`Expected pick_bonus, got ${action.type}`);
      pickBonus(run, action.index);
      break;
    case "map":
      if (action.type !== "choose_node") fail(`Expected choose_node, got ${action.type}`);
      chooseNode(run, action.nodeId, entropy);
      break;
    case "combat":
      if (action.type === "play_card") playCard(run, action.uid, action.target, action.positionId, entropy);
      else if (action.type === "shift_leverage") shiftLeverage(run, action.dir);
      else if (action.type === "reroll_intent") rerollIntent(run, action.target, entropy);
      else if (action.type === "end_turn") endTurn(run, entropy);
      else fail(`${action.type} is not allowed in combat`);
      afterCombatAction(run);
      break;
    case "reward":
      if (action.type === "pick_card_reward") takeReward(run, action.index);
      else if (action.type === "leave") takeReward(run, null);
      else fail(`${action.type} is not allowed on the reward screen`);
      break;
    case "rest":
      if (action.type === "rest_heal") restHeal(run);
      else if (action.type === "rest_upgrade") restUpgrade(run, action.uid);
      else fail(`${action.type} is not allowed at a rest stop`);
      break;
    case "shop":
      shopAction(run, action);
      break;
    case "event":
      if (action.type !== "event_choice") fail(`Expected event_choice, got ${action.type}`);
      eventChoice(run, action.index, entropy);
      break;
  }
  run.actionCount += 1;
}

// ---------------------------------------------------------------------------
// Bonus and map
// ---------------------------------------------------------------------------

function pickBonus(run: RunState, index: number): void {
  const opt = run.bonusOptions[index] ?? fail(`No bonus option ${index}`);
  const rng = seedRng(run.config.seed, "bonus");
  if (opt === "capital_15") {
    run.maxCapital += 15;
    run.capital += 15;
  } else if (opt === "rare_card") {
    addCard(run, pick(rng, rewardPool(run.config.trader, "rare")));
  } else if (opt === "cash_100") {
    run.cash += 100;
  }
  run.bonusOptions = [];
  run.phase = "map";
}

/** Nodes the player may move to next. */
export function availableNodes(run: RunState): string[] {
  if (run.phase !== "map") return [];
  if (run.currentNode === null) return startNodes(run.map).map((n) => n.id);
  return [...(run.map.nodes[run.currentNode]?.next ?? [])];
}

function chooseNode(run: RunState, nodeId: string, entropy: string | null): void {
  if (!availableNodes(run).includes(nodeId)) fail(`Can't move to ${nodeId}`);
  const node = run.map.nodes[nodeId]!;
  run.currentNode = nodeId;
  run.floor = node.floor;
  const seed = run.config.seed;
  const tag = `${run.act}:${nodeId}`;

  switch (node.type) {
    case "fight":
    case "elite":
    case "boss": {
      const table = ENCOUNTERS[run.act] ?? fail(`No encounters for act ${run.act}`);
      const rng = seedRng(seed, `enc:${tag}`);
      const pool =
        node.type === "boss" ? table.boss : node.type === "elite" ? table.elite : node.floor <= 3 ? table.easy : table.normal;
      const enc = pickWeighted(rng, pool.map((e) => ({ item: e, weight: e.weight })));
      run.phase = "combat";
      startCombat(run, node.type, enc.enemies, nodeId, entropy);
      break;
    }
    case "shop":
      run.shop = makeShop(run, seedRng(seed, `shop:${tag}`));
      run.phase = "shop";
      break;
    case "rest":
      run.phase = "rest";
      break;
    case "event":
      run.event = { id: pick(seedRng(seed, `event:${tag}`), REGULAR_EVENTS) };
      run.phase = "event";
      break;
    case "market_event":
      run.event = { id: "market_move" };
      run.phase = "event";
      break;
    case "treasure": {
      const relic = randomRelic(run, seedRng(seed, `treasure:${tag}`));
      if (relic) run.relics.push(relic);
      run.reward = { cash: 0, cardChoices: [], relic, fromBoss: false };
      run.phase = "reward";
      break;
    }
  }
}

function finishRoom(run: RunState): void {
  run.stats.floorsCleared += 1;
  run.phase = "map";
  run.reward = null;
  run.shop = null;
  run.event = null;
}

// ---------------------------------------------------------------------------
// Combat results and rewards
// ---------------------------------------------------------------------------

function afterCombatAction(run: RunState): void {
  const outcome = combatOutcome(run);
  if (outcome === "lost") {
    run.phase = "gameover";
    return;
  }
  if (outcome !== "won") return;

  returnStolenRelic(run);
  const c = run.combat!;
  const node = run.map.nodes[run.currentNode!]!;
  const rng = seedRng(run.config.seed, `reward:${run.act}:${node.id}`);
  run.stats.fightsWon += 1;
  if (c.room === "elite") run.stats.elitesKilled += 1;
  if (c.room === "boss") run.stats.bossesKilled += 1;
  // The bonus pays on leverage you actually held while the enemies acted.
  const held = c.heldLeverageIndex ?? 0;
  run.stats.leverageFinishes += held;

  const wild = run.config.modifiers.volatility === "wild";
  const base = c.room === "boss" ? 75 : c.room === "elite" ? nextInt(rng, 25, 35) : nextInt(rng, 10, 20);
  const lean = run.config.ascension >= 11 ? 0.8 : 1;
  const cash = Math.floor(base * (1 + LEVERAGE_CASH_BONUS[held]!) * (wild ? 1.25 : 1) * lean);
  run.cash += cash;

  const choices = cardChoices(run, rng, c.room);
  const relic = c.room === "elite" ? randomRelic(run, rng) : null;
  if (relic) run.relics.push(relic);
  const heal = (run.config.ascension >= 6 ? 0 : WIN_HEAL) + (hasRelic(run, "golden_parachute") ? 6 : 0);
  run.capital = Math.min(run.maxCapital, run.capital + heal);

  run.reward = { cash, cardChoices: choices, relic, fromBoss: c.room === "boss" } satisfies RewardState;
  run.combat = null;
  run.phase = "reward";
}

function cardChoices(run: RunState, rng: RngState, room: "fight" | "elite" | "boss"): string[] {
  const n = 3;
  const picks: string[] = [];
  let guard = 0;
  while (picks.length < n && guard++ < 50) {
    const rarity =
      room === "boss"
        ? "rare"
        : pickWeighted(rng, [
            { item: "common" as const, weight: room === "elite" ? 50 : 60 },
            { item: "uncommon" as const, weight: room === "elite" ? 38 : 32 },
            // Deeper acts offer more rares.
            { item: "rare" as const, weight: (room === "elite" ? 12 : 8) + (run.act - 1) * 3 },
          ]);
    const pool = rewardPool(run.config.trader, rarity).filter((id) => !picks.includes(id));
    if (pool.length === 0) continue;
    picks.push(pick(rng, pool));
  }
  return withComboPick(run, rng, picks, room === "boss" ? ["rare"] : ["common", "uncommon"]);
}

/**
 * Make sure at least one card on offer fits a combo the deck has started, so a deck can
 * commit to a plan. If none does, the last choice is swapped for one that does.
 */
function withComboPick(run: RunState, rng: RngState, picks: string[], rarities: ("common" | "uncommon" | "rare")[]): string[] {
  const deckTags = new Set(run.deck.flatMap((c) => cardTags(c.id)));
  if (deckTags.size === 0 || picks.length === 0) return picks;
  const fits = (id: string) => cardTags(id).some((t) => deckTags.has(t));
  if (picks.some(fits)) return picks;
  const candidates = rarities.flatMap((r) => rewardPool(run.config.trader, r)).filter((id) => fits(id) && !picks.includes(id));
  if (candidates.length === 0) return picks;
  return [...picks.slice(0, -1), pick(rng, candidates)];
}

function randomRelic(run: RunState, rng: RngState): string | null {
  const pool = DROPPABLE_RELICS.filter((r) => !run.relics.includes(r));
  return pool.length ? pick(rng, pool) : null;
}

function takeReward(run: RunState, index: number | null): void {
  const reward = run.reward!;
  if (index !== null) {
    const id = reward.cardChoices[index] ?? fail(`No card reward ${index}`);
    addCard(run, id);
  }
  const fromBoss = reward.fromBoss;
  finishRoom(run);
  if (fromBoss) {
    if (run.act >= run.config.acts) {
      run.phase = "victory";
      return;
    }
    run.act += 1;
    run.floor = 0;
    run.currentNode = null;
    const share = run.config.ascension >= 5 ? 4 : 2;
    run.capital = Math.min(run.maxCapital, run.capital + Math.ceil((run.maxCapital - run.capital) / share));
    run.map = generateMap(run.config.seed, run.act, run.config.modifiers, run.config.ascension);
  }
}

// ---------------------------------------------------------------------------
// Rest, shop, events
// ---------------------------------------------------------------------------

function restHeal(run: RunState): void {
  const share = run.config.ascension >= 7 ? 0.2 : REST_HEAL_SHARE;
  run.capital = Math.min(run.maxCapital, run.capital + Math.floor(run.maxCapital * share));
  finishRoom(run);
}

export function canUpgrade(card: CardInstance): boolean {
  return !card.upgraded && !!getCard(card.id).upgrade;
}

function restUpgrade(run: RunState, uid: number): void {
  const card = run.deck.find((c) => c.uid === uid) ?? fail(`No card ${uid} in deck`);
  if (!canUpgrade(card)) fail(`${getCard(card.id).name} can't be upgraded`);
  card.upgraded = true;
  finishRoom(run);
}

function makeShop(run: RunState, rng: RngState): ShopState {
  const n = 5;
  const cards: ShopState["cards"] = [];
  for (let i = 0; i < n; i++) {
    const rarity = pickWeighted(rng, [
      { item: "common" as const, weight: 55 },
      { item: "uncommon" as const, weight: 35 },
      { item: "rare" as const, weight: 10 },
    ]);
    const pool = rewardPool(run.config.trader, rarity).filter((id) => !cards.some((c) => c.id === id));
    if (pool.length === 0) continue;
    const id = pick(rng, pool);
    const price = Math.round(CARD_PRICES[rarity] * (0.9 + nextFloat(rng) * 0.2) * priceMult(run));
    cards.push({ id, price, sold: false });
  }
  const relicId = randomRelic(run, rng);
  return {
    cards,
    relic: relicId ? { id: relicId, price: Math.round(RELIC_PRICE * priceMult(run)), sold: false } : null,
    removePrice: Math.round((REMOVE_BASE_PRICE + 25 * run.removals) * priceMult(run)),
    removeUsed: false,
  };
}

/** A9: shop prices are 10% higher. */
function priceMult(run: RunState): number {
  return run.config.ascension >= 9 ? 1.1 : 1;
}

function shopAction(run: RunState, action: Action): void {
  const shop = run.shop!;
  switch (action.type) {
    case "shop_buy_card": {
      const slot = shop.cards[action.slot] ?? fail(`No shop slot ${action.slot}`);
      if (slot.sold) fail("Already sold");
      if (run.cash < slot.price) fail("Not enough Cash");
      run.cash -= slot.price;
      slot.sold = true;
      addCard(run, slot.id);
      return;
    }
    case "shop_buy_relic": {
      const r = shop.relic ?? fail("No relic for sale");
      if (r.sold) fail("Already sold");
      if (run.cash < r.price) fail("Not enough Cash");
      run.cash -= r.price;
      r.sold = true;
      run.relics.push(r.id);
      return;
    }
    case "shop_remove_card": {
      if (shop.removeUsed) fail("Card removal already used here");
      if (run.cash < shop.removePrice) fail("Not enough Cash");
      const idx = run.deck.findIndex((c) => c.uid === action.uid);
      if (idx < 0) fail(`No card ${action.uid} in deck`);
      run.cash -= shop.removePrice;
      run.deck.splice(idx, 1);
      shop.removeUsed = true;
      run.removals += 1;
      return;
    }
    case "leave":
      finishRoom(run);
      return;
    default:
      fail(`${action.type} is not allowed in a shop`);
  }
}

function eventChoice(run: RunState, index: number, entropy: string | null): void {
  const ev = EVENTS[run.event!.id]!;
  if (index < 0 || index >= ev.options.length) fail(`No option ${index}`);
  // Sealed runs: gambles like "Ape in" are decided by entropy revealed after the choice.
  const rng = entropy
    ? seedRng(entropy, `event-outcome:${run.act}:${run.currentNode}`)
    : seedRng(run.config.seed, `event-outcome:${run.act}:${run.currentNode}`);
  switch (ev.id) {
    case "hot_tip":
      if (index === 0) {
        if (run.cash < 30) fail("Not enough Cash");
        run.cash -= 30;
        addCard(run, pick(rng, rewardPool(run.config.trader, "rare")));
      }
      break;
    case "margin_desk":
      if (index === 0) {
        const upgradable = run.deck.filter(canUpgrade);
        const lost = Math.min(8, run.capital - 1);
        run.capital -= lost;
        run.stats.damageTaken += lost;
        if (upgradable.length) pick(rng, upgradable).upgraded = true;
      }
      break;
    case "airdrop":
      if (index === 0) run.cash += 40;
      else {
        run.cash += 15;
        addCard(run, pick(rng, rewardPool(run.config.trader, "common")));
      }
      break;
    case "rug_check":
      if (index === 0) {
        if (nextFloat(rng) < 0.5) {
          const r = randomRelic(run, rng);
          if (r) run.relics.push(r);
        } else {
          const lost = Math.min(12, run.capital);
          run.capital -= lost;
          run.stats.damageTaken += lost;
          if (run.capital <= 0) {
            run.phase = "gameover";
            run.event = null;
            return;
          }
        }
      }
      break;
    case "market_move":
      if (index === 0) run.carryLongFights = 3;
      else {
        // Shorts are the Whale's mechanic; everyone else takes more Cash instead.
        if (run.config.trader === "whale") {
          addCard(run, "big_short");
          run.cash += 50;
        } else run.cash += 80;
      }
      break;
  }
  finishRoom(run);
}

function addCard(run: RunState, id: string): void {
  getCard(id);
  run.deck.push({ uid: run.nextUid++, id, upgraded: false });
}

/** Current cost of a card instance (for UIs). */
export function costOf(card: CardInstance): number {
  return cardStats(card.id, card.upgraded).cost;
}

