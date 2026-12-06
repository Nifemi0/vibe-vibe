import {
  applyAction,
  availableNodes,
  createRun,
  NEUTRAL_MODIFIERS,
  type CardInstance,
  type EnemyState,
  type RunConfig,
  type RunState,
} from "../src/index.js";

export function config(over: Partial<RunConfig> = {}): RunConfig {
  return { seed: "test-seed", mode: "free", trader: "bull", ascension: 0, modifiers: { ...NEUTRAL_MODIFIERS, volatility: "calm" }, acts: 1, ...over };
}

/**
 * A run standing in its first fight, with a hand we control.
 * Starting relics are removed unless `keepRelics` is set, so numbers match the design doc's worked example.
 */
export function fightWith(opts: { hand: string[]; enemies?: Partial<EnemyState>[]; keepRelics?: boolean; cfg?: Partial<RunConfig> }): RunState {
  const run = createRun(config(opts.cfg));
  if (!opts.keepRelics) run.relics = [];
  applyAction(run, { type: "pick_bonus", index: 2 });
  applyAction(run, { type: "choose_node", nodeId: availableNodes(run)[0]! });
  const c = run.combat!;
  // Combat tests use a fixed 70 Capital so their numbers don't move when starting Capital is tuned.
  run.capital = run.maxCapital = 70;
  // Replace the deck with exactly the cards we want, in hand, plus a few Hedges to draw later.
  run.deck = [];
  run.nextUid = 1;
  const add = (id: string): CardInstance => {
    const card = { uid: run.nextUid++, id, upgraded: false };
    run.deck.push(card);
    return card;
  };
  c.hand = opts.hand.map((id) => add(id).uid);
  c.drawPile = Array.from({ length: 10 }, () => add("hedge").uid);
  c.discard = [];
  const enemies = opts.enemies ?? [{}];
  c.enemies = enemies.map((e, i) => ({
    uid: i + 1,
    defId: "bear_cub",
    hp: 40,
    maxHp: 40,
    block: 0,
    strength: 0,
    patternIndex: 1,
    phase2: false,
    intent: { move: "swipe", attack: { damage: 8, times: 1 } },
    alive: true,
    fled: false,
    ...e,
  }));
  return run;
}

export function uidOf(run: RunState, id: string, nth = 0): number {
  const uids = run.combat!.hand.filter((uid) => run.deck.find((c) => c.uid === uid)?.id === id);
  const uid = uids[nth];
  if (uid === undefined) throw new Error(`No ${id} #${nth} in hand`);
  return uid;
}
