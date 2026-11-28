// Which ranked difficulties are open: each opens with a stage, as soon as that stage is open
// (unlocked: its stars don't matter)
//   flips  difficulty d: stage d (4 Delta, 5 Epsilon, 6 Zeta, ..., 12 Mu)
//   moves  difficulty m: stage 2m - 4, every other stage (4 Delta, 5 Zeta, 6 Theta, 7 Kappa, 8 Mu)
// (A stage's number is its difficulty: the fewest flips of its levels.)
import { TIERS, type Tier } from "../levels/levels";
import { isTierOpen } from "../progress";
import type { RankedMode } from "./puzzles";

// The stage that opens a mode's difficulty
export function unlockStage(mode: RankedMode, difficulty: number): Tier | undefined {
  const stage = mode === "flips" ? difficulty : 2 * difficulty - 4;
  return TIERS.find((t) => t.difficulty === stage);
}

export function isDifficultyOpen(mode: RankedMode, difficulty: number): boolean {
  const stage = unlockStage(mode, difficulty);
  return stage !== undefined && isTierOpen(stage);
}
