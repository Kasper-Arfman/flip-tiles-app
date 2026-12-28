// Curates the levels: picks, from all 2^25 boards, the ones that make good puzzles, sorts them into
// difficulty tiers, and writes src/levels/levels.json.
//
//   npm run curate                  keeps the levels already released (see RELEASED below) and
//                                   picks new ones only where there is room
//   npm run curate -- --fresh       picks every level anew (players lose what they earned on
//                                   levels that are left out: only before a first release)
//
// How many levels per grade (the levels between two divider lines in the app), from Gamma on:
//   1 grade: 16;  2 grades: 8 + 8;  3 grades: 8 + 8 + 8;  4 or more: 4 per grade
// so a stage has 16 to 32 levels (except: Gamma has 8, Delta 12, Zeta 4 fewer of 3 moves and
// Kappa none of 2 moves;
// Eta, Theta and Mu have more in their hardest grades: see STAGE_COUNT and GRADE_COUNT). A grade with fewer boards than its share is left out (it would
// be a short row on its own), and the shares are worked out again for the grades left.
//
// A tier is the length of the flips-only solution (minFlips: the second star, the hardest one),
// and within a tier the levels are graded by minMoves: fewer moves is easier.
//
// Each level has three stars:
//   1. solved, in any number of moves
//   2. solved with flips only, in the fewest flips possible       ("minFlips")
//   3. solved in the fewest moves possible, flips and forces       ("minMoves")
//
// A board becomes a level when:
//   a. minMoves < min(yellow, green): forcing every tile of one color takes min(yellow, green)
//      moves, so that never earns the third star
//   b. it can be solved with flips alone: otherwise the second star can't be earned
//   c. minMoves <= minFlips: always so (flips are moves too). When minMoves < minFlips the best
//      solution needs a force, and the second and third stars have different solutions; when
//      equal, the flips-only solution is also the fewest moves, and earns both stars
//   d. minFlips >= 3 (MIN_DIFFICULTY): anything shorter is too easy
//   e. after Delta (minFlips > STRICT_AFTER): minMoves < minFlips, so the third star always needs
//      a force and a different solution than the second (a 5-flip board solvable in 4 moves).
//      (Not for 4 flips: no 4-flip board can be solved in 3 moves, so that tier would be empty.)
// Its difficulty (the tier) is minFlips; its grade within the tier is minMoves.
//
// Boards that are rotations or mirror images of each other, or have the colors swapped, are the
// same puzzle: only one of each such group (up to 16 boards) is kept. It is shown turned or
// mirrored at random, with its colors swapped half the time.
//
// Each level also gets the two solutions that its hints show (tiles are numbered 5r + c):
//   solutionFlips   the flips of a flips-only solution with minFlips flips
//   solutionMoves   { flips, forces } of a solution with minMoves moves, with the fewest forces
//                   of all such solutions: its number of forces is the level's limit
//
// Where the numbers come from: the two solution tables made by scripts/solve/5x5.py (see CLAUDE.md).
// Following 5x5_moves from a board gives a solution with the fewest moves. Following
// 5x5_flips gives one with the fewest forces, and among those the fewest moves; when that
// solution has no forces at all, the board is solvable by flips and its length is minFlips.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FRESH = process.argv.includes("--fresh");
const SEED = 1; // change it to pick other levels from the same tiers
const MIN_DIFFICULTY = 2; // (the tutorial, difficulty 1, is made by hand: see TUTORIAL)
const STRICT_AFTER = 4; // tiers past Delta (4 flips) need minMoves < minFlips (rule e)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "src", "levels", "levels.json");

// --- the board, as in src/game/flipTiles.ts -------------------------------------------------
// Tile (r, c) is bit 5r + c; 1 = yellow, 0 = green.
const R = 5, C = 5, N = R * C;
const ALL = 2 ** N - 1;
const HALF = 2 ** (N - 1);
const DONE = N;
const FORCE_BIT = 1 << 5;
const TILE_BITS = FORCE_BIT - 1;

const MASKS = Array.from({ length: N }, (_, k) => {
  const [r, c] = [Math.floor(k / C), k % C];
  let mask = 0;
  for (const [i, j] of [[r - 1, c], [r, c - 1], [r, c], [r, c + 1], [r + 1, c]]) {
    if (i >= 0 && i < R && j >= 0 && j < C) mask |= 1 << (i * C + j);
  }
  return mask;
});

// A board and its color inverse share their stored move, and are the same puzzle: use the one
// in the first half as the representative
const half = (s) => (s < HALF ? s : ALL ^ s);

// --- reading the tables -------------------------------------------------------------------
function readTable(name) {
  const path = join(ROOT, "scripts", "solve", "out", name);
  if (!existsSync(path)) throw new Error(`${path} is missing: make the tables first, python scripts/solve/5x5.py`);
  let bytes = readFileSync(path);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  if (bytes.length !== HALF) throw new Error(`${name} has ${bytes.length} entries, not ${HALF}`);
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
}

// For every board (of the first half): the length of the solution the table leads to, and how
// many of its moves are forces. Each board is followed only until it reaches a board whose
// length is already known, so every board is visited once.
function solutionLengths(table) {
  const UNKNOWN = 255;
  const moves = new Uint8Array(HALF).fill(UNKNOWN);
  const forces = new Uint8Array(HALF);
  const path = new Int32Array(N + 1);
  for (let s = 0; s < HALF; s++) {
    let t = s;
    let n = 0;
    while (moves[t] === UNKNOWN) {
      const v = table[t];
      if (v === DONE) { moves[t] = 0; break; }
      if (v > (FORCE_BIT | TILE_BITS) || n > N) throw new Error(`The table is corrupt at board ${t}`);
      path[n++] = t;
      t = half(v & FORCE_BIT ? t ^ (1 << (v & TILE_BITS)) : t ^ MASKS[v & TILE_BITS]);
    }
    // Walk back: each board is one move further from solved than the next one on its path
    for (let i = n - 1; i >= 0; i--) {
      const u = path[i];
      moves[u] = moves[t] + 1;
      forces[u] = forces[t] + (table[u] & FORCE_BIT ? 1 : 0);
      t = u;
    }
  }
  return { moves, forces };
}

// The solution a table leads to from board s: its flips and its forces (tile numbers). Checked:
// the moves must solve the board.
function solutionOf(table, s) {
  const flips = [];
  const forces = [];
  let t = s;
  for (let v = table[half(t)]; v !== DONE; v = table[half(t)]) {
    const tile = v & TILE_BITS;
    if (v & FORCE_BIT) { forces.push(tile); t ^= 1 << tile; } else { flips.push(tile); t ^= MASKS[tile]; }
    if (flips.length + forces.length > N) throw new Error(`The table is corrupt at board ${s}`);
  }
  if (t !== 0 && t !== ALL) throw new Error(`The solution of board ${s} doesn't solve it`);
  return { flips, forces };
}

// --- symmetry: rotations and mirror images ------------------------------------------------
const SYMMETRIES = [
  (r, c) => [r, c], (r, c) => [c, 4 - r], (r, c) => [4 - r, 4 - c], (r, c) => [4 - c, r],
  (r, c) => [r, 4 - c], (r, c) => [4 - r, c], (r, c) => [c, r], (r, c) => [4 - c, 4 - r],
].map((f) => Array.from({ length: N }, (_, k) => {
  const [r, c] = f(Math.floor(k / C), k % C);
  return r * C + c;
}));

const transform = (s, perm) => {
  let t = 0;
  for (let k = 0; k < N; k++) if ((s >>> k) & 1) t |= 1 << perm[k];
  return t;
};

// The group's representative: the smallest number among its rotations, mirror images and their
// color inverses (always in the first half)
const isRepresentative = (s) => SYMMETRIES.every((perm) => half(transform(s, perm)) >= s);
const representative = (s) => Math.min(...SYMMETRIES.map((perm) => half(transform(s, perm))));

const popcount = (s) => {
  let n = 0;
  for (; s; s &= s - 1) n++;
  return n;
};

// Row by row from the top left, a space between rows: the `start` format of createFlipTiles
const toBoardString = (s) =>
  Array.from({ length: R }, (_, r) =>
    Array.from({ length: C }, (_, c) => (s >>> (r * C + c)) & 1).join("")).join(" ");

// A small seeded random generator (mulberry32), so a run with the same seed picks the same levels
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const fromBoardString = (board) => {
  const bits = board.replace(/\s/g, "");
  let s = 0;
  for (let k = 0; k < N; k++) if (bits[k] === "1") s |= 1 << k;
  return s >>> 0;
};

// The board a written level ends on after its fewest-moves solution (0 or ALL)
const endsOn = (level) => {
  let t = fromBoardString(level.board);
  for (const k of level.solutionMoves.flips) t ^= MASKS[k];
  for (const k of level.solutionMoves.forces) t ^= 1 << k;
  return t;
};

// Of all the solutions in minMoves moves, one with the fewest forces (`current` if none has fewer)
const fewerForces = (board, minMoves, current) => {
  const count = (s) => {
    let n = 0;
    for (; s; s &= s - 1) n++;
    return n;
  };
  const wrongTiles = (s) => Math.min(count(s), N - count(s));
  let least = current.forces.length;
  let bestFlips;
  const chosen = [];
  const visit = (state, from) => {
    const wrong = wrongTiles(state);
    if (chosen.length + wrong === minMoves && wrong < least) {
      least = wrong;
      bestFlips = [...chosen];
    }
    for (let k = from; k < N; k++) {
      const next = state ^ MASKS[k];
      if (chosen.length + 1 + Math.ceil(wrongTiles(next) / 5) > minMoves) continue;
      chosen.push(k);
      visit(next, k + 1);
      chosen.pop();
    }
  };
  visit(board, 0);
  if (!bestFlips) return current;
  let state = board;
  for (const k of bestFlips) state ^= MASKS[k];
  const target = count(state) * 2 <= N ? 0 : ALL;
  const forces = Array.from({ length: N }, (_, k) => k).filter((k) => ((state ^ target) >>> k) & 1);
  return { flips: bestFlips, forces };
};

// --- the levels already released ----------------------------------------------------------
// Players' stars, hints and replays are saved by the board (see src/progress.ts). A level that
// leaves the game takes them along, so the levels in the current levels.json are kept: by their
// group's representative -> the level exactly as it is written there (the board as shown, its
// solutions). In each grade they are picked before any new board, and shown just as before.
const RELEASED = new Map();
if (!FRESH) {
  try {
    for (const tier of JSON.parse(readFileSync(OUT, "utf8")).tiers) {
      for (const level of tier.levels) RELEASED.set(representative(fromBoardString(level.board)), level);
    }
  } catch {
    // (no levels.json yet: nothing released)
  }
}

// --- the curation ---------------------------------------------------------------------------
const started = Date.now();
console.log("Reading the tables and following every board's solutions...");
const fewestMovesTable = readTable("5x5_moves.bin.gz");
const fewestForcesTable = readTable("5x5_flips.bin.gz");
const best = solutionLengths(fewestMovesTable);
const flipFirst = solutionLengths(fewestForcesTable);

// How many boards are left after each criterion (a board and its inverse count as two)
const funnel = { all: 2 * HALF, a: 0, b: 0, c: 0, d: 0, e: 0 };
const tiers = new Map(); // difficulty (minFlips) -> [{ state, minMoves, minFlips }]

for (let s = 0; s < HALF; s++) {
  const minMoves = best.moves[s];
  const yellow = popcount(s);
  if (!(minMoves < Math.min(yellow, N - yellow))) continue;
  funnel.a += 2;
  if (flipFirst.forces[s] !== 0) continue;
  funnel.b += 2;
  const minFlips = flipFirst.moves[s];
  if (!(minMoves <= minFlips)) continue; // (always true: flips are moves too; kept for the funnel)
  funnel.c += 2;
  if (minFlips < MIN_DIFFICULTY) continue;
  funnel.d += 2;
  if (minFlips > STRICT_AFTER && minMoves === minFlips) continue;
  funnel.e += 2;
  if (!isRepresentative(s)) continue;
  if (!tiers.has(minFlips)) tiers.set(minFlips, []);
  tiers.get(minFlips).push({ state: s, minMoves, minFlips });
}

// The first tier (difficulty 1) is the tutorial, made by hand rather than by the rules above: the
// two puzzles of How to play (a plus in the middle: 1 flip; a single odd tile in the middle: 1
// force), and the other boards that 1 force solves and flips alone can solve too: a single odd
// tile, in a place where flips can also clear it. (A single tile breaks rule a: forcing it is
// the third star. In the tutorial that is the point.)
// They are shown exactly as listed here (not turned, mirrored or recolored at random): 1.1 and
// 1.2 are the app's guided first steps (a tap, then a tap and hold), 1.3 is the other single tile.
//   1.1  a gold plus in the middle of green: 1 flip
//   1.2  one green tile in gold, diagonally next to the middle (row 4, column 4): 1 force
//   1.3  one green tile in gold, in the middle: 1 force
const TUTORIAL = 1;
// (Alpha, the stage, has the first two: the guided steps; 1.3 is Bonus Alpha's one level, so the
// stages have 666 stars, the number at which the final challenge opens)
const ALPHA_LEVELS = 2;
const tutorial = [MASKS[12], ALL ^ (1 << 18), ALL ^ (1 << 12)];
for (let k = 0; k < N; k++) {
  // (check: these are all the single tiles that flips alone can clear, up to symmetry)
  const s = 1 << k;
  if (flipFirst.forces[half(s)] === 0 && isRepresentative(half(s)) && ![6, 12].includes(k)) {
    throw new Error(`Single tile ${k} can also be cleared by flips: add it to the tutorial`);
  }
}
tiers.set(TUTORIAL, tutorial.map((s) => ({
  state: half(s), minMoves: best.moves[half(s)], minFlips: flipFirst.moves[half(s)], shown: s,
})));
for (const board of tiers.get(TUTORIAL)) {
  if (flipFirst.forces[board.state] !== 0) throw new Error(`Tutorial board ${board.state} can't be solved by flips`);
}

// The second tier (difficulty 2, Beta) is made by hand too: the random 2-flip boards were mostly
// too trivial. Four boards, each given by its 2 flips as (row, column), counted from 1 at the top
// left, and the color it ends on. Shown exactly as listed, in this order. The first two are the
// tutorial's last steps (src/screens/practice.ts): one ends green and one yellow, to show that either
// color can be the one to aim for.
const BETA = 2;
// (the 2-flip boards found by the rules: not Beta's levels, but its bonus levels draw from them)
const betaFound = tiers.get(BETA) ?? [];
const beta = [
  { flips: [[2, 2], [4, 4]], endsOn: 0 }, // two plus signs apart from each other
  { flips: [[1, 3], [5, 3]], endsOn: 1 }, // the top and bottom middle
  { flips: [[3, 3], [3, 4]], endsOn: 0 }, // two side by side in the middle
  { flips: [[1, 5], [2, 4]], endsOn: 0 }, // diagonal neighbours at the top right corner
].map(({ flips, endsOn }) => flips.reduce((s, [r, c]) => s ^ MASKS[(r - 1) * C + (c - 1)], endsOn ? ALL : 0));
tiers.set(BETA, beta.map((s) => {
  const board = { state: half(s), minMoves: best.moves[half(s)], minFlips: flipFirst.moves[half(s)], shown: s };
  if (flipFirst.forces[board.state] !== 0 || board.minFlips !== BETA) {
    throw new Error(`Beta board ${toBoardString(s)} isn't solved by ${BETA} flips at best`);
  }
  return board;
}));

// Gamma's first level is made by hand: the tutorial has it solved twice (src/screens/level.ts), with 3
// forces and then with 3 flips. From the solved board the three tiles nearest to a corner are
// flipped, which leaves three odd tiles. Its moves solution is the one with forces (so the level
// gives 3), not the one with the fewest. (It breaks rule a, like Alpha 2.)
const GAMMA = 3;
const gammaState = MASKS[0] ^ MASKS[1] ^ MASKS[5];
const gammaFirst = {
  state: gammaState, minMoves: best.moves[gammaState], minFlips: flipFirst.moves[gammaState], shown: gammaState,
  solutionMoves: { flips: [], forces: Array.from({ length: N }, (_, k) => k).filter((k) => (gammaState >>> k) & 1) },
};
if (gammaFirst.minMoves !== 3 || gammaFirst.minFlips !== 3 || gammaFirst.solutionMoves.forces.length !== 3) {
  throw new Error("Gamma's first level isn't solved by 3 forces and by 3 flips");
}
// (the level it replaced: left out, also of the bonus levels; its stars are copied, src/progress.ts, REPLACED)
const gammaOld = representative(fromBoardString("10000 01100 11000 11000 10000"));
tiers.set(GAMMA, tiers.get(GAMMA).filter((b) => b.state !== gammaOld));

// Pick the levels of a tier: within the tier, the boards are grouped by minMoves (the grades),
// and the same number is picked from each grade at random (a grade with fewer boards gives all it
// has). Most boards have a middling minMoves, so this way the easiest and hardest grades get as
// many levels as the others. The levels are then ordered by minMoves.
// How many per grade (perGrade): see the top of this file. A stage has 16 to 32 levels.
// The levels already released (RELEASED) come first in their grade, so they stay as long as the
// grade still has room for them; new boards fill up what is left.
// Each tier has its own random generator (seeded with SEED and its difficulty), so adding or
// removing a tier doesn't change the levels picked for the others.
const MIN_PER_TIER = 7; // (Gamma: 7, and the one made by hand)
const MAX_PER_TIER = 32;
const perGrade = (grades) => (grades === 1 ? 16 : grades <= 3 ? 8 : 4);
// A one-grade stage with another number of levels than its share: Gamma (3 flips) and Delta
// (4 flips) are easy, so they have fewer
const STAGE_COUNT = { 3: 7, 4: 12 }; // (Gamma: and its first, made by hand: 8)
// A grade with another number of levels than its share (0: left out): the levels Gamma, Delta,
// Zeta's easiest grade (3 moves) and Kappa's (2 moves) gave up go to harder grades, 4 each: Eta's
// 6 moves, Theta's 7 moves and Mu's 6, 7 and 8 moves
const GRADE_COUNT = { 6: { 3: 4 }, 7: { 6: 8 }, 8: { 7: 8 }, 10: { 2: 0 }, 12: { 6: 8, 7: 8, 8: 8 } };

function pickGraded(all, rand, difficulty) {
  const groups = new Map(); // minMoves -> boards
  for (const board of all) {
    if (!groups.has(board.minMoves)) groups.set(board.minMoves, []);
    groups.get(board.minMoves).push(board);
  }
  // Leave out the grades with fewer boards than their share, until all left can fill theirs
  let grades = [...groups.keys()].sort((x, y) => x - y);
  for (let left; (left = grades.filter((g) => groups.get(g).length >= perGrade(grades.length))).length < grades.length;) {
    grades = left;
  }
  const share = grades.length === 1 && STAGE_COUNT[difficulty] ? STAGE_COUNT[difficulty] : perGrade(grades.length);
  const shareOf = (grade) => Math.min(GRADE_COUNT[difficulty]?.[grade] ?? share, groups.get(grade).length);
  const total = grades.reduce((n, grade) => n + shareOf(grade), 0);
  if (total < MIN_PER_TIER || total > MAX_PER_TIER) {
    throw new Error(`Difficulty ${difficulty} would get ${total} levels, not ${MIN_PER_TIER} to ${MAX_PER_TIER}`);
  }
  return grades.flatMap((grade) => {
    const group = groups.get(grade);
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    const released = group.filter((b) => RELEASED.has(b.state));
    const fresh = group.filter((b) => !RELEASED.has(b.state));
    return [...released, ...fresh].slice(0, shareOf(grade)).sort((x, y) => x.state - y.state);
  });
}

// One stage written out: its levels as they are shown (turned or mirrored, colors swapped), with
// the solutions their hints show. `released`: the levels of this kind already released, kept as
// they were (see RELEASED); `prefix`: before the level ids ("b" for a bonus stage); `seed`: for
// turning and coloring.
function writeTier(difficulty, all, picked, { handMade = false, released, prefix = "", seed }) {
  const grades = {}; // minMoves -> [available, picked]
  for (const board of all) (grades[board.minMoves] ??= [0, 0])[0]++;
  for (const board of picked) grades[board.minMoves][1]++;
  // How each level is shown: the boards kept are each group's lowest number, which leans to
  // the first color (and always has it in the bottom right corner). So every level is turned
  // or mirrored at random, and in each grade half the levels end on one color and half on the
  // other (the color the fewest-moves solution ends on), in random order, by swapping the
  // colors where needed: the player can't guess the color to aim for. This changes nothing
  // about solving it: the same moves, turned along. A released level stays as it was shown
  // (its saved replays are moves on that board); the new ones even out the colors around it.
  const orient = random(seed);
  const releasedOf = (b) => (handMade ? undefined : released.get(b.state));
  const endsOnOne = []; // per picked level: should its fewest-moves solution end on color 1?
  for (const grade of new Set(picked.map((b) => b.minMoves))) {
    const inGrade = picked.flatMap((b, i) => (b.minMoves === grade ? [i] : []));
    const at = inGrade.filter((i) => !releasedOf(picked[i]));
    const keptOnOne = inGrade.filter((i) => releasedOf(picked[i]) && endsOn(releasedOf(picked[i])) === ALL).length;
    const ones = Math.min(at.length, Math.max(0, Math.floor(inGrade.length / 2) - keptOnOne));
    const wants = at.map((_, j) => j < ones);
    if ((inGrade.length % 2) && ones < at.length && orient() < 0.5) wants[ones] = true; // odd: either way
    for (let j = wants.length - 1; j > 0; j--) {
      const r = Math.floor(orient() * (j + 1));
      [wants[j], wants[r]] = [wants[r], wants[j]];
    }
    at.forEach((i, j) => (endsOnOne[i] = wants[j]));
  }
  return {
    difficulty,
    available: all.length,
    grades,
    levels: picked.map((board, i) => {
      const { state, minMoves, minFlips, shown: fixed } = board;
      const id = `${prefix}${difficulty}-${String(i + 1).padStart(2, "0")}`;
      const kept = releasedOf(board);
      if (kept) {
        if (kept.minMoves !== minMoves || kept.minFlips !== minFlips) {
          throw new Error(`Released level ${kept.board} has other numbers now: ${minMoves} moves, ${minFlips} flips`);
        }
        const { board: shown, solutionFlips } = kept;
        const solutionMoves = board.solutionMoves ?? fewerForces(fromBoardString(shown), minMoves, kept.solutionMoves);
        return { id, board: shown, minMoves, minFlips, solutionFlips, solutionMoves };
      }
      // The two solutions the hints show: flips only (second star), and fewest moves (third)
      const flipsOnly = solutionOf(fewestForcesTable, state);
      const fewest = board.solutionMoves ?? fewerForces(state, minMoves, solutionOf(fewestMovesTable, state));
      if (flipsOnly.forces.length || flipsOnly.flips.length !== minFlips ||
          fewest.flips.length + fewest.forces.length !== minMoves) {
        throw new Error(`The solutions of board ${state} don't match its minFlips and minMoves`);
      }
      // Turn or mirror it (one of the 8 symmetries); the solutions' tiles turn along. (Not a
      // hand-made board: that is shown as it is.)
      const perm = fixed === undefined ? SYMMETRIES[Math.floor(orient() * SYMMETRIES.length)] : SYMMETRIES[0];
      const turn = (tiles) => tiles.map((k) => perm[k]);
      const solutionFlips = turn(flipsOnly.flips);
      const solutionMoves = { flips: turn(fewest.flips), forces: turn(fewest.forces) };
      const end = (board, flips, forces) => {
        let t = board;
        for (const k of flips) t ^= MASKS[k];
        for (const k of forces) t ^= 1 << k;
        return t;
      };
      // Swap its colors when the fewest-moves solution would end on the other color than
      // wanted (the same moves then end on the other color)
      const turned = transform(state, perm);
      const swap = (end(turned, solutionMoves.flips, solutionMoves.forces) === ALL) !== endsOnOne[i];
      const shown = fixed ?? turned ^ (swap ? ALL : 0);
      // Checked: the solutions still solve the board shown
      const solved = (t) => t === 0 || t === ALL;
      if (!solved(end(shown, solutionFlips, [])) || !solved(end(shown, solutionMoves.flips, solutionMoves.forces))) {
        throw new Error(`The turned solutions of board ${state} don't solve it`);
      }
      return {
        id,
        board: toBoardString(shown),
        minMoves,
        minFlips,
        solutionFlips,
        solutionMoves,
      };
    }),
  };
}

const output = {
  _comment: "Made by scripts/curate-levels.mjs (npm run curate). Don't edit by hand: run the script.",
  seed: SEED,
  tiers: [...tiers.keys()].sort((x, y) => x - y).map((difficulty) => {
    const found = tiers.get(difficulty);
    const all = difficulty === GAMMA ? [gammaFirst, ...found] : found;
    // (the hand-made tiers, the tutorial and Beta: all of their boards, in their order; Alpha only
    // its first two, the guided steps: its third is its bonus level, see the bonus levels below)
    const handMade = difficulty === TUTORIAL || difficulty === BETA;
    const picked = difficulty === TUTORIAL ? all.slice(0, ALPHA_LEVELS)
      : handMade ? all
      : [...(difficulty === GAMMA ? [gammaFirst] : []), ...pickGraded(found, random(SEED * 1000 + difficulty), difficulty)];
    return writeTier(difficulty, all, picked, { handMade, released: RELEASED, seed: SEED * 7919 + difficulty });
  }),
};

// --- the bonus levels -------------------------------------------------------------------------
// Every stage also has bonus levels, shown in the stage once it is complete: boards of the same
// difficulty, by the same rules, that are not in the game yet (not in any stage, nor among another
// stage's bonus levels). BONUS_PER_STAGE in all (600 stars), in whole rows of 4, shared out over
// its grades (minMoves) a row at a time, in turn: as evenly as can be, and a grade that runs out of
// boards leaves its share to the others. A stage with fewer boards than that has all it can (in
// whole rows). Some have another number (BONUS_COUNT; one not of whole rows: its last row short):
//   Alpha    1: its third tutorial board, the single tile in the middle (hand-made, as Alpha)
//   Beta    33: from the 2-flip boards the rules find (not Beta's own levels, which are hand-made)
//   Gamma, Delta, Epsilon 66 each (Epsilon has only 68 new boards)
//   Zeta   100
//   Mu     333: the last stage, the most (334 before: one gave way to Digamma's 7x7 board)
// so the bonus levels give 4995 stars in all (1665 levels: 1 + 33 + 3 x 66 + 100 + 5 x 200 + 333):
// with the final challenge's five blue ones, 5000.
const BONUS_PER_STAGE = 200;
const BONUS_COUNT = { 1: 1, 2: 33, 3: 66, 4: 66, 5: 66, 6: 100, 12: 333 };
const ROW = 4;
const inGame = new Set(output.tiers.flatMap((t) => t.levels.map((l) => representative(fromBoardString(l.board)))));

function pickBonus(all, rand, released, total) {
  const groups = new Map(); // minMoves -> boards not in the game
  for (const board of all) {
    if (inGame.has(board.state)) continue;
    if (!groups.has(board.minMoves)) groups.set(board.minMoves, []);
    groups.get(board.minMoves).push(board);
  }
  const grades = [...groups.keys()].sort((x, y) => x - y);
  // How many each grade gets: a row to each grade with boards left, in turn, until the stage has
  // BONUS_PER_STAGE (or no grade has a whole row left)
  const room = grades.map((g) => Math.floor(groups.get(g).length / ROW) * ROW);
  const counts = grades.map(() => 0);
  let left = total;
  for (let gave = true; gave && left >= ROW;) {
    gave = false;
    grades.forEach((_, i) => {
      if (left >= ROW && counts[i] < room[i]) {
        counts[i] += ROW;
        left -= ROW;
        gave = true;
      }
    });
  }
  // (a total that isn't whole rows, BONUS_COUNT: the rest to the last grade with room, its last
  // row short)
  for (let i = grades.length - 1; i >= 0 && left > 0; i--) {
    const extra = Math.min(left, room[i] - counts[i]);
    counts[i] += extra;
    left -= extra;
  }
  return grades.flatMap((grade, i) => {
    const group = groups.get(grade);
    for (let k = group.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [group[k], group[j]] = [group[j], group[k]];
    }
    // (the released bonus levels first, so they stay)
    const ordered = [...group.filter((b) => released.has(b.state)), ...group.filter((b) => !released.has(b.state))];
    return ordered.slice(0, counts[i]).sort((x, y) => x.state - y.state);
  });
}

// The bonus levels already released, kept as they are (see RELEASED)
const RELEASED_BONUS = new Map();
if (!FRESH) {
  try {
    for (const tier of JSON.parse(readFileSync(OUT, "utf8")).bonus ?? []) {
      for (const level of tier.levels) RELEASED_BONUS.set(representative(fromBoardString(level.board)), level);
    }
  } catch {
    // (no bonus levels yet)
  }
}

output.bonus = [...tiers.keys()].sort((x, y) => x - y).map((difficulty) => {
  // (Beta's: from the boards the rules found, not its hand-made ones; not a grade left out of the
  // stage, GRADE_COUNT 0: it isn't wanted in the bonus levels either)
  const all = (difficulty === BETA ? betaFound : tiers.get(difficulty))
    .filter((b) => GRADE_COUNT[difficulty]?.[b.minMoves] !== 0);
  const total = BONUS_COUNT[difficulty] ?? BONUS_PER_STAGE;
  // (Alpha's: hand-made, the tutorial boards the stage doesn't have, shown as they are; their
  // state isn't in the standard form the other boards are in, so compared by that)
  const handMade = difficulty === TUTORIAL;
  const picked = handMade
    ? all.filter((b) => !inGame.has(representative(b.state))).slice(0, total)
    : pickBonus(all, random(SEED * 1000 + 500 + difficulty), RELEASED_BONUS, total);
  if (picked.length !== total) throw new Error(`Bonus ${difficulty}: ${picked.length} boards, not ${total}`);
  for (const board of picked) inGame.add(board.state);
  return writeTier(difficulty, all, picked, { handMade, released: RELEASED_BONUS, prefix: "b", seed: SEED * 7919 + 500 + difficulty });
});

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(output, null, 2) + "\n");

// --- the final challenge's warm-ups -----------------------------------------------------------
// Digamma's 6x6 levels start with quick 5x5 boards: each level its own run of warm-ups, of 3 flips
// (as Gamma's), 4 and 5 (final.ts says which level takes which; the 7x7 levels' are 6x6, made there). WARMUP_COUNT boards per difficulty (they
// earn nothing): of 3 flips, boards not in the game, picked like bonus levels; of 4 and 5 (their
// stages have few boards to spare), any of the tier's at random, levels too (final.ts turns, mirrors
// and swaps the colors of each, so they aren't recognized). final.ts draws its warm-ups from them
// at random. Their own file (warmups.json), read only by the final challenge. Picked anew
// on every run: nothing is saved about them.
const WARMUP_DIFFICULTIES = [3, 4, 5];
const WARMUP_COUNT = 200;
const WARMUPS_OUT = join(ROOT, "src", "levels", "warmups.json");
// (3 flips: the seed it always had, so those boards stay the same)
const warmupPools = Object.fromEntries(WARMUP_DIFFICULTIES.map((d) => {
  if (d === 3) return [d, pickBonus(tiers.get(d), random(SEED * 1000 + 900), new Map(), WARMUP_COUNT).map((b) => toBoardString(b.state))];
  const rand = random(SEED * 1000 + 900 + d), pool = tiers.get(d).slice();
  const picked = Array.from({ length: Math.min(WARMUP_COUNT, pool.length) }, () => pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return [d, picked.map((b) => toBoardString(b.state))];
}));
for (const [d, boards] of Object.entries(warmupPools)) {
  // (a run takes 10 or 11, all different: 5 flips has only 87 boards in all)
  if (boards.length < 30) throw new Error(`Warm-ups ${d}: ${boards.length} boards, too few`);
}
writeFileSync(WARMUPS_OUT, JSON.stringify({
  _comment: "Made by scripts/curate-levels.mjs (npm run curate): the final challenge's warm-up boards, by their flips. Don't edit by hand.",
  boards: warmupPools,
}, null, 2) + "\n");
console.log(`\nWrote warm-up boards (${Object.entries(warmupPools).map(([d, b]) => `${b.length} of ${d} flips`).join(", ")}) to ${WARMUPS_OUT}`);

const fmt = (n) => n.toLocaleString("en-US").padStart(12);
console.log(`
Boards left after each criterion:
  all boards                                   ${fmt(funnel.all)}
  a. minMoves < min(yellow, green)             ${fmt(funnel.a)}
  b. + solvable with flips only                ${fmt(funnel.b)}
  c. + minMoves <= minFlips                    ${fmt(funnel.c)}
  d. + minFlips >= ${MIN_DIFFICULTY}                            ${fmt(funnel.d)}
  e. + minMoves < minFlips after ${STRICT_AFTER} flips          ${fmt(funnel.e)}

Unique levels (rotations, mirror images and swapped colors counted once), per difficulty:`);
for (const tier of output.tiers) {
  console.log(`  ${String(tier.difficulty).padStart(2)} flips: ${fmt(tier.available)} available, ` +
    `${tier.levels.length} picked`);
  for (const [moves, [available, picked]] of Object.entries(tier.grades)) {
    console.log(`      ${moves.padStart(2)} moves: ${fmt(available)} available, ${String(picked).padStart(2)} picked`);
  }
}
// Released levels that are no longer in the game: players lose what they earned on them (it stays
// saved, and comes back if the level does)
console.log("\nBonus levels (boards not in the game yet), per difficulty:");
for (const tier of output.bonus) {
  const perGrade = Object.entries(tier.grades).filter(([, [, n]]) => n).map(([m, [, n]]) => `${m} moves: ${n}`);
  console.log(`  ${String(tier.difficulty).padStart(2)} flips: ${tier.levels.length} picked (${perGrade.join(", ")})`);
}
// Released levels that are no longer in the game: players lose what they earned on them (it stays
// saved, and comes back if the level does)
const written = new Set([...output.tiers, ...output.bonus].flatMap((t) => t.levels.map((l) => representative(fromBoardString(l.board)))));
const droppedOf = (released) => [...released.entries()].filter(([s]) => !written.has(s)).map(([, level]) => level.id);
const dropped = [...droppedOf(RELEASED), ...droppedOf(RELEASED_BONUS)];
const releasedCount = RELEASED.size + RELEASED_BONUS.size;
console.log(FRESH
  ? "\n--fresh: every level picked anew"
  : `\nReleased levels kept: ${releasedCount - dropped.length} of ${releasedCount}` +
    (dropped.length ? `\n  LEFT OUT (players lose their stars on these): ${dropped.join(", ")}` : ""));
console.log(`\nWrote ${tiers.size} tiers (and their bonus levels) to ${OUT} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
