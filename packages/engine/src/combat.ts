import { clone } from "./clone.js";
import { cardStats, getCard } from "./content/cards.js";
import { getEnemy } from "./content/enemies.js";
import { nextFloat, nextInt, pick, seedRng, shuffle } from "./rng.js";
import type {
  CardInstance,
  CombatState,
  Effect,
  EnemyDef,
  EnemyState,
  Intent,
  Position,
  RunState,
} from "./types.js";

export const LEVERAGE_STEPS = [1, 2, 3, 5] as const;
/** Extra Cash for finishing a fight at each leverage step (+0%, +25%, +60%, +120%). */
export const LEVERAGE_CASH_BONUS = [0, 0.25, 0.6, 1.2] as const;
export const HAND_SIZE = 5;
export const MAX_HAND = 10;
export const BASE_HYPE = 3;
export const MAX_POSITIONS = 3;
export const SHORT_GROWTH_ON_HIT = 3;
export const BEAR_MARKET_SHRINK = 3;

/** Thrown for any action that is not allowed in the current state. */
export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}

function fail(msg: string): never {
  throw new EngineError(msg);
}

export function leverage(c: CombatState): number {
  return LEVERAGE_STEPS[c.leverageIndex]!;
}

export function hasRelic(run: RunState, id: string): boolean {
  return run.relics.includes(id);
}

export function findCard(run: RunState, uid: number): CardInstance {
  const card = run.deck.find((c) => c.uid === uid) ?? run.combat?.tempCards.find((c) => c.uid === uid);
  if (!card) fail(`No card with uid ${uid}`);
  return card;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function startCombat(
  run: RunState,
  room: "fight" | "elite" | "boss",
  enemyIds: string[],
  nodeId: string,
  entropy: string | null = null,
): void {
  // Enemy HP comes from the shared seed, so every daily player meets the same enemies.
  let rng = seedRng(run.config.seed, `combat:${run.act}:${nodeId}`);
  const mods = run.config.modifiers;
  const enemies: EnemyState[] = enemyIds.map((defId, i) => {
    const def = getEnemy(defId);
    const hp = nextInt(rng, def.hp[0], def.hp[1]);
    return {
      uid: i + 1,
      defId,
      hp,
      maxHp: hp,
      block: 0,
      strength: def.kind === "elite" && mods.sectorsUp.length > 0 ? 2 : 0,
      patternIndex: 0,
      phase2: false,
      intent: { move: "none" },
      alive: true,
      fled: false,
    };
  });

  // In a sealed run the shuffle and everything after it use server entropy.
  if (entropy) rng = seedRng(entropy, `combat:${run.act}:${nodeId}`);
  const drawPile = shuffle(rng, run.deck.map((c) => c.uid));
  const c: CombatState = {
    room,
    rng,
    turn: 0,
    hype: 0,
    hedge: hasRelic(run, "deep_pockets") ? 10 : 0,
    retainHedge: 0,
    leverageIndex: 0,
    leverageShiftedThisTurn: false,
    drawPile,
    hand: [],
    discard: [],
    exhausted: [],
    tempCards: [],
    nextTempUid: 100_000,
    positions: [],
    nextPositionId: 1,
    enemies,
    statuses: { fomo: 0, panic: 0, diamondHands: 0 },
    powers: { diamondHands: false, compoundInterest: false, copyTrader: false },
    cardsPlayed: 0,
    firstLongOpened: false,
    firstPositionOpened: false,
    bearMarket: false,
    cashStolen: 0,
  };
  run.combat = c;

  if (hasRelic(run, "seed_round")) openPosition(run, "long", 3, 3, false);
  if (run.carryLongFights > 0) {
    openPosition(run, "long", 10, 10, false);
    run.carryLongFights -= 1;
  }
  startPlayerTurn(run);
}

// ---------------------------------------------------------------------------
// Turn flow
// ---------------------------------------------------------------------------

function startPlayerTurn(run: RunState): void {
  const c = run.combat!;
  c.turn += 1;
  run.stats.turns += 1;
  if (c.turn > 1) {
    c.hedge = Math.floor(c.hedge * c.retainHedge);
    c.retainHedge = 0;
    for (const p of c.positions) {
      if (p.kind === "long") {
        if (c.bearMarket) p.value = Math.max(0, p.value - BEAR_MARKET_SHRINK);
        else p.value += c.powers.compoundInterest ? Math.floor(p.growthPerTurn * 1.5) : p.growthPerTurn;
      } else {
        p.value += p.growthPerTurn;
      }
    }
    c.statuses.fomo = Math.max(0, c.statuses.fomo - 1);
    c.statuses.diamondHands = Math.max(0, c.statuses.diamondHands - 1);
  }
  c.hype = BASE_HYPE + (c.turn === 1 && hasRelic(run, "energy_drink") ? 1 : 0);
  c.leverageShiftedThisTurn = false;
  const draws = Math.max(0, HAND_SIZE - c.statuses.panic);
  c.statuses.panic = 0;
  drawCards(run, draws);
  for (const e of c.enemies) if (e.alive) e.intent = chooseIntent(run, e);
}

function chooseIntent(run: RunState, e: EnemyState): Intent {
  const c = run.combat!;
  const def = getEnemy(e.defId);
  const pattern = e.phase2 && def.phase2Pattern ? def.phase2Pattern : def.pattern;
  let moveName = pattern[e.patternIndex % pattern.length]!;
  e.patternIndex += 1;
  // Volatility makes enemies less predictable (never for a scripted flee).
  const chance = { calm: 0, choppy: 0.15, wild: 0.35 }[run.config.modifiers.volatility];
  if (def.moves[moveName]?.flee === undefined && nextFloat(c.rng) < chance) {
    const options = pattern.filter((m) => def.moves[m]?.flee === undefined);
    moveName = pick(c.rng, options);
  }
  const intent = def.moves[moveName];
  if (!intent) throw new Error(`Enemy ${def.id} has no move ${moveName}`);
  return clone(intent);
}

/** The move an enemy will use after the current one, ignoring volatility (Insider Tip). */
export function upcomingMove(e: EnemyState): string {
  const def = getEnemy(e.defId);
  const pattern = e.phase2 && def.phase2Pattern ? def.phase2Pattern : def.pattern;
  return pattern[e.patternIndex % pattern.length]!;
}

export function drawCards(run: RunState, n: number): void {
  const c = run.combat!;
  for (let i = 0; i < n; i++) {
    if (c.drawPile.length === 0) {
      if (c.discard.length === 0) return;
      c.drawPile = shuffle(c.rng, c.discard);
      c.discard = [];
    }
    const uid = c.drawPile.shift()!;
    if (c.hand.length >= MAX_HAND) {
      c.discard.push(uid);
      continue;
    }
    c.hand.push(uid);
    if (hasRelic(run, "bag_holder") && getCard(findCard(run, uid).id).type === "junk") c.hedge += 3;
  }
}

export function shiftLeverage(run: RunState, dir: "up" | "down"): void {
  const c = run.combat!;
  if (c.leverageShiftedThisTurn) fail("Leverage already moved this turn");
  const next = c.leverageIndex + (dir === "up" ? 1 : -1);
  if (next < 0 || next >= LEVERAGE_STEPS.length) fail(`Leverage can't go ${dir}`);
  c.leverageIndex = next;
  c.leverageShiftedThisTurn = true;
}

export function endTurn(run: RunState, entropy: string | null = null): void {
  const c = run.combat!;
  for (const uid of c.hand) {
    const penalty = getCard(findCard(run, uid).id).heldPenalty ?? 0;
    if (penalty > 0) loseCapital(run, penalty);
  }
  c.discard.push(...c.hand);
  c.hand = [];
  if (combatOutcome(run)) return;

  for (const e of c.enemies) {
    if (!e.alive) continue;
    enemyAct(run, e);
    if (combatOutcome(run)) return;
  }
  // Next turn's draws, reshuffles and intent rolls come from fresh entropy in sealed runs.
  if (entropy) c.rng = seedRng(entropy, `turn:${c.turn + 1}`);
  startPlayerTurn(run);
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

function enemyAct(run: RunState, e: EnemyState): void {
  const c = run.combat!;
  const it = e.intent;
  e.block = 0;
  if (it.flee) {
    const stolen = Math.min(run.cash, it.flee.stealCash);
    run.cash -= stolen;
    c.cashStolen += stolen;
    e.alive = false;
    e.fled = true;
    return;
  }
  if (it.rug) c.hedge = 0;
  if (it.strength) e.strength += it.strength;
  if (it.block) e.block += it.block;
  if (it.leverageUp) c.leverageIndex = Math.min(LEVERAGE_STEPS.length - 1, c.leverageIndex + 1);
  if (it.liquidate) liquidate(run);
  if (it.attack) {
    for (let i = 0; i < it.attack.times; i++) {
      takeHit(run, Math.max(0, it.attack.damage + e.strength));
      if (run.capital <= 0) return;
    }
  }
  if (it.addJunk) for (let i = 0; i < it.addJunk.count; i++) addTempCard(run, it.addJunk.card);
  if (it.panic) c.statuses.panic += it.panic;
}

function liquidate(run: RunState): void {
  const c = run.combat!;
  if (c.powers.diamondHands || c.statuses.diamondHands > 0) return;
  const exposed = c.positions.filter((p) => !p.protected);
  const total = exposed.reduce((s, p) => s + p.value, 0);
  if (exposed.length === 0 || c.hedge >= total) return;
  c.positions = c.positions.filter((p) => p.protected);
}

function takeHit(run: RunState, raw: number): void {
  const c = run.combat!;
  let dmg = raw * leverage(c);
  if (c.statuses.fomo > 0) dmg *= 1.25;
  if (run.config.ascension >= 4) dmg *= 1.1;
  dmg = Math.floor(dmg);
  if (hasRelic(run, "stop_loss") && leverage(c) === 5) dmg = Math.min(dmg, 20);
  const absorbed = Math.min(c.hedge, dmg);
  c.hedge -= absorbed;
  const through = dmg - absorbed;
  if (through > 0) {
    loseCapital(run, through);
    const growth = SHORT_GROWTH_ON_HIT + (run.config.modifiers.sectorsDown.length > 0 ? 1 : 0);
    for (const p of c.positions) if (p.kind === "short") p.value += growth;
  }
}

function loseCapital(run: RunState, n: number): void {
  const lost = Math.min(run.capital, n);
  run.capital -= lost;
  run.stats.damageTaken += lost;
}

function dealDamage(run: RunState, e: EnemyState, base: number): void {
  const c = run.combat!;
  if (!e.alive) return;
  let dmg = base * leverage(c);
  if (c.statuses.fomo > 0) dmg *= 1.5;
  dmg = Math.floor(dmg);
  const blocked = Math.min(e.block, dmg);
  e.block -= blocked;
  const through = dmg - blocked;
  const dealt = Math.min(e.hp, through);
  e.hp -= dealt;
  run.stats.damageDealt += dealt;
  if (e.hp <= 0) {
    e.alive = false;
    return;
  }
  const def = getEnemy(e.defId);
  if (def.phase2Pattern && !e.phase2 && e.hp * 2 <= e.maxHp) {
    e.phase2 = true;
    e.patternIndex = 0;
    c.bearMarket = true;
  }
}

function aliveEnemies(c: CombatState): EnemyState[] {
  return c.enemies.filter((e) => e.alive);
}

export type CombatOutcome = "won" | "lost" | null;

export function combatOutcome(run: RunState): CombatOutcome {
  if (run.capital <= 0) return "lost";
  if (run.combat && aliveEnemies(run.combat).length === 0) return "won";
  return null;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function addTempCard(run: RunState, id: string): void {
  const c = run.combat!;
  const inst: CardInstance = { uid: c.nextTempUid++, id, upgraded: false };
  c.tempCards.push(inst);
  c.discard.push(inst.uid);
}

function openPosition(run: RunState, kind: "long" | "short", value: number, growth: number, fromCard: boolean): void {
  const c = run.combat!;
  if (c.positions.length >= MAX_POSITIONS) fail(`You can hold at most ${MAX_POSITIONS} positions`);
  if (fromCard && kind === "long" && !c.firstLongOpened && hasRelic(run, "lucky_horn")) {
    value *= 2;
    growth *= 2;
  }
  if (kind === "long") c.firstLongOpened = true;
  const isProtected = !c.firstPositionOpened && hasRelic(run, "diamond_hands_glove");
  c.firstPositionOpened = true;
  const p: Position = { id: c.nextPositionId++, kind, value, growthPerTurn: growth, protected: isProtected };
  c.positions.push(p);
}

function takePosition(c: CombatState, positionId: number | undefined): Position {
  if (c.positions.length === 0) fail("No open position to close");
  let p: Position | undefined;
  if (positionId !== undefined) {
    p = c.positions.find((x) => x.id === positionId);
    if (!p) fail(`No open position ${positionId}`);
  } else {
    p = [...c.positions].sort((a, b) => b.value - a.value || a.id - b.id)[0]!;
  }
  c.positions = c.positions.filter((x) => x !== p);
  return p;
}

interface PlayContext {
  target: EnemyState | null;
  positionId: number | undefined;
}

function validate(run: RunState, effects: Effect[], ctx: PlayContext): void {
  const c = run.combat!;
  const opens = effects.filter((e) => e.op === "openLong" || e.op === "openShort").length;
  const closes = effects.some((e) => e.op === "closePosition" || e.op === "closeAll" || e.op === "rollOver");
  if (closes) {
    if (c.positions.length === 0) fail("No open position to close");
    if (ctx.positionId !== undefined && !c.positions.some((p) => p.id === ctx.positionId)) {
      fail(`No open position ${ctx.positionId}`);
    }
  }
  if (opens > 0 && c.positions.length + opens > MAX_POSITIONS) fail(`You can hold at most ${MAX_POSITIONS} positions`);
}

export function playCard(run: RunState, uid: number, targetUid: number | undefined, positionId: number | undefined): void {
  const c = run.combat!;
  const handIdx = c.hand.indexOf(uid);
  if (handIdx < 0) fail(`Card ${uid} is not in hand`);
  const inst = findCard(run, uid);
  const def = getCard(inst.id);
  if (def.unplayable) fail(`${def.name} can't be played`);
  const { cost, effects } = cardStats(inst.id, inst.upgraded);
  if (cost > c.hype) fail(`Not enough Hype for ${def.name}`);

  let target: EnemyState | null = null;
  if (def.target === "enemy") {
    const alive = aliveEnemies(c);
    if (targetUid !== undefined) {
      target = alive.find((e) => e.uid === targetUid) ?? fail(`Enemy ${targetUid} is not a valid target`);
    } else if (alive.length === 1) {
      target = alive[0]!;
    } else {
      fail(`${def.name} needs a target`);
    }
  }
  const ctx: PlayContext = { target, positionId };
  validate(run, effects, ctx);

  c.hype -= cost;
  c.hand.splice(handIdx, 1);
  c.cardsPlayed += 1;
  run.stats.cardsPlayed += 1;
  resolveEffects(run, def, effects, ctx);
  if (c.powers.copyTrader && def.type !== "play" && c.cardsPlayed % 3 === 0 && !combatOutcome(run)) {
    // The copy fizzles quietly if it can no longer apply (e.g. nothing left to close).
    try {
      validate(run, effects, { ...ctx, positionId: undefined });
      resolveEffects(run, def, effects, { ...ctx, positionId: undefined });
    } catch (err) {
      if (!(err instanceof EngineError)) throw err;
    }
  }

  if (effects.some((fx) => fx.op === "power")) {
    c.exhausted.push(uid); // powers leave the deck for the rest of the fight
  } else if (def.exhaust) {
    exhaustCard(run, uid);
  } else {
    c.discard.push(uid);
  }
}

function exhaustCard(run: RunState, uid: number): void {
  const c = run.combat!;
  c.exhausted.push(uid);
  if (hasRelic(run, "paper_shredder")) drawCards(run, 2);
}

function resolveEffects(run: RunState, def: ReturnType<typeof getCard>, effects: Effect[], ctx: PlayContext): void {
  const c = run.combat!;
  for (const fx of effects) {
    if (aliveEnemies(c).length === 0) return;
    const target = ctx.target && ctx.target.alive ? ctx.target : aliveEnemies(c)[0]!;
    switch (fx.op) {
      case "damage": {
        const times = fx.times ?? 1;
        for (let i = 0; i < times; i++) {
          if (fx.target === "all") for (const e of aliveEnemies(c)) dealDamage(run, e, fx.amount);
          else if (fx.target === "random") {
            const alive = aliveEnemies(c);
            if (alive.length) dealDamage(run, pick(c.rng, alive), fx.amount);
          } else dealDamage(run, ctx.target ?? target, fx.amount);
        }
        break;
      }
      case "damageFromLongs": {
        const total = c.positions.filter((p) => p.kind === "long").reduce((s, p) => s + p.value, 0);
        if (total > 0) dealDamage(run, target, total);
        break;
      }
      case "hedge":
        c.hedge += fx.amount;
        break;
      case "hedgeFromPositions": {
        const total = c.positions.reduce((s, p) => s + p.value, 0);
        c.hedge += Math.min(fx.max, fx.flat + Math.floor(total / 2));
        break;
      }
      case "retainHedge":
        c.retainHedge = Math.max(c.retainHedge, fx.share);
        break;
      case "openLong": {
        const low = fx.valueIfLowCapital !== undefined && run.capital * 2 < run.maxCapital;
        const v = low ? fx.valueIfLowCapital! : fx.value;
        openPosition(run, "long", v, v, true);
        break;
      }
      case "openShort":
        openPosition(run, "short", fx.value, fx.growthPerTurn, true);
        break;
      case "addToLongs":
        for (const p of c.positions) if (p.kind === "long") p.value += fx.amount;
        break;
      case "multiplyLongs":
        for (const p of c.positions) if (p.kind === "long") p.value *= fx.factor;
        break;
      case "closePosition": {
        const p = takePosition(c, ctx.positionId);
        dealDamage(run, target, p.value + (fx.bonus ?? 0));
        break;
      }
      case "closeAll": {
        const total = c.positions.reduce((s, p) => s + p.value, 0);
        c.positions = [];
        const dmg = Math.floor(total * fx.share);
        if (dmg > 0) dealDamage(run, target, dmg);
        break;
      }
      case "rollOver": {
        const p = takePosition(c, ctx.positionId);
        dealDamage(run, target, p.value);
        // The new Long keeps the old position's growth rate. (Growing by its full value
        // made repeated Roll Overs double every turn.)
        if (p.value > 0) openPosition(run, "long", p.value, p.growthPerTurn, false);
        break;
      }
      case "draw":
        drawCards(run, fx.n);
        break;
      case "gainHype":
        c.hype += fx.n;
        break;
      case "weaken":
        target.strength -= fx.amount;
        break;
      case "status":
        c.statuses[fx.status] = Math.max(c.statuses[fx.status], fx.turns);
        break;
      case "power":
        c.powers[fx.power] = true;
        break;
      case "addJunk": {
        if (fx.to === "deck") {
          const inst: CardInstance = { uid: run.nextUid++, id: fx.card, upgraded: false };
          run.deck.push(inst);
          c.discard.push(inst.uid);
        } else addTempCard(run, fx.card);
        break;
      }
      case "exhaustJunkInHand": {
        const junk = c.hand.filter((uid) => getCard(findCard(run, uid).id).type === "junk");
        c.hand = c.hand.filter((uid) => !junk.includes(uid));
        for (const uid of junk) {
          c.hedge += fx.hedgeEach;
          exhaustCard(run, uid);
        }
        break;
      }
      case "shiftLeverage": {
        const next = c.leverageIndex + (fx.dir === "up" ? 1 : -1);
        c.leverageIndex = Math.max(0, Math.min(LEVERAGE_STEPS.length - 1, next));
        break;
      }
      default: {
        const never: never = fx;
        throw new Error(`Unhandled effect ${JSON.stringify(never)} on ${def.id}`);
      }
    }
  }
}

export type { EnemyDef };
