/**
 * Balance sim: plays many bot runs per trader and Ascension and prints how far they get.
 *
 *   npx tsx scripts/balance.ts [runsPerCell=200] [ascensions=0,5,10,15]
 *
 * The bot is a simple heuristic player, much weaker than a person, so read the numbers as
 * relative (trader vs trader, act vs act, A0 vs A15), not as real win rates.
 */
import {
  createRun,
  DROPPABLE_RELICS,
  generateMap,
  getEnemy,
  NEUTRAL_MODIFIERS,
  nextFloat,
  pick,
  playBotRun,
  applyAction,
  botAction,
  rewardPool,
  seedRng,
  TRADER_IDS,
  ENCOUNTERS,
  startCombat,
  startNodes,
  type RunState,
  type TraderId,
} from "../src/index.js";

const runs = Number(process.argv[2] ?? 200);
const ascensions = (process.argv[3] ?? "0,5,10,15").split(",").map(Number);
const mode = process.argv[4] ?? "acts";

/**
 * A run dropped at the start of `act` with the kind of deck a player who cleared the acts
 * before it would have: a few reward cards per act, a couple of upgrades and relics, and
 * most of their Capital. This measures each act on its own, so a weak Act 1 bot doesn't
 * hide how hard Acts 2 and 3 are.
 */
function startAtAct(trader: TraderId, asc: number, i: number, act: number, extraCards = 0): RunState {
  const run = createRun({ seed: `bal-${act}-${i}`, mode: "free", trader, ascension: asc, modifiers: { ...NEUTRAL_MODIFIERS }, acts: 3 });
  const rng = seedRng(`kit-${trader}-${act}-${i}`, "kit");
  run.phase = "map";
  run.bonusOptions = [];
  run.act = act;
  run.map = generateMap(run.config.seed, act, run.config.modifiers, asc);
  for (let a = 1; a <= act; a++) {
    const last = a === act;
    if (last && extraCards === 0) break;
    for (let k = 0; k < (last ? extraCards : 5); k++) {
      const r = nextFloat(rng);
      const rarity = r < 0.55 ? "common" : r < 0.9 ? "uncommon" : "rare";
      run.deck.push({ uid: run.nextUid++, id: pick(rng, rewardPool(trader, rarity)), upgraded: false });
    }
    if (last) break;
    for (let k = 0; k < 2; k++) {
      const up = run.deck.filter((c) => !c.upgraded);
      pick(rng, up).upgraded = true;
    }
    for (let k = 0; k < 2; k++) {
      const pool = DROPPABLE_RELICS.filter((r) => !run.relics.includes(r));
      run.relics.push(pick(rng, pool));
    }
    run.maxCapital += 5;
  }
  run.capital = Math.round(run.maxCapital * 0.8);
  run.cash = 80;
  return run;
}

interface Cell {
  wins: number;
  actReached: number[];
  floors: number;
  killers: Map<string, number>;
  bossKills: Map<string, number>;
  bossFights: Map<string, number>;
}

function killer(state: RunState): string {
  const c = state.combat;
  if (!c) return "(event)";
  return c.enemies.filter((e) => e.alive).map((e) => getEnemy(e.defId).name).join(" + ") || "?";
}

/** Play only the current fight with the bot. */
function playFight(start: RunState, botSeed: string): { dead: boolean; capital: number; turns: number } {
  const rng = seedRng(botSeed, "bot");
  const run = structuredClone(start);
  let n = 0;
  while (run.phase === "combat" && n++ < 3000) applyAction(run, botAction(run, rng));
  return { dead: run.phase === "gameover", capital: run.capital, turns: run.stats.turns - start.stats.turns };
}

const rows: string[] = [];
const deaths = new Map<string, number>();
const bossStats = new Map<string, { fights: number; kills: number }>();

if (mode === "encounters") {
  // Each encounter on its own, at full Capital, with a deck typical for where it shows up.
  console.log(`${runs} fights per encounter per trader; Capital lost as % of max (deaths count as 100%)\n`);
  const asc = ascensions[0]!;
  for (const act of [1, 2, 3]) {
    const t = ENCOUNTERS[act]!;
    const groups = [["easy", t.easy, 0], ["normal", t.normal, 2], ["elite", t.elite, 3], ["boss", t.boss, 5]] as const;
    for (const [kind, list, extra] of groups) {
      for (const enc of list) {
        const cols: string[] = [];
        let totalLoss = 0;
        let totalDeaths = 0;
        for (const trader of TRADER_IDS) {
          let loss = 0;
          let deathsN = 0;
          let turns = 0;
          for (let i = 0; i < runs; i++) {
            const run = startAtAct(trader, asc, i, act, extra);
            run.capital = run.maxCapital;
            const node = startNodes(run.map)[0]!;
            run.currentNode = node.id;
            run.phase = "combat";
            const room = kind === "boss" ? "boss" : kind === "elite" ? "elite" : "fight";
            startCombat(run, room, [...enc.enemies], `${node.id}-${i}`);
            const before = run.capital;
            const fight = playFight(run, `enc-${trader}-${i}`);
            loss += fight.dead ? 1 : (before - fight.capital) / run.maxCapital;
            deathsN += fight.dead ? 1 : 0;
            turns += fight.turns;
          }
          totalLoss += loss;
          totalDeaths += deathsN;
          cols.push(`${trader} ${`${Math.round((100 * loss) / runs)}%`.padStart(4)}`);
        }
        const n = runs * TRADER_IDS.length;
        console.log(
          `act${act} ${kind.padEnd(6)} ${enc.enemies.map((id) => getEnemy(id).name).join(" + ").padEnd(42)} lost ${`${Math.round((100 * totalLoss) / n)}%`.padStart(4)}  died ${`${Math.round((100 * totalDeaths) / n)}%`.padStart(4)}  | ${cols.join("  ")}`,
        );
      }
    }
  }
  process.exit(0);
}

if (mode === "per-act") {
  console.log(`${runs} bot runs per row; each act starts with a typical deck for that depth\n`);
  for (const asc of ascensions) {
    for (const trader of TRADER_IDS) {
      const cols: string[] = [];
      for (const act of [1, 2, 3]) {
        let cleared = 0;
        for (let i = 0; i < runs; i++) {
          const start = act === 1 ? startAtAct(trader, asc, i, 1) : startAtAct(trader, asc, i, act);
          if (act === 1) start.capital = start.maxCapital;
          const { state } = playBotRun(start, `bot-${trader}-${act}-${i}`, 20000);
          if (state.act > act || state.phase === "victory") cleared += 1;
          else if (state.phase === "gameover") {
            const k = `A${act} ${killer(state)}`;
            deaths.set(k, (deaths.get(k) ?? 0) + 1);
          }
        }
        cols.push(`act${act} ${`${((100 * cleared) / runs).toFixed(0)}%`.padStart(4)}`);
      }
      console.log(`A${String(asc).padEnd(3)} ${trader.padEnd(6)} clears: ${cols.join("  ")}`);
    }
  }
  console.log("\nTop killers:");
  for (const [k, n] of [...deaths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(5)}  ${k}`);
  process.exit(0);
}

for (const asc of ascensions) {
  for (const trader of TRADER_IDS) {
    const cell: Cell = { wins: 0, actReached: [0, 0, 0, 0], floors: 0, killers: new Map(), bossKills: new Map(), bossFights: new Map() };
    for (let i = 0; i < runs; i++) {
      const start = createRun({ seed: `bal-${i}`, mode: "free", trader, ascension: asc, modifiers: { ...NEUTRAL_MODIFIERS, volatility: i % 3 === 0 ? "choppy" : "calm" }, acts: 3 });
      const { state } = playBotRun(start, `bot-${trader}-${i}`, 20000);
      if (state.phase === "victory") cell.wins += 1;
      cell.actReached[state.act]! += 1;
      cell.floors += state.stats.floorsCleared;
      if (state.phase === "gameover") {
        const k = killer(state);
        deaths.set(`A${state.act} ${k}`, (deaths.get(`A${state.act} ${k}`) ?? 0) + 1);
        if (state.combat?.room === "boss") {
          const b = k.split(" + ").pop()!;
          const s = bossStats.get(b) ?? { fights: 0, kills: 0 };
          s.fights += 1;
          bossStats.set(b, s);
        }
      }
    }
    const pct = (n: number) => `${((100 * n) / runs).toFixed(0)}%`.padStart(4);
    rows.push(
      `A${String(asc).padEnd(3)} ${trader.padEnd(6)} win ${pct(cell.wins)} | died in act1 ${pct(cell.actReached[1]!)} act2 ${pct(cell.actReached[2]! )} act3 ${pct(cell.actReached[3]! - cell.wins)} | avg floors ${(cell.floors / runs).toFixed(1)}`,
    );
  }
}
console.log(`${runs} bot runs per row (3 acts)\n`);
console.log(rows.join("\n"));
console.log("\nTop killers:");
for (const [k, n] of [...deaths.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${String(n).padStart(5)}  ${k}`);
console.log("\nBoss deaths:");
for (const [k, v] of bossStats) console.log(`  ${String(v.fights).padStart(5)}  ${k}`);
