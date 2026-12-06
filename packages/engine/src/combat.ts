import { clone } from "./clone.js";
import { cardStats, getCard } from "./content/cards.js";
import { getEnemy, MAX_ENEMIES } from "./content/enemies.js";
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

export const LEVERAGE_STEPS = [1, 2, 3] as const;
/**
 * Extra Cash for winning a fight, by the leverage you held through the last enemy turn
 * (+0%, +30%, +75%). Raising it on the killing blow earns nothing.
 */
export const LEVERAGE_CASH_BONUS = [0, 0.3, 0.75] as const;
export const HAND_SIZE = 5;
export const MAX_HAND = 10;
export const BASE_HYPE = 3;
export const MAX_POSITIONS = 3;
export const SHORT_GROWTH_ON_HIT = 3;
export const BEAR_MARKET_SHRINK = 3;
/** Most cards that card effects (and relics/powers) can draw in one turn. Stops draw loops. */
export const EFFECT_DRAW_CAP = 10;
/** Stop Loss: most damage per hit at top leverage. */
export const STOP_LOSS_CAP = 15;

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
  const asc = run.config.ascension;
  const enemies: EnemyState[] = enemyIds.map((defId, i) => {
    const def = getEnemy(defId);
    const hp = scaledHp(def.kind, nextInt(rng, def.hp[0], def.hp[1]), asc);
    let strength = 0;
    if (def.kind === "elite" && asc >= 3) strength += 1;
    return {
      uid: i + 1,
      defId,
      hp,
      maxHp: hp,
      block: 0,
      strength,
      patternIndex: 0,
      phase2: false,
      intent: { move: "none" },
      alive: true,
      fled: false,
    };
  });
  // The Rug Lord picks which relic to take from the shared seed too.
  const spawns = new Set(enemyIds.flatMap((id) => getEnemy(id).onSpawn ?? []));
  let stolenRelic: string | null = null;
  if (spawns.has("stealRelic")) {
    const candidates = run.relics.filter((r) => r !== "circuit_fuse" || run.relics.length === 1);
    if (candidates.length > 0) {
      stolenRelic = pick(rng, candidates);
      run.relics = run.relics.filter((r) => r !== stolenRelic);
    }
  }

  // In a sealed run the shuffle and everything after it use server entropy.
  if (entropy) rng = seedRng(entropy, `combat:${run.act}:${nodeId}`);
  const drawPile = shuffle(rng, run.deck.map((c) => c.uid));
  const c: CombatState = {
    room,
    rng,
    turn: 0,
    hype: 0,
    hedge: (hasRelic(run, "deep_pockets") ? 10 : 0) + (hasRelic(run, "whale_wallet") ? 10 : 0),
    retainHedge: 0,
    leverageIndex: 0,
    leverageShiftedThisTurn: false,
    leverageRaisedThisTurn: false,
    heldLeverageIndex: 0,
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
    powers: { diamondHands: false, compoundInterest: false, copyTrader: false, algoTrading: false, iceberg: false, luckyStreak: false },
    cardsPlayed: 0,
    firstLongOpened: false,
    firstPositionOpened: false,
    bearMarket: false,
    cashStolen: 0,
    playedThisTurn: 0,
    nonSkillPlayed: 0,
    doubleNext: false,
    effectDraws: 0,
    hypeDrain: 0,
    rateHike: 0,
    marginSpiral: false,
    wild: spawns.has("wildMarket"),
    stolenRelic,
    rerollAvailable: hasRelic(run, "lucky_dice"),
    theftBlocked: false,
    fuseUsed: false,
  };
  run.combat = c;

  if (hasRelic(run, "seed_round")) openPosition(run, "long", 3, 3, false);
  if (run.carryLongFights > 0) {
    openPosition(run, "long", 10, 10, false);
    run.carryLongFights -= 1;
  }
  startPlayerTurn(run);
}

/** Enemy health after Ascension (A2 normals, A3 elites, A8 bosses: +10%). */
export function scaledHp(kind: EnemyDef["kind"], hp: number, ascension: number): number {
  const up = (kind === "normal" && ascension >= 2) || (kind === "elite" && ascension >= 3) || (kind === "boss" && ascension >= 8);
  return up ? Math.round(hp * 1.1) : hp;
}

// ---------------------------------------------------------------------------
// Turn flow
// ---------------------------------------------------------------------------

function startPlayerTurn(run: RunState): void {
  const c = run.combat!;
  c.turn += 1;
  run.stats.turns += 1;
  if (c.turn > 1) {
    c.hedge = Math.floor(c.hedge * Math.max(c.retainHedge, c.powers.iceberg ? 0.5 : 0));
    c.retainHedge = 0;
    for (const p of c.positions) {
      if (p.kind === "long") {
        if (c.bearMarket) p.value = Math.max(0, p.value - BEAR_MARKET_SHRINK);
        else {
          const growth = c.powers.compoundInterest ? Math.floor(p.growthPerTurn * 1.5) : p.growthPerTurn;
          p.value += Math.max(0, growth + marketLongBonus(run) - c.rateHike);
        }
      } else {
        p.value += p.growthPerTurn;
      }
    }
    c.statuses.fomo = Math.max(0, c.statuses.fomo - 1);
    c.statuses.diamondHands = Math.max(0, c.statuses.diamondHands - 1);
  }
  if (c.marginSpiral) forceLeverageUp(run);
  c.hype = Math.max(0, BASE_HYPE + (c.turn === 1 && hasRelic(run, "energy_drink") ? 1 : 0) - c.hypeDrain);
  c.hypeDrain = 0;
  c.playedThisTurn = 0;
  c.doubleNext = false;
  c.effectDraws = 0;
  c.leverageShiftedThisTurn = false;
  c.leverageRaisedThisTurn = false;
  const draws = Math.max(0, HAND_SIZE - c.statuses.panic);
  c.statuses.panic = 0;
  drawCards(run, draws);
  for (const e of c.enemies) if (e.alive) e.intent = turnIntent(run, e);
}

/** Shown in place of an intent nobody can see yet. */
export const HIDDEN_MOVE = "hidden";

/** True if this enemy's move stays secret until it acts (Dark Pool Scanner reveals it). */
export function intentIsHidden(run: RunState, e: EnemyState): boolean {
  return !!getEnemy(e.defId).hiddenIntent && !hasRelic(run, "dark_pool_scanner");
}

/**
 * The intent an enemy shows at the start of a turn. A hidden enemy shows nothing: its
 * move is rolled only when it acts (from that turn's entropy in sealed runs), so not even
 * a modified client can read it from the game state.
 */
function turnIntent(run: RunState, e: EnemyState): Intent {
  return intentIsHidden(run, e) ? { move: HIDDEN_MOVE } : chooseIntent(run, e);
}

function chooseIntent(run: RunState, e: EnemyState): Intent {
  const c = run.combat!;
  const def = getEnemy(e.defId);
  const pattern = e.phase2 && def.phase2Pattern ? def.phase2Pattern : def.pattern;
  // Hidden-intent enemies have no readable cycle: each turn is a fresh pick from their moves.
  if (def.hiddenIntent) {
    const options = pattern.filter((m) => def.moves[m]?.flee === undefined);
    return intentFor(c, def, pick(c.rng, options));
  }
  let moveName = pattern[e.patternIndex % pattern.length]!;
  e.patternIndex += 1;
  // Volatility makes enemies less predictable (never for a scripted flee).
  const chance = { calm: 0, choppy: 0.15, wild: 0.35 }[c.wild ? "wild" : run.config.modifiers.volatility];
  if (def.moves[moveName]?.flee === undefined && nextFloat(c.rng) < chance) {
    const options = pattern.filter((m) => def.moves[m]?.flee === undefined);
    moveName = pick(c.rng, options);
  }
  return intentFor(c, def, moveName);
}

function intentFor(c: CombatState, def: EnemyDef, moveName: string): Intent {
  const move = def.moves[moveName];
  if (!move) throw new Error(`Enemy ${def.id} has no move ${moveName}`);
  const intent = clone(move);
  // A summon with no free seat at the table is dropped, so the intent shows what will happen.
  if (intent.summon && aliveEnemies(c).length >= MAX_ENEMIES) delete intent.summon;
  return intent;
}

/** Lucky Dice: swap one enemy's intent for a different move from its pattern. */
export function rerollIntent(run: RunState, targetUid: number, entropy: string | null = null): void {
  const c = run.combat!;
  if (!c.rerollAvailable) fail("No re-roll left this fight");
  const e = aliveEnemies(c).find((x) => x.uid === targetUid) ?? fail(`Enemy ${targetUid} is not a valid target`);
  if (e.intent.move === HIDDEN_MOVE) fail("You can't re-roll an intent you can't see");
  const def = getEnemy(e.defId);
  const pattern = e.phase2 && def.phase2Pattern ? def.phase2Pattern : def.pattern;
  const options = [...new Set(pattern)].filter((m) => m !== e.intent.move && def.moves[m]?.flee === undefined);
  if (options.length === 0) fail(`${def.name} has nothing else to do`);
  if (entropy) c.rng = seedRng(entropy, `reroll:${run.actionCount}`);
  e.intent = intentFor(c, def, pick(c.rng, options));
  c.rerollAvailable = false;
}

/** The move an enemy will use after the current one, ignoring volatility (Insider Tip). */
export function upcomingMove(e: EnemyState): string {
  const def = getEnemy(e.defId);
  const pattern = e.phase2 && def.phase2Pattern ? def.phase2Pattern : def.pattern;
  return pattern[e.patternIndex % pattern.length]!;
}

export function drawCards(run: RunState, n: number, fromEffect = false): void {
  const c = run.combat!;
  if (fromEffect) {
    n = Math.max(0, Math.min(n, EFFECT_DRAW_CAP - (c.effectDraws ?? 0)));
    c.effectDraws = (c.effectDraws ?? 0) + n;
  }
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
  if (dir === "down" && c.leverageRaisedThisTurn) fail("Leverage went up this turn: it can't come down until next turn");
  c.leverageIndex = next;
  c.leverageShiftedThisTurn = true;
  if (dir === "up") c.leverageRaisedThisTurn = true;
}

export function endTurn(run: RunState, entropy: string | null = null): void {
  const c = run.combat!;
  for (const uid of c.hand) {
    const def = getCard(findCard(run, uid).id);
    if ((def.heldPenalty ?? 0) > 0) loseCapital(run, def.heldPenalty!);
    if (def.heldLeverageUp) forceLeverageUp(run);
  }
  c.discard.push(...c.hand);
  c.hand = [];
  if (combatOutcome(run)) return;

  // Everything random from here on (hidden moves, Black Swan flips, summons, next turn's
  // draws and intents) comes from fresh entropy in sealed runs, revealed only after the
  // player has committed to ending the turn.
  if (entropy) c.rng = seedRng(entropy, `turn:${c.turn + 1}`);
  c.heldLeverageIndex = c.leverageIndex;
  // A snapshot: anyone summoned this turn waits for the next one to act.
  for (const e of [...c.enemies]) {
    if (!e.alive) continue;
    if (e.intent.move === HIDDEN_MOVE) e.intent = chooseIntent(run, e);
    enemyAct(run, e);
    if (combatOutcome(run)) return;
  }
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
    stealCash(run, it.flee.stealCash);
    e.alive = false;
    e.fled = true;
    return;
  }
  const def = getEnemy(e.defId);
  if (it.rug) c.hedge = 0;
  if (it.strength) e.strength += it.strength;
  if (it.block) e.block += it.block;
  if (it.heal) e.hp = Math.min(e.maxHp, e.hp + it.heal);
  if (it.shieldAllies) for (const o of aliveEnemies(c)) if (o !== e) o.block += it.shieldAllies;
  if (it.rallyAllies) for (const o of aliveEnemies(c)) o.strength += it.rallyAllies;
  if (it.leverageUp) forceLeverageUp(run);
  if (it.liquidate) liquidate(run);
  if (it.rateHike) c.rateHike += it.rateHike;
  if (it.swan) swanEvent(run);
  if (it.stealCash) stealCash(run, it.stealCash);
  if (it.attack) {
    const bossMult = def.kind === "boss" && run.config.ascension >= 13 ? 1.1 : 1;
    for (let i = 0; i < it.attack.times; i++) {
      takeHit(run, Math.max(0, it.attack.damage + e.strength + marketHitBonus(run)), bossMult);
      if (run.capital <= 0) return;
    }
  }
  if (it.addJunk) {
    const n = it.addJunk.count + (run.config.ascension >= 12 ? 1 : 0);
    for (let i = 0; i < n; i++) addTempCard(run, it.addJunk.card);
  }
  if (it.panic) c.statuses.panic += it.panic;
  if (it.drainHype) c.hypeDrain += it.drainHype;
  if (it.summon) summon(run, it.summon);
}

/** Market Seed: when a sector is down, every enemy hit is 1 harder. */
export function marketHitBonus(run: RunState): number {
  return run.config.modifiers.sectorsDown.length > 0 ? 1 : 0;
}

/** Market Seed: when a sector is up, Longs grow 1 faster. */
export function marketLongBonus(run: RunState): number {
  return run.config.modifiers.sectorsUp.length > 0 ? 1 : 0;
}

function stealCash(run: RunState, amount: number): void {
  const c = run.combat!;
  if (hasRelic(run, "cold_wallet") && !c.theftBlocked) {
    c.theftBlocked = true;
    return;
  }
  const stolen = Math.min(run.cash, amount);
  run.cash -= stolen;
  c.cashStolen += stolen;
}

/** Enemies pushing your leverage up (Margin Buffer stops them). */
function forceLeverageUp(run: RunState): void {
  const c = run.combat!;
  if (hasRelic(run, "margin_buffer")) return;
  c.leverageIndex = Math.min(LEVERAGE_STEPS.length - 1, c.leverageIndex + 1);
}

/** Black Swan: every open position doubles, or every one is wiped. */
function swanEvent(run: RunState): void {
  const c = run.combat!;
  if (c.positions.length === 0) return;
  if (nextFloat(c.rng) < 0.5) for (const p of c.positions) p.value *= 2;
  else if (!(c.powers.diamondHands || c.statuses.diamondHands > 0)) c.positions = c.positions.filter((p) => p.protected);
}

function summon(run: RunState, defId: string): void {
  const c = run.combat!;
  if (aliveEnemies(c).length >= MAX_ENEMIES) return;
  const def = getEnemy(defId);
  const hp = scaledHp(def.kind, nextInt(c.rng, def.hp[0], def.hp[1]), run.config.ascension);
  const uid = Math.max(...c.enemies.map((x) => x.uid)) + 1;
  const e: EnemyState = {
    uid, defId, hp, maxHp: hp, block: 0, strength: 0, patternIndex: 0, phase2: false,
    intent: { move: "none" }, alive: true, fled: false,
  };
  // It sits out this enemy turn; the player turn that follows rolls its first move.
  c.enemies.push(e);
}

/** The position Liquidate would take: your biggest unprotected one (null if none). */
export function liquidationTarget(c: CombatState): Position | null {
  const exposed = c.positions.filter((p) => !p.protected);
  if (exposed.length === 0) return null;
  return [...exposed].sort((a, b) => b.value - a.value || a.id - b.id)[0]!;
}

/** Liquidate takes your biggest unprotected position, unless your Hedge covers its value. */
function liquidate(run: RunState): void {
  const c = run.combat!;
  if (c.powers.diamondHands || c.statuses.diamondHands > 0) return;
  const target = liquidationTarget(c);
  if (!target || c.hedge >= target.value) return;
  c.positions = c.positions.filter((p) => p !== target);
}

function takeHit(run: RunState, raw: number, mult = 1): void {
  const c = run.combat!;
  let dmg = raw * leverage(c) * mult;
  if (c.statuses.fomo > 0) dmg *= 1.25;
  if (run.config.ascension >= 4) dmg *= 1.1;
  dmg = Math.floor(dmg);
  if (hasRelic(run, "stop_loss") && c.leverageIndex === LEVERAGE_STEPS.length - 1) dmg = Math.min(dmg, STOP_LOSS_CAP);
  const absorbed = Math.min(c.hedge, dmg);
  c.hedge -= absorbed;
  let through = dmg - absorbed;
  if (through >= run.capital && hasRelic(run, "circuit_fuse") && !c.fuseUsed) {
    c.fuseUsed = true;
    through = run.capital - 1;
  }
  if (through > 0) {
    loseCapital(run, through);
    for (const p of c.positions) if (p.kind === "short") p.value += SHORT_GROWTH_ON_HIT;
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
  const def = getEnemy(e.defId);
  if (e.hp <= 0) {
    e.alive = false;
    if (def.holdsRelic) returnStolenRelic(run);
    return;
  }
  if (def.phase2Pattern && !e.phase2 && e.hp * 2 <= e.maxHp) {
    e.phase2 = true;
    e.patternIndex = 0;
    if (def.phase2Effect === "bearMarket") c.bearMarket = true;
    if (def.phase2Effect === "marginSpiral") c.marginSpiral = true;
    if (def.kind === "boss" && run.config.ascension >= 15) {
      e.strength += 3;
      e.block += 20;
    }
  }
}

/** Give back the relic the Rug Lord took (its Liquidity Pool died, or the fight ended). */
export function returnStolenRelic(run: RunState): void {
  const c = run.combat;
  if (!c?.stolenRelic) return;
  run.relics.push(c.stolenRelic);
  c.stolenRelic = null;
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

function addTempCard(run: RunState, id: string, to: "hand" | "discard" = "discard"): void {
  const c = run.combat!;
  const inst: CardInstance = { uid: c.nextTempUid++, id, upgraded: false };
  c.tempCards.push(inst);
  (to === "hand" ? c.hand : c.discard).push(inst.uid);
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

/** Every effect, including the ones inside coin-flip branches. */
export function flatEffects(effects: Effect[]): Effect[] {
  return effects.flatMap((e) => (e.op === "coinFlip" ? [e, ...flatEffects(e.heads), ...flatEffects(e.tails)] : [e]));
}

const LONG_OPS = new Set<Effect["op"]>(["addToLongs", "multiplyLongs", "damageFromLongs", "loseLongs"]);
const SHORT_OPS = new Set<Effect["op"]>(["addToShorts"]);

/**
 * Why a card can't do anything right now (null if it can). A card whose every effect needs a
 * Long (or Short) is blocked while you hold none, so Hype is never spent on nothing.
 */
export function noTargetReason(c: CombatState, effects: Effect[]): string | null {
  const top = effects.filter((e) => e.op !== "coinFlip");
  const flips = effects.filter((e): e is Extract<Effect, { op: "coinFlip" }> => e.op === "coinFlip");
  const all = [...top, ...flips.flatMap((f) => [...f.heads, ...f.tails])];
  if (all.length === 0) return null;
  if (all.every((e) => LONG_OPS.has(e.op)) && !c.positions.some((p) => p.kind === "long")) return "You have no open Long";
  if (all.every((e) => SHORT_OPS.has(e.op)) && !c.positions.some((p) => p.kind === "short")) return "You have no open Short";
  return null;
}

function validate(run: RunState, effects: Effect[], ctx: PlayContext): void {
  const c = run.combat!;
  const flat = flatEffects(effects);
  const opens = effects.filter((e) => e.op === "openLong" || e.op === "openShort").length;
  const closes = flat.some((e) => e.op === "closePosition" || e.op === "closeAll" || e.op === "rollOver");
  if (closes) {
    if (c.positions.length === 0) fail("No open position to close");
    for (const e of flat) {
      if (e.op === "closeAll" && e.kind && !c.positions.some((p) => p.kind === e.kind)) fail(`No open ${e.kind} to close`);
    }
    if (ctx.positionId !== undefined && !c.positions.some((p) => p.id === ctx.positionId)) {
      fail(`No open position ${ctx.positionId}`);
    }
  }
  if (opens > 0 && c.positions.length + opens > MAX_POSITIONS) fail(`You can hold at most ${MAX_POSITIONS} positions`);
  const reason = noTargetReason(c, effects);
  if (reason) fail(reason);
}

export function playCard(
  run: RunState,
  uid: number,
  targetUid: number | undefined,
  positionId: number | undefined,
  entropy: string | null = null,
): void {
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
  // A gamble card in a sealed run: its flip comes from entropy revealed after the play.
  if (entropy) c.rng = seedRng(entropy, `play:${run.actionCount}`);

  c.hype -= cost;
  c.hand.splice(handIdx, 1);
  c.cardsPlayed += 1;
  c.playedThisTurn += 1;
  run.stats.cardsPlayed += 1;
  const doubled = !!c.doubleNext && def.type !== "play";
  if (doubled) c.doubleNext = false;
  resolveEffects(run, def, effects, ctx);
  let copies = doubled ? 1 : 0;
  if (def.type !== "play") {
    c.nonSkillPlayed = (c.nonSkillPlayed ?? 0) + 1;
    if (c.powers.copyTrader && c.nonSkillPlayed % 3 === 0) copies += 1;
  }
  for (let i = 0; i < copies && !combatOutcome(run); i++) {
    // The copy fizzles quietly if it can no longer apply (e.g. nothing left to close).
    try {
      validate(run, effects, { ...ctx, positionId: undefined });
      resolveEffects(run, def, effects, { ...ctx, positionId: undefined });
    } catch (err) {
      if (!(err instanceof EngineError)) throw err;
    }
  }

  if (c.powers.algoTrading && cost === 0 && def.type !== "junk" && !combatOutcome(run)) drawCards(run, 1, true);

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
  if (hasRelic(run, "paper_shredder")) drawCards(run, 2, true);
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
        openPosition(run, "short", fx.value + (hasRelic(run, "whale_wallet") ? 2 : 0), fx.growthPerTurn, true);
        break;
      case "addToShorts":
        for (const p of c.positions) if (p.kind === "short") p.value += fx.amount;
        break;
      case "loseLongs":
        c.positions = c.positions.filter((p) => p.kind !== "long");
        break;
      case "damageFromHedge": {
        const dmg = Math.floor(c.hedge * fx.share);
        if (dmg > 0) dealDamage(run, target, dmg);
        if (fx.spend) c.hedge -= Math.floor(c.hedge * fx.spend);
        break;
      }
      case "damagePerCardPlayed":
        dealDamage(run, target, fx.amount * c.playedThisTurn);
        break;
      case "setLeverage": {
        const next = Math.max(0, Math.min(LEVERAGE_STEPS.length - 1, fx.index));
        if (next > c.leverageIndex) c.leverageRaisedThisTurn = true;
        if (next >= c.leverageIndex || !c.leverageRaisedThisTurn) c.leverageIndex = next;
        break;
      }
      case "coinFlip": {
        const heads = nextFloat(c.rng) < 0.5;
        if (c.powers.luckyStreak) {
          if (heads) c.hype += 1;
          else c.hedge += 4;
        }
        resolveEffects(run, def, heads ? fx.heads : fx.tails, ctx);
        break;
      }
      case "addToLongs":
        for (const p of c.positions) if (p.kind === "long") p.value += fx.amount;
        break;
      case "multiplyLongs":
        for (const p of c.positions) if (p.kind === "long") p.value *= fx.factor;
        break;
      case "closePosition": {
        const p = takePosition(c, ctx.positionId);
        const dmg = Math.floor((p.value + (fx.bonus ?? 0)) * (fx.mult ?? 1));
        if (dmg > 0) dealDamage(run, target, dmg);
        break;
      }
      case "closeAll": {
        const closing = c.positions.filter((p) => !fx.kind || p.kind === fx.kind);
        const total = closing.reduce((s, p) => s + p.value, 0);
        c.positions = c.positions.filter((p) => !closing.includes(p));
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
        drawCards(run, fx.n, true);
        break;
      case "drawIfLeveraged":
        if (c.leverageIndex >= fx.minIndex) drawCards(run, fx.n, true);
        break;
      case "doubleNext":
        c.doubleNext = true;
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
        for (let i = 0; i < (fx.count ?? 1); i++) {
          if (fx.to === "deck") {
            const inst: CardInstance = { uid: run.nextUid++, id: fx.card, upgraded: false };
            run.deck.push(inst);
            c.discard.push(inst.uid);
          } else addTempCard(run, fx.card, fx.to === "hand" && c.hand.length < MAX_HAND ? "hand" : "discard");
        }
        break;
      }
      case "exhaustJunkInHand": {
        const junk = c.hand.filter((uid) => getCard(findCard(run, uid).id).type === "junk");
        c.hand = c.hand.filter((uid) => !junk.includes(uid));
        for (const uid of junk) {
          c.hedge += fx.hedgeEach;
          exhaustCard(run, uid);
        }
        if (fx.damageEach && junk.length > 0) dealDamage(run, target, fx.damageEach * junk.length);
        break;
      }
      case "shiftLeverage": {
        // A card can't bring leverage back down in a turn it went up (the rest of the card still works).
        if (fx.dir === "down" && c.leverageRaisedThisTurn) break;
        const next = Math.max(0, Math.min(LEVERAGE_STEPS.length - 1, c.leverageIndex + (fx.dir === "up" ? 1 : -1)));
        if (next > c.leverageIndex) c.leverageRaisedThisTurn = true;
        c.leverageIndex = next;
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
