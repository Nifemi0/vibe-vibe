import { EngineError, findCard } from "./combat.js";
import { cardStats } from "./content/cards.js";
import type { Action, RunConfig, RunState } from "./types.js";

/**
 * Sealed randomness for ranked runs.
 *
 * In a ranked ("server") run the player's client never holds the randomness for
 * anything it hasn't committed to yet. Each of these actions carries a fresh 128-bit
 * value that the server reveals only once the action (and every action before it)
 * is stored: the client can't peek at the next hand, the next enemy intents or an
 * event's coin flip and then take the move back.
 *
 * Mid-turn gambles need it too: a coin-flip or random-target card, and a Lucky Dice
 * re-roll. Without it a client could play the card, look at the result, rewind and
 * only keep the lucky flips.
 */
export const ENTROPY_ACTIONS: ReadonlySet<Action["type"]> = new Set(["choose_node", "end_turn", "event_choice", "reroll_intent"]);

/** True if any of these effects (or the branches inside them) rolls a die. */
function rolls(effects: unknown): boolean {
  if (Array.isArray(effects)) return effects.some(rolls);
  if (!effects || typeof effects !== "object") return false;
  const fx = effects as Record<string, unknown>;
  if (fx.op === "coinFlip" || fx.target === "random") return true;
  return Object.values(fx).some((v) => Array.isArray(v) && rolls(v));
}

/** True if playing this card resolves a random outcome (Coin Flip, Double or Nothing, ...). */
export function isGambleCard(id: string, upgraded: boolean): boolean {
  return rolls(cardStats(id, upgraded).effects);
}

const ENTROPY_RE = /^[0-9a-f]{32}$/;

export function isSealed(config: RunConfig): boolean {
  return config.entropy === "server";
}

/**
 * True if, in this run, the action can only be applied with entropy from the server.
 * `run` is the state the action applies to (a card play depends on which card it is).
 */
export function needsEntropy(run: RunState, action: Action): boolean {
  if (!isSealed(run.config)) return false;
  if (ENTROPY_ACTIONS.has(action.type)) return true;
  if (action.type !== "play_card" || !run.combat?.hand.includes(action.uid)) return false;
  try {
    const inst = findCard(run, action.uid);
    return isGambleCard(inst.id, inst.upgraded);
  } catch {
    return false;
  }
}

/** Copy of `action` carrying `entropy`. */
export function withEntropy<A extends Action>(action: A, entropy: string): A {
  return { ...action, entropy };
}

/** Copy of `action` without its entropy (what a client sends before it has the value). */
export function stripEntropy<A extends Action>(action: A): A {
  if (!("entropy" in action)) return action;
  const { entropy: _e, ...rest } = action as A & { entropy?: string };
  return rest as A;
}

/** Check the action's entropy against the run's mode and return it (null in seed mode). */
export function takeEntropy(run: RunState, action: Action): string | null {
  const value = "entropy" in action ? action.entropy : undefined;
  if (!isSealed(run.config)) {
    if (value !== undefined) throw new EngineError("This run doesn't use server entropy");
    return null;
  }
  if (!needsEntropy(run, action)) return null;
  if (value === undefined) throw new EngineError(`${action.type} needs entropy from the server`);
  if (!ENTROPY_RE.test(value)) throw new EngineError("Malformed entropy");
  return value;
}
