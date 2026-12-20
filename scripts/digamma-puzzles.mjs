// Digamma's six levels (src/levels/digamma.json): a search for one level's board, the best found in
// the time given replacing that level's in the file. Two boards sizes, three goals each:
//   solve (6x6):  kept as it is (found by scripts/final-puzzle-three.mjs)
//   solve7:       at most M moves with X forces (2 or 3), X fewer than the fewest-moves solution's forces
//                 (so it can't be played here) and the flips-only one more than M moves; within
//                 those limits only one solution, all X forces in it, and no light chase (4 sides x
//                 2 colors x every first row) that fits. The most moves (M) wins.
//   flips, flips7: flips only. The fewer of the two colors' flip sets (on 6x6 and 7x7 each color
//                 has exactly one) flips half the tiles: the most combinations to guess from.
//   moves, moves7: fewest moves: only one best solution, not a light chase. The most moves wins.
// Tile k = row * N + column, from the top left; board rows "0110..", the first digit the left tile.
// Run: node scripts/digamma-puzzles.mjs <flips|moves|solve7|flips7|moves7> [seconds] (default 60)
import { readFileSync, writeFileSync } from "node:fs";

const goal = process.argv[2];
const seconds = Number(process.argv[3] ?? 60);
if (!["flips", "moves", "solve7", "flips7", "moves7"].includes(goal)) throw new Error(`unknown level: ${goal}`);
const N = goal.endsWith("7") ? 7 : 6;
const R = 1 << N, FULL = R - 1, TILES = N * N;
const X_MIN = 2, X_MAX = 3; // (Solve it: the forces allowed, as on 6x6 at least 2)

const pc = new Uint8Array(R);
for (let v = 1; v < R; v++) pc[v] = pc[v >> 1] + (v & 1);
const T = new Uint8Array(R);
for (let v = 0; v < R; v++) T[v] = (v ^ (v << 1) ^ (v >> 1)) & FULL;
const weight = (f) => f.reduce((s, v) => s + pc[v], 0);

// Flips only: the one flip set that turns the board all `target` (FULL or 0)
function flipSet(rows, target) {
  for (let f0 = 0; f0 < R; f0++) {
    const f = [f0];
    for (let r = 0; r < N - 1; r++) f.push(rows[r] ^ target ^ (r ? f[r - 1] : 0) ^ T[f[r]]);
    if ((rows[N - 1] ^ target ^ f[N - 2] ^ T[f[N - 1]]) === 0) return f;
  }
  throw new Error("no flip set: 6x6 and 7x7 always have one");
}

// Fewest moves (flips + forces), both colors: the least, how many ways, and (one way) a solution.
// Row by row: the state is (the row before's flips, this row's flips); a row's forces are whatever
// it still needs once the row after's flips are chosen.
function fewest(rows) {
  let best = Infinity, ways = 0, solution = null;
  for (const target of [0, FULL]) {
    const layers = [];
    let cost = new Int16Array(R * R).fill(9999), count = new Float64Array(R * R);
    for (let f = 0; f < R; f++) { cost[f] = pc[f]; count[f] = 1; }
    for (let r = 0; r < N; r++) {
      const nc = new Int16Array(R * R).fill(9999), nn = new Float64Array(R * R), back = new Int32Array(R * R);
      for (let s = 0; s < R * R; s++) {
        if (cost[s] === 9999) continue;
        const g = (s / R) | 0, f = s % R, need = rows[r] ^ target ^ g ^ T[f];
        for (let h = 0; h < (r < N - 1 ? R : 1); h++) {
          const c = cost[s] + pc[need ^ h] + pc[h], t = f * R + h;
          if (c < nc[t]) { nc[t] = c; nn[t] = count[s]; back[t] = s; } else if (c === nc[t]) nn[t] += count[s];
        }
      }
      layers.push(back);
      cost = nc; count = nn;
    }
    let low = 9999, n = 0, end = -1;
    for (let s = 0; s < R * R; s++) {
      if (cost[s] < low) { low = cost[s]; n = count[s]; end = s; } else if (cost[s] === low) n += count[s];
    }
    if (low < best) { best = low; ways = n; solution = { target, layers, end }; } else if (low === best) ways += n;
  }
  // (the solution: back from the last state, each one's own row of flips)
  const states = [solution.end];
  for (let r = N - 1; r >= 0; r--) states.unshift(solution.layers[r][states[0]]);
  const f = states.slice(0, N).map((s) => s % R);
  const forces = f.map((v, r) => rows[r] ^ solution.target ^ (r ? f[r - 1] : 0) ^ T[v] ^ (r < N - 1 ? f[r + 1] : 0));
  return { best, ways, solution: { flips: tilesOf(f), forces: tilesOf(forces) } };
}

// Every light chase: (flips, forces) of each
function chases(rows) {
  const out = [];
  let grid = rows.map((v) => [...Array(N)].map((_, c) => (v >> c) & 1));
  for (let side = 0; side < 4; side++) {
    const rs = grid.map((row) => row.reduce((v, b, c) => v | (b << c), 0));
    for (const target of [0, FULL]) {
      for (let f0 = 0; f0 < R; f0++) {
        const f = [f0];
        for (let r = 0; r < N - 1; r++) f.push(rs[r] ^ target ^ (r ? f[r - 1] : 0) ^ T[f[r]]);
        out.push([weight(f), pc[rs[N - 1] ^ target ^ f[N - 2] ^ T[f[N - 1]]]]);
      }
    }
    grid = grid[0].map((_, c) => grid.map((row) => row[c]).reverse());
  }
  return out;
}

// Solve it: every way with at most X_MAX forces. Flips are linear: forcing the tiles F changes the
// flip set by the XOR of each forced tile's own one (UNIT[k]), so each force set is a few XORs.
const UNIT = [...Array(TILES).keys()].map((k) => {
  const rows = Array(N).fill(0);
  rows[Math.floor(k / N)] = 1 << (k % N);
  return flipSet(rows, 0);
});
function solveBox(rows, best) {
  // low[x]: the fewest moves with exactly x forces; n[x]: how many ways that low; set[x]: one of them
  const low = Array(X_MAX + 1).fill(Infinity), n = Array(X_MAX + 1).fill(0), set = [];
  for (const target of [0, FULL]) {
    const base = flipSet(rows, target);
    const visit = (forced, flips) => {
      const x = forced.length, c = weight(flips) + x;
      if (c < low[x]) { low[x] = c; n[x] = 1; set[x] = { flips: tilesOf(flips), forces: [...forced] }; } else if (c === low[x]) n[x]++;
    };
    const go = (from, forced, flips) => {
      visit(forced, flips);
      if (forced.length === X_MAX) return;
      for (let k = from; k < TILES; k++) go(k + 1, [...forced, k], flips.map((v, r) => v ^ UNIT[k][r]));
    };
    go(0, [], base);
  }
  // The best limits: X forces and its fewest moves, more than every way with fewer forces takes,
  // more than the fewest moves (so that solution isn't one of these), one way, no chase
  const cs = chases(rows);
  let found = null;
  for (let X = X_MIN; X <= X_MAX; X++) {
    const M = low[X];
    if (n[X] !== 1 || M <= best || low.slice(0, X).some((m) => m <= M)) continue;
    if (cs.some(([fl, x]) => fl + x <= M && x <= X)) continue;
    if (!found || M > found.M) found = { M, X, solution: set[X] };
  }
  return found;
}

const tilesOf = (f) => f.flatMap((v, r) => [...Array(N)].flatMap((_, c) => ((v >> c) & 1 ? [r * N + c] : [])));
const show = (rows) => rows.map((v) => [...Array(N)].map((_, c) => (v >> c) & 1).join(""));
const randomBoard = () => [...Array(N)].map(() => Math.floor(Math.random() * R));
const HALF = Math.floor(TILES / 2);

const t0 = Date.now();
let tried = 0, kept = null;
while (Date.now() - t0 < seconds * 1000) {
  tried++;
  const rows = randomBoard();
  if (goal.startsWith("flips")) {
    const [a, b] = [flipSet(rows, 0), flipSet(rows, FULL)].sort((p, q) => weight(p) - weight(q));
    if (weight(a) !== HALF || weight(b) === HALF) continue;
    kept = { rows, target: HALF, forces: 0, solution: { flips: tilesOf(a), forces: [] }, note: `the other color ${weight(b)} flips` };
    break; // (any such board is as hard as the next)
  }
  const fm = fewest(rows);
  if (goal.startsWith("moves")) {
    if (fm.ways !== 1 || chases(rows).some(([fl, x]) => fl + x <= fm.best)) continue;
    const forces = fm.solution.forces.length;
    if (!kept || fm.best > kept.target || (fm.best === kept.target && forces > kept.forces)) {
      kept = { rows, target: fm.best, forces, solution: fm.solution, note: `${fm.best - forces} flips + ${forces} forces` };
      console.log(`${show(rows).join(",")}: ${fm.best} moves (${kept.note})`);
    }
    continue;
  }
  const box = solveBox(rows, fm.best);
  if (box && (!kept || box.M > kept.target)) {
    kept = { rows, target: box.M, forces: box.X, solution: box.solution, note: `${box.M - box.X} flips + ${box.X} forces; fewest moves ${fm.best}` };
    console.log(`${show(rows).join(",")}: ${box.M} moves with ${box.X} forces (${kept.note})`);
  }
}
if (!kept) throw new Error(`nothing found in ${tried} boards: run longer`);
const file = new URL("../src/levels/digamma.json", import.meta.url);
const data = JSON.parse(readFileSync(file, "utf8"));
data.levels[goal] = { size: N, board: show(kept.rows), target: kept.target, forces: kept.forces, note: kept.note, solution: kept.solution };
writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
console.log(`\n${goal}: ${kept.target} moves (${kept.note}), ${tried} boards in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
