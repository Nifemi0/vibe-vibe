import { useCallback, useMemo, useReducer } from "react";
import {
  createRun,
  EngineError,
  NEUTRAL_MODIFIERS,
  step,
  type Action,
  type CombatState,
  type RunConfig,
  type RunState,
} from "@degen/engine";

/**
 * Visual events derived by diffing engine state before and after an action.
 * The engine stays the single source of truth; the scene only reacts to what changed.
 */
export type Fx =
  | { id: number; at: number; kind: "playerHit"; amount: number }
  | { id: number; at: number; kind: "hedgeHit"; amount: number }
  | { id: number; at: number; kind: "enemyHit"; uid: number; amount: number }
  | { id: number; at: number; kind: "enemyDown"; uid: number; fled: boolean }
  | { id: number; at: number; kind: "leverage"; index: number }
  | { id: number; at: number; kind: "positionOpened" }
  | { id: number; at: number; kind: "positionClosed" };

type FxInput = Fx extends infer T ? (T extends Fx ? Omit<T, "id" | "at"> : never) : never;

export interface GameState {
  run: RunState;
  /** Every action applied so far. This is what the server replays to verify a run. */
  log: Action[];
  error: string | null;
  fx: Fx[];
  nextFxId: number;
  /** The last fight, kept on the table after it ends so enemies can play their death beat. */
  lingerCombat: CombatState | null;
}

type Msg = { type: "act"; action: Action } | { type: "new"; config: RunConfig } | { type: "clearError" };

export function newSeed(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function freeRunConfig(seed: string): RunConfig {
  return { seed, mode: "free", trader: "bull", ascension: 0, modifiers: { ...NEUTRAL_MODIFIERS }, acts: 1 };
}

function init(config: RunConfig): GameState {
  return { run: createRun(config), log: [], error: null, fx: [], nextFxId: 1, lingerCombat: null };
}

function diff(prev: RunState, next: RunState): FxInput[] {
  const out: FxInput[] = [];
  const a = prev.combat;
  const b = next.combat;
  if (next.capital < prev.capital) out.push({ kind: "playerHit", amount: prev.capital - next.capital });
  if (!a) return out;
  if (b && b.hedge < a.hedge && next.capital === prev.capital && b.turn !== a.turn) {
    out.push({ kind: "hedgeHit", amount: a.hedge - b.hedge });
  }
  for (const ea of a.enemies) {
    if (!ea.alive) continue;
    const eb = b?.enemies.find((e) => e.uid === ea.uid);
    const hpAfter = eb ? eb.hp : 0;
    if (hpAfter < ea.hp) out.push({ kind: "enemyHit", uid: ea.uid, amount: ea.hp - hpAfter });
    if (!eb || !eb.alive) out.push({ kind: "enemyDown", uid: ea.uid, fled: !!eb?.fled });
  }
  if (b) {
    if (b.leverageIndex !== a.leverageIndex) out.push({ kind: "leverage", index: b.leverageIndex });
    if (b.nextPositionId > a.nextPositionId) out.push({ kind: "positionOpened" });
    if (b.positions.length < a.positions.length) out.push({ kind: "positionClosed" });
  }
  return out;
}

function reducer(state: GameState, msg: Msg): GameState {
  switch (msg.type) {
    case "new":
      return init(msg.config);
    case "clearError":
      return { ...state, error: null };
    case "act": {
      let next: RunState;
      try {
        next = step(state.run, msg.action);
      } catch (err) {
        if (err instanceof EngineError) return { ...state, error: err.message };
        throw err;
      }
      const now = performance.now();
      let id = state.nextFxId;
      const fresh = diff(state.run, next).map((f) => ({ ...f, id: id++, at: now }) as Fx);

      let linger = state.lingerCombat;
      if (state.run.combat && !next.combat) {
        // Fight just ended: keep the table set so the last enemy can fall.
        linger = { ...state.run.combat, enemies: state.run.combat.enemies.map((e) => ({ ...e, alive: false, hp: 0 })) };
      } else if (next.combat || next.phase === "map") {
        linger = null;
      }
      return {
        run: next,
        log: [...state.log, msg.action],
        error: null,
        fx: [...state.fx.filter((f) => now - f.at < 3000), ...fresh],
        nextFxId: id,
        lingerCombat: linger,
      };
    }
  }
}

export function useGame(initialSeed?: string) {
  const [state, send] = useReducer(reducer, initialSeed ?? "", (s) => init(freeRunConfig(s || newSeed())));
  const act = useCallback((action: Action) => send({ type: "act", action }), []);
  /** Start a run. With no config, a free run on a fresh random seed. */
  const newRun = useCallback((config?: RunConfig) => send({ type: "new", config: config ?? freeRunConfig(newSeed()) }), []);
  const clearError = useCallback(() => send({ type: "clearError" }), []);
  return useMemo(() => ({ state, act, newRun, clearError }), [state, act, newRun, clearError]);
}

export type Game = ReturnType<typeof useGame>;
