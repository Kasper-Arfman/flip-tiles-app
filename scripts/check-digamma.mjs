// Checks src/levels/digamma.json: each level's solution solves its board within its target and
// forces. Run: node scripts/check-digamma.mjs
import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync(new URL("../src/levels/digamma.json", import.meta.url), "utf8"));
for (const [goal, l] of Object.entries(data.levels)) {
  const N = l.size, b = l.board.join("").split("").map(Number);
  for (const k of l.solution.flips) {
    const r = Math.floor(k / N), c = k % N;
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (r + dr >= 0 && r + dr < N && c + dc >= 0 && c + dc < N) b[(r + dr) * N + c + dc] ^= 1;
    }
  }
  for (const k of l.solution.forces) b[k] ^= 1;
  const moves = l.solution.flips.length + l.solution.forces.length;
  const ok = b.every((v) => v === b[0]) && moves <= l.target && l.solution.forces.length <= l.forces;
  if (!ok) throw new Error(`${goal}: the solution doesn't solve it within ${l.target} moves and ${l.forces} forces`);
  console.log(`${goal}: ${N}x${N}, ${moves} moves (${l.solution.forces.length} forces), ok`);
}
