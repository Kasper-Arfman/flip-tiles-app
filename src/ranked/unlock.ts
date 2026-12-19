// Which ranked difficulties are open: each opens with a stage, as soon as that stage is open
// (unlocked: its stars don't matter). Which stage: unlockDifficulty in rules.ts.
import { TIERS, type Tier } from "../levels/levels";
import { isTierOpen } from "../progress";
import type { RankedMode } from "./puzzles";
import { unlockDifficulty } from "./rules";

// The stage that opens a mode's difficulty
export function unlockStage(mode: RankedMode, difficulty: number): Tier | undefined {
  const stage = unlockDifficulty(mode, difficulty);
  return TIERS.find((t) => t.difficulty === stage);
}

export function isDifficultyOpen(mode: RankedMode, difficulty: number): boolean {
  const stage = unlockStage(mode, difficulty);
  return stage !== undefined && isTierOpen(stage);
}
