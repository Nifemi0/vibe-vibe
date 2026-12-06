import { clone } from "./clone.js";
import { cardStats, getCard } from "./content/cards.js";
import { EngineError, findCard, leverage, LEVERAGE_STEPS } from "./combat.js";
import { isSealed, needsEntropy, withEntropy } from "./entropy.js";
import { applyAction, availableNodes, canUpgrade } from "./run.js";
import { nextFloat, seedRng, type RngState } from "./rng.js";
import type { Action, RunState } from "./types.js";

/**
 * A heuristic autoplayer. It exists to produce valid, varied action logs for tests,
 * the balance sim (scripts/balance.ts) and load testing the replay verifier.
 * In combat it tries every legal card, scores the resulting position and plays the best
 * one: a greedy one-move lookahead, decent but well short of a good human.
 */
export function botAction(run: RunState, rng: RngState): Action {
  switch (run.phase) {
    case "bonus":
      return { type: "pick_bonus", index: Math.floor(nextFloat(rng) * run.bonusOptions.length) };
    case "map":
      return { type: "choose_node", nodeId: pickNode(run, rng) };
    case "combat":
      return combatAction(run, rng);
    case "reward": {
      const choices = run.reward!.cardChoices;
      if (choices.length === 0 || run.deck.length >= 26) return { type: "pick_card_reward", index: null };
      const rank = { rare: 3, uncommon: 2, common: 1, starter: 0, junk: -1 } as const;
      let best = 0;
      let bestScore = -Infinity;
      choices.forEach((id, i) => {
        const score = rank[getCard(id).rarity] + nextFloat(rng) * 1.5;
        if (score > bestScore) [best, bestScore] = [i, score];
      });
      return { type: "pick_card_reward", index: best };
    }
    case "rest": {
      const up = run.deck.filter(canUpgrade).sort((a, b) => upgradeRank(b.id) - upgradeRank(a.id))[0];
      if (run.capital < run.maxCapital * 0.65 || !up) return { type: "rest_heal" };
      return { type: "rest_upgrade", uid: up.uid };
    }
    case "shop": {
      const shop = run.shop!;
      const junk = run.deck.find((c) => getCard(c.id).type === "junk");
      if (junk && !shop.removeUsed && run.cash >= shop.removePrice) return { type: "shop_remove_card", uid: junk.uid };
      if (shop.relic && !shop.relic.sold && run.cash >= shop.relic.price) return { type: "shop_buy_relic" };
      const slot = shop.cards
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => !c.sold && c.price <= run.cash && getCard(c.id).rarity !== "common")
        .sort((a, b) => b.c.price - a.c.price)[0];
      if (slot && run.deck.length < 26) return { type: "shop_buy_card", slot: slot.i };
      const starter = run.deck.find((c) => c.id === "market_order" || c.id === "hedge");
      if (!shop.removeUsed && starter && run.cash >= shop.removePrice && run.deck.length > 12) {
        return { type: "shop_remove_card", uid: starter.uid };
      }
      return { type: "leave" };
    }
    case "event":
      return { type: "event_choice", index: eventPick(run) };
    default:
      throw new EngineError("Run is over");
  }
}

function upgradeRank(id: string): number {
  const r = getCard(id).rarity;
  return r === "rare" ? 3 : r === "uncommon" ? 2 : r === "common" ? 1 : 0;
}

function eventPick(run: RunState): number {
  switch (run.event!.id) {
    case "market_move":
      return 0;
    case "hot_tip":
      return run.cash >= 30 ? 0 : 1;
    case "margin_desk":
      return run.capital > run.maxCapital * 0.6 ? 0 : 1;
    case "airdrop":
      return 0;
    default:
      return 1;
  }
}

function pickNode(run: RunState, rng: RngState): string {
  const nodes = availableNodes(run);
  const health = run.capital / run.maxCapital;
  const score = (type: string): number => {
    switch (type) {
      case "rest":
        return health < 0.5 ? 10 : health < 0.75 ? 4 : 1;
      case "elite":
        return health > 0.8 ? 5 : health > 0.6 ? 2 : -5;
      case "shop":
        return run.cash >= 120 ? 6 : 1;
      case "treasure":
        return 8;
      case "event":
      case "market_event":
        return 3;
      default:
        return health > 0.4 ? 4 : 2;
    }
  };
  return nodes
    .map((id) => ({ id, s: score(run.map.nodes[id]!.type) + nextFloat(rng) * 2 }))
    .sort((a, b) => b.s - a.s)[0]!.id;
}

/** Damage the player would take at end of turn, before Hedge. */
function incomingRaw(run: RunState): number {
  const c = run.combat!;
  let total = 0;
  for (const e of c.enemies) {
    if (!e.alive || !e.intent.attack) continue;
    total += Math.max(0, e.intent.attack.damage + e.strength) * e.intent.attack.times;
  }
  return total * leverage(c) * (c.statuses.fomo > 0 ? 1.25 : 1);
}

/** How good a combat state looks for the player (higher is better). */
function evaluate(run: RunState): number {
  if (run.phase === "gameover") return -1e6;
  const c = run.combat;
  if (!c) return 1e5 + run.capital * 5;
  const incoming = incomingRaw(run);
  const rugged = c.enemies.some((e) => e.alive && e.intent.rug);
  const hedge = rugged ? 0 : c.hedge;
  const unblocked = Math.max(0, incoming - hedge);
  const liquidation = c.enemies.some((e) => e.alive && e.intent.liquidate) && !c.powers.diamondHands && c.statuses.diamondHands === 0;
  const posValue = c.positions.reduce((s, p) => s + p.value * (p.protected || !liquidation ? 0.7 : 0.15), 0);
  let enemyHp = 0;
  let dead = 0;
  for (const e of c.enemies) {
    if (e.alive) enemyHp += e.hp + e.block * 0.4;
    else if (!e.fled) dead += 1;
  }
  const lowStrength = c.enemies.reduce((s, e) => s + (e.alive ? Math.min(0, e.strength) : 0), 0);
  return -enemyHp + dead * 12 - unblocked * 1.7 + posValue + c.hand.length * 0.4 - lowStrength * 1.5 + c.hype * 0.2;
}

function combatAction(run: RunState, rng: RngState): Action {
  const c = run.combat!;
  const alive = c.enemies.filter((e) => e.alive);

  // Lucky Dice: re-roll the scariest intent.
  if (c.rerollAvailable) {
    const hit = (e: (typeof alive)[number]) => (e.intent.attack?.damage ?? 0) * (e.intent.attack?.times ?? 1) + (e.intent.rug ? 20 : 0);
    const scary = [...alive].sort((a, b) => hit(b) - hit(a))[0];
    if (scary && hit(scary) >= 14) {
      const a: Action = { type: "reroll_intent", target: scary.uid };
      if (tryApply(run, a)) return a;
    }
  }

  // Practice runs: plan the whole turn, peeking at how the enemy turn plays out.
  // (Sealed runs can't end a turn without the server, so they use the one-move scorer.)
  if (!isSealed(run.config)) {
    const here = fingerprint(run);
    if (plan && plan.steps.length > 0 && plan.steps[0]!.before === here) {
      const next = plan.steps.shift()!.action;
      if (tryApply(run, next)) return next;
    }
    const steps = planTurn(run, rng);
    if (steps.length > 0) {
      plan = { steps: steps.slice(1) };
      return steps[0]!.action;
    }
    plan = null;
    return { type: "end_turn" };
  }

  const incoming = incomingRaw(run);
  if (!c.leverageShiftedThisTurn) {
    const hasAttack = c.hand.some((uid) => getCard(findCard(run, uid).id).type === "order");
    if (c.leverageIndex === 0 && incoming === 0 && hasAttack && nextFloat(rng) < 0.7) return { type: "shift_leverage", dir: "up" };
    if (c.leverageIndex > 0 && incoming > c.hedge + 6) return { type: "shift_leverage", dir: "down" };
  }

  const base = evaluate(run);
  let best: { action: Action; gain: number } | null = null;
  for (const action of candidateActions(run)) {
    if (action.type !== "play_card") continue;
    const after = tryApply(run, action);
    if (!after) continue;
    const def = getCard(findCard(run, action.uid).id);
    // Positions pay off later; nudge the bot to open them early in a fight.
    const later = def.type === "position" && c.turn <= 2 ? 4 : 0;
    const gain = evaluate(after) - base + later + nextFloat(rng) * 0.3;
    if (!best || gain > best.gain) best = { action, gain };
  }
  if (best && best.gain > 0.25) return best.action;
  return { type: "end_turn" };
}

/** The rest of this turn's plan, each step tagged with the state it expects to start from. */
let plan: { steps: { action: Action; before: string }[] } | null = null;

function fingerprint(run: RunState): string {
  return `${run.capital}|${JSON.stringify(run.combat)}`;
}

/** Every distinct play (same card id + target counts once) plus leverage moves. */
function candidateActions(run: RunState): Action[] {
  const c = run.combat!;
  const alive = c.enemies.filter((e) => e.alive);
  const out: Action[] = [];
  const seen = new Set<string>();
  for (const uid of c.hand) {
    const card = findCard(run, uid);
    const def = getCard(card.id);
    if (def.unplayable || cardStats(card.id, card.upgraded).cost > c.hype) continue;
    const targets = def.target === "enemy" ? alive.map((e) => e.uid) : [undefined];
    for (const target of targets) {
      const k = `${card.id}:${card.upgraded}:${target}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ type: "play_card", uid, target });
    }
  }
  if (!c.leverageShiftedThisTurn) {
    if (c.leverageIndex < LEVERAGE_STEPS.length - 1) out.push({ type: "shift_leverage", dir: "up" });
    if (c.leverageIndex > 0) out.push({ type: "shift_leverage", dir: "down" });
  }
  return out;
}

/** Score a line of play by ending the turn on a copy and looking at what's left. */
function scoreLine(run: RunState): number {
  if (run.phase !== "combat") return run.phase === "gameover" ? -1e6 : 1e5 + run.capital * 10;
  const after = tryApply(run, { type: "end_turn" });
  if (!after) return -1e6;
  if (after.phase === "gameover") return -1e6;
  if (after.phase !== "combat") return 1e5 + after.capital * 10;
  const c = after.combat!;
  let enemyHp = 0;
  let dead = 0;
  for (const e of c.enemies) {
    if (e.alive) enemyHp += e.hp + e.block * 0.3;
    else if (!e.fled) dead += 1;
  }
  const pos = c.positions.reduce((s, p) => s + p.value, 0);
  const threat = Math.max(0, incomingRaw(after) - c.hedge);
  return after.capital * 2 - enemyHp + dead * 10 + pos * 0.6 - threat * 0.4 - c.leverageIndex * 2;
}

function planTurn(run: RunState, rng: RngState): { action: Action; before: string }[] {
  type Node = { state: RunState; seq: { action: Action; before: string }[]; score: number };
  let beam: Node[] = [{ state: run, seq: [], score: scoreLine(run) }];
  let best = beam[0]!;
  for (let depth = 0; depth < 7; depth++) {
    const next: Node[] = [];
    for (const node of beam) {
      if (node.state.phase !== "combat") continue;
      for (const action of candidateActions(node.state)) {
        const after = tryApply(node.state, action);
        if (!after) continue;
        const score = scoreLine(after) + nextFloat(rng) * 0.2;
        next.push({ state: after, seq: [...node.seq, { action, before: fingerprint(node.state) }], score });
      }
    }
    if (next.length === 0) break;
    next.sort((a, b) => b.score - a.score);
    beam = next.slice(0, 3);
    if (beam[0]!.score > best.score) best = beam[0]!;
  }
  return best.seq;
}

/** Sealed moves are tried with a stand-in value: the bot only needs a rough idea. */
const PROBE = "0".repeat(32);
const probe = (run: RunState, action: Action): Action => (needsEntropy(run, action) ? withEntropy(action, PROBE) : action);

function tryApply(run: RunState, action: Action): RunState | null {
  try {
    const copy = clone(run);
    applyAction(copy, probe(run, action));
    return copy;
  } catch (err) {
    if (err instanceof EngineError) return null;
    throw err;
  }
}

function isLegal(run: RunState, action: Action): boolean {
  try {
    applyAction(clone(run), probe(run, action));
    return true;
  } catch (err) {
    if (err instanceof EngineError) return false;
    throw err;
  }
}

/**
 * Play a whole run with the bot. Returns the action log and final state.
 * Sealed (server-entropy) runs need `entropyFor`, which stands in for the server.
 */
export function playBotRun(
  start: RunState,
  botSeed: string,
  maxActions = 5000,
  entropyFor?: (index: number, action: Action) => string,
): { actions: Action[]; state: RunState } {
  const rng = seedRng(botSeed, "bot");
  const state = clone(start);
  const actions: Action[] = [];
  while (state.phase !== "gameover" && state.phase !== "victory" && actions.length < maxActions) {
    let a = botAction(state, rng);
    if (needsEntropy(state, a)) {
      if (!entropyFor) throw new EngineError("This run is sealed: pass entropyFor");
      a = withEntropy(a, entropyFor(state.actionCount, a));
    }
    applyAction(state, a);
    actions.push(a);
  }
  return { actions, state };
}
