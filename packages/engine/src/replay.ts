import { EngineError } from "./combat.js";
import { applyAction, createRun } from "./run.js";
import { summarize, type RunSummary } from "./score.js";
import type { Action, RunConfig, RunState } from "./types.js";

export const MAX_ACTIONS = 20_000;

export type ReplayResult =
  | { ok: true; state: RunState; summary: RunSummary }
  | { ok: false; error: string; actionIndex: number; state: RunState };

/**
 * Re-play a whole run from its config and action log. This is what the server
 * uses to verify a submitted score: same seed + same actions = same result.
 */
export function replayRun(config: RunConfig, actions: readonly Action[], maxActions = MAX_ACTIONS): ReplayResult {
  const state = createRun(config);
  if (actions.length > maxActions) {
    return { ok: false, error: `Too many actions (${actions.length} > ${maxActions})`, actionIndex: maxActions, state };
  }
  for (let i = 0; i < actions.length; i++) {
    try {
      applyAction(state, actions[i]!);
    } catch (err) {
      if (err instanceof EngineError) return { ok: false, error: err.message, actionIndex: i, state };
      return { ok: false, error: `Invalid action: ${(err as Error).message}`, actionIndex: i, state };
    }
  }
  return { ok: true, state, summary: summarize(state) };
}
