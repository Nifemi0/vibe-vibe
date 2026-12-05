import { hashHex } from "./rng.js";
import type { RunState } from "./types.js";

/** Score weights. First-pass numbers, meant to be tuned with real players. */
export const SCORE_WEIGHTS = {
  floor: 100,
  elite: 150,
  boss: 500,
  victory: 1000,
  capital: 5,
  leverageStep: 40,
  efficiencyMax: 200,
  turnPenalty: 2,
} as const;

export interface ScoreBreakdown {
  floors: number;
  elites: number;
  bosses: number;
  victory: number;
  capital: number;
  leverage: number;
  efficiency: number;
  turnPenalty: number;
  total: number;
}

/**
 * Score = floors cleared, damage efficiency, Capital left, leverage bonus and time
 * (turns are the deterministic stand-in for time). Never negative.
 */
export function scoreRun(run: RunState): ScoreBreakdown {
  const s = run.stats;
  const w = SCORE_WEIGHTS;
  const dealtShare = s.damageDealt + s.damageTaken > 0 ? s.damageDealt / (s.damageDealt + s.damageTaken) : 0;
  const parts = {
    floors: s.floorsCleared * w.floor,
    elites: s.elitesKilled * w.elite,
    bosses: s.bossesKilled * w.boss,
    victory: run.phase === "victory" ? w.victory : 0,
    capital: Math.max(0, run.capital) * w.capital,
    leverage: s.leverageFinishes * w.leverageStep,
    efficiency: Math.floor(dealtShare * w.efficiencyMax),
    turnPenalty: -s.turns * w.turnPenalty,
  };
  const total = Math.max(0, Object.values(parts).reduce((a, b) => a + b, 0));
  return { ...parts, total };
}

export type RunStatus = "victory" | "gameover" | "in_progress";

export interface RunSummary {
  status: RunStatus;
  act: number;
  floor: number;
  floorsCleared: number;
  capital: number;
  score: number;
  breakdown: ScoreBreakdown;
  stats: RunState["stats"];
  actions: number;
  /** Hash of the final state; client and server must agree on it. */
  checksum: string;
}

export function stateChecksum(run: RunState): string {
  return hashHex(JSON.stringify(run));
}

export function summarize(run: RunState): RunSummary {
  const breakdown = scoreRun(run);
  return {
    status: run.phase === "victory" ? "victory" : run.phase === "gameover" ? "gameover" : "in_progress",
    act: run.act,
    floor: run.floor,
    floorsCleared: run.stats.floorsCleared,
    capital: run.capital,
    score: breakdown.total,
    breakdown,
    stats: { ...run.stats },
    actions: run.actionCount,
    checksum: stateChecksum(run),
  };
}
