import { useCallback, useMemo, useReducer, useRef } from "react";
import {
  applyAction,
  createRun,
  generateMap,
  getEnemy,
  rewardPool,
  seedRng,
  pick,
  startCombat,
  startNodes,
  EngineError,
  findCard,
  needsEntropy,
  NEUTRAL_MODIFIERS,
  step,
  withEntropy,
  type Action,
  type CombatState,
  type RunConfig,
  type RunState,
} from "@degen/engine";
import { cardView, incomingDamage } from "./describe";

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
  | { id: number; at: number; kind: "positionClosed" }
  | { id: number; at: number; kind: "enemyAttack"; uid: number }
  | { id: number; at: number; kind: "cardPlayed"; cardType: string }
  | { id: number; at: number; kind: "turnStart" }
  | { id: number; at: number; kind: "combatStart" }
  | { id: number; at: number; kind: "runEnd"; won: boolean }
  /** A big card play (30+ damage): named banner, number pop and a shake. */
  | { id: number; at: number; kind: "payoff"; amount: number; label: string; card: string };

/** Payoffs at or above this much damage get the full banner treatment. */
export const PAYOFF_MIN = 30;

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
  /** Waiting for the server to commit a move and reveal its entropy (ranked runs). */
  syncing: boolean;
  /** Biggest single card play of the current (or last) fight, for the reward-screen recap. */
  best: { amount: number; card: string } | null;
}

type Msg =
  | { type: "act"; action: Action }
  | { type: "new"; config: RunConfig; log?: Action[]; fight?: string[]; tutorial?: boolean }
  | { type: "clearError" }
  | { type: "error"; message: string }
  | { type: "syncing"; on: boolean };

/**
 * Commits a ranked run's moves to the server. Before every move that needs entropy
 * (entering a room, ending a turn, an event choice) the client sends everything it
 * hasn't committed yet plus that move, and gets the entropy back.
 */
export interface Sealer {
  commit(from: number, actions: Action[]): Promise<{ committed: number; entropy?: string }>;
}

export function newSeed(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function freeRunConfig(seed: string): RunConfig {
  return { seed, mode: "free", trader: "bull", ascension: 0, modifiers: { ...NEUTRAL_MODIFIERS }, acts: 3 };
}

/**
 * Practice fight (`?fight=rug_lord,liquidity_pool`): drop straight into one encounter in its
 * act, with a few reward cards per act already in the deck. Local and unranked; for previewing
 * enemies and bosses without playing up to them.
 */
export function practiceFight(config: RunConfig, ids: string[]): RunState {
  const run = createRun(config);
  const defs = ids.map(getEnemy);
  const act = Math.max(...defs.map((d) => d.act));
  const rng = seedRng(config.seed, "practice");
  for (let i = 0; i < (act - 1) * 5 + 2; i++) {
    run.deck.push({ uid: run.nextUid++, id: pick(rng, rewardPool(config.trader, i % 3 === 0 ? "uncommon" : "common")), upgraded: false });
  }
  run.bonusOptions = [];
  run.act = act;
  run.map = generateMap(config.seed, act, config.modifiers, config.ascension);
  const node = startNodes(run.map)[0]!;
  run.currentNode = node.id;
  run.floor = 1;
  run.phase = "combat";
  const room = defs.some((d) => d.kind === "boss") ? "boss" : defs.some((d) => d.kind === "elite") ? "elite" : "fight";
  startCombat(run, room, ids, node.id);
  return run;
}

/**
 * The guided first fight: The Bull against one Bear Cub with a stacked deck, so every new
 * player opens a Long, levers up and cashes it out in two turns. After it, the run carries on
 * as a normal practice run.
 */
export function tutorialRun(seed: string): RunState {
  const config: RunConfig = { ...freeRunConfig(seed), modifiers: { ...NEUTRAL_MODIFIERS, volatility: "calm" } };
  const run = createRun(config);
  run.bonusOptions = [];
  const node = startNodes(run.map)[0]!;
  run.currentNode = node.id;
  run.floor = 1;
  run.phase = "combat";
  startCombat(run, "fight", ["bear_cub"], node.id);
  const c = run.combat!;
  const uids = (id: string) => run.deck.filter((x) => x.id === id).map((x) => x.uid);
  const [h1, h2, h3, h4] = uids("hedge");
  const [m1, m2, m3] = uids("market_order");
  c.hand = [h1!, uids("open_long")[0]!, m1!, h2!, m2!];
  c.drawPile = [uids("take_profit")[0]!, m3!, h3!, uids("golden_cross")[0]!, h4!];
  c.discard = [];
  const bear = c.enemies[0]!;
  bear.hp = bear.maxHp = 40;
  return run;
}

function init(config: RunConfig, log: Action[] = [], fight?: string[], tutorial = false): GameState {
  // A resumed ranked run replays the moves the server already holds.
  const run = tutorial ? tutorialRun(config.seed) : fight ? practiceFight(config, fight) : createRun(config);
  for (const a of log) applyAction(run, a);
  return { run, log: [...log], error: null, fx: [], nextFxId: 1, lingerCombat: null, syncing: false, best: null };
}

function diff(prev: RunState, next: RunState, action: Action): FxInput[] {
  const out: FxInput[] = [];
  const a = prev.combat;
  const b = next.combat;
  if (action.type === "play_card") {
    try {
      out.push({ kind: "cardPlayed", cardType: cardView(findCard(prev, action.uid)).type });
    } catch {
      /* card vanished; nothing to animate */
    }
  }
  if (a && action.type === "end_turn") {
    // Everyone who showed an attack intent swings when the turn ends.
    for (const e of a.enemies) if (e.alive && incomingDamage(a, e) > 0) out.push({ kind: "enemyAttack", uid: e.uid });
  }
  if (next.capital < prev.capital) out.push({ kind: "playerHit", amount: prev.capital - next.capital });
  if (!a && b) out.push({ kind: "combatStart" });
  if (prev.phase !== next.phase && (next.phase === "gameover" || next.phase === "victory")) out.push({ kind: "runEnd", won: next.phase === "victory" });
  if (!a) return out;
  if (b && b.turn !== a.turn) out.push({ kind: "turnStart" });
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
  if (action.type === "play_card") {
    const dealt = out.reduce((s, f) => s + (f.kind === "enemyHit" ? f.amount : 0), 0);
    if (dealt > 0) {
      const view = cardView(findCard(prev, action.uid));
      const label = view.closesPosition || view.type === "close" ? "CASHED OUT" : dealt >= 60 ? "MARKET MOVER" : "BIG HIT";
      out.push({ kind: "payoff", amount: dealt, label, card: view.name });
    }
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
      return init(msg.config, msg.log, msg.fight, msg.tutorial);
    case "clearError":
      return { ...state, error: null };
    case "error":
      return { ...state, error: msg.message };
    case "syncing":
      return { ...state, syncing: msg.on };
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
      const fresh = diff(state.run, next, msg.action).map((f) => ({ ...f, id: id++, at: now }) as Fx);

      let best = state.best;
      if (!state.run.combat && next.combat) best = null;
      for (const f of fresh) if (f.kind === "payoff" && f.amount > (best?.amount ?? 0)) best = { amount: f.amount, card: f.card };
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
        syncing: state.syncing,
        best,
      };
    }
  }
}

const PROBE_ENTROPY = "0".repeat(32);

export function useGame(initialSeed?: string) {
  const [state, send] = useReducer(reducer, initialSeed ?? "", (s) => init(freeRunConfig(s || newSeed())));
  /**
   * The run as of every move dispatched so far, updated synchronously. React state can lag
   * a render behind a fast double input, and a commit must never miss a move.
   */
  const shadow = useRef<{ run: RunState; log: Action[] }>({ run: state.run, log: state.log });
  const sealer = useRef<Sealer | null>(null);
  /** How many of `log` the server has committed. */
  const committed = useRef(0);
  const busy = useRef(false);

  const act = useCallback((action: Action) => {
    if (busy.current) return; // a commit is in flight; moves must stay in order
    const { run, log } = shadow.current;
    const s = sealer.current;
    const sealed = !!s && needsEntropy(run, action);
    // Check the move locally first so illegal moves get the engine's message, not a server error.
    let next: RunState;
    try {
      next = step(run, sealed ? withEntropy(action, PROBE_ENTROPY) : action);
    } catch (err) {
      if (err instanceof EngineError) return send({ type: "error", message: err.message });
      throw err;
    }
    if (!s || !sealed) {
      shadow.current = { run: next, log: [...log, action] };
      send({ type: "act", action });
      return;
    }
    busy.current = true;
    send({ type: "syncing", on: true });
    s.commit(committed.current, [...log.slice(committed.current), action])
      .then((r) => {
        if (!r.entropy) throw new Error("The server didn't return entropy");
        const sealedAction = withEntropy(action, r.entropy);
        committed.current = r.committed;
        shadow.current = { run: step(run, sealedAction), log: [...log, sealedAction] };
        send({ type: "act", action: sealedAction });
      })
      .catch((e: unknown) => send({ type: "error", message: e instanceof Error ? e.message : "Couldn't reach the game server" }))
      .finally(() => {
        busy.current = false;
        send({ type: "syncing", on: false });
      });
  }, []);

  /**
   * Start a run. With no config, a free run on a fresh random seed. A ranked run passes a
   * `sealer`, and `log` when it resumes moves the server already committed.
   */
  const newRun = useCallback((config?: RunConfig, opts: { sealer?: Sealer; log?: Action[]; fight?: string[]; tutorial?: boolean } = {}) => {
    sealer.current = opts.sealer ?? null;
    committed.current = opts.log?.length ?? 0;
    busy.current = false;
    const fresh = init(config ?? freeRunConfig(newSeed()), opts.log, opts.fight, opts.tutorial);
    shadow.current = { run: fresh.run, log: fresh.log };
    send({ type: "new", config: fresh.run.config, log: opts.log, fight: opts.fight, tutorial: opts.tutorial });
  }, []);
  const clearError = useCallback(() => send({ type: "clearError" }), []);
  return useMemo(() => ({ state, act, newRun, clearError }), [state, act, newRun, clearError]);
}

export type Game = ReturnType<typeof useGame>;
