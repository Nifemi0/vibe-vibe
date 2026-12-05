import { clone } from "./clone.js";
import { cardStats, getCard } from "./content/cards.js";
import { EngineError, findCard } from "./combat.js";
import { needsEntropy, withEntropy } from "./entropy.js";
import { applyAction, availableNodes, canUpgrade } from "./run.js";
import { nextFloat, seedRng, type RngState } from "./rng.js";
import type { Action, RunState } from "./types.js";

/**
 * A simple autoplayer. It is not smart; it exists to produce valid, varied action
 * logs for tests, balance sims and load testing the replay verifier.
 */
export function botAction(run: RunState, rng: RngState): Action {
  switch (run.phase) {
    case "bonus":
      return { type: "pick_bonus", index: Math.floor(nextFloat(rng) * run.bonusOptions.length) };
    case "map": {
      const nodes = availableNodes(run);
      const low = run.capital * 2 < run.maxCapital;
      const rest = nodes.find((id) => run.map.nodes[id]!.type === "rest");
      if (low && rest) return { type: "choose_node", nodeId: rest };
      return { type: "choose_node", nodeId: nodes[Math.floor(nextFloat(rng) * nodes.length)]! };
    }
    case "combat":
      return combatAction(run, rng);
    case "reward":
      return run.reward!.cardChoices.length && nextFloat(rng) < 0.7
        ? { type: "pick_card_reward", index: Math.floor(nextFloat(rng) * run.reward!.cardChoices.length) }
        : { type: "pick_card_reward", index: null };
    case "rest": {
      const up = run.deck.find(canUpgrade);
      if (run.capital < run.maxCapital * 0.6 || !up) return { type: "rest_heal" };
      return { type: "rest_upgrade", uid: up.uid };
    }
    case "shop": {
      const slot = run.shop!.cards.findIndex((c) => !c.sold && c.price <= run.cash);
      if (slot >= 0 && nextFloat(rng) < 0.5) return { type: "shop_buy_card", slot };
      return { type: "leave" };
    }
    case "event":
      return { type: "event_choice", index: run.event!.id === "market_move" ? 0 : 1 };
    default:
      throw new EngineError("Run is over");
  }
}

function combatAction(run: RunState, rng: RngState): Action {
  const c = run.combat!;
  const incoming = c.enemies
    .filter((e) => e.alive && e.intent.attack)
    .reduce((s, e) => s + (e.intent.attack!.damage + e.strength) * e.intent.attack!.times, 0);
  const target = c.enemies.filter((e) => e.alive).sort((a, b) => a.hp - b.hp)[0]?.uid;

  if (!c.leverageShiftedThisTurn && c.leverageIndex === 0 && incoming === 0 && nextFloat(rng) < 0.5) {
    return { type: "shift_leverage", dir: "up" };
  }
  if (!c.leverageShiftedThisTurn && c.leverageIndex > 0 && incoming > 12) {
    return { type: "shift_leverage", dir: "down" };
  }

  const scored = c.hand
    .map((uid) => {
      const card = findCard(run, uid);
      const def = getCard(card.id);
      const { cost } = cardStats(card.id, card.upgraded);
      let priority = 0;
      if (def.unplayable || cost > c.hype) priority = -1;
      else if (def.type === "hedge") priority = incoming > c.hedge ? 5 : 1;
      else if (def.type === "close") priority = c.positions.some((p) => p.value >= 8) ? 6 : -1;
      else if (def.type === "position") priority = c.positions.length < 3 && c.turn <= 3 ? 4 : -1;
      else if (def.type === "order") priority = 3;
      else if (def.type === "play") priority = 2;
      return { uid, priority: priority + nextFloat(rng) * 0.5 };
    })
    .filter((x) => x.priority >= 0)
    .sort((a, b) => b.priority - a.priority);

  for (const cand of scored) {
    const action: Action = { type: "play_card", uid: cand.uid, target };
    if (isLegal(run, action)) return action;
  }
  return { type: "end_turn" };
}

function isLegal(run: RunState, action: Action): boolean {
  try {
    applyAction(clone(run), action);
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
    if (needsEntropy(state.config, a)) {
      if (!entropyFor) throw new EngineError("This run is sealed: pass entropyFor");
      a = withEntropy(a, entropyFor(state.actionCount, a));
    }
    applyAction(state, a);
    actions.push(a);
  }
  return { actions, state };
}
