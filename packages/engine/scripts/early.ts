/**
 * Early-death check: full bot runs per trader at A0 on random-ish seeds, reporting how many
 * die by Act 1 floor 9, how many die in Act 1 at all, and how many clear Act 1.
 *
 *   npx tsx scripts/early.ts [runs=300] [volatility=choppy]
 */
import { createRun, NEUTRAL_MODIFIERS, playBotRun, TRADER_IDS, type Volatility } from "../src/index.js";

const runs = Number(process.argv[2] ?? 300);
const volatility = (process.argv[3] ?? "choppy") as Volatility;
for (const trader of TRADER_IDS) {
  let by9 = 0, act1 = 0, cleared1 = 0, floors = 0;
  for (let i = 0; i < runs; i++) {
    const run = createRun({ seed: `early-${trader}-${i}`, mode: "free", trader, ascension: 0, modifiers: { ...NEUTRAL_MODIFIERS, volatility }, acts: 3 });
    const { state } = playBotRun(run, `bot-${i}`);
    const dead = state.phase === "gameover";
    if (dead && state.act === 1 && state.floor <= 9) by9++;
    if (dead && state.act === 1) act1++;
    if (state.act > 1 || state.phase === "victory") cleared1++;
    floors += state.stats.floorsCleared;
  }
  const pct = (n: number) => `${((n / runs) * 100).toFixed(1)}%`.padStart(6);
  console.log(`${trader.padEnd(6)} dead by A1 floor 9 ${pct(by9)} · dead in Act 1 ${pct(act1)} · cleared Act 1 ${pct(cleared1)} · avg floors ${(floors / runs).toFixed(1)}`);
}
