// Builds a <flip-tiles> widget: the markup that the Astro component on the website renders
// (astro-website/src/components/FlipTiles.astro), made at runtime. Its behaviour lives in
// FlipTilesElement.ts, and starts as soon as the element is added to the page.
//
// Options (the same as the website's props):
//   solver     false = just the puzzle: no solution switch, status or solve button, and no
//              download (default true)
//   start      the board to start with, 1 = yellow, 0 = green; without it, a random board that
//              can be solved with flips alone. Either a string of 25 zeros and ones, row by row
//              from the top left (spaces are ignored), or a binary number read the same way:
//              0b01000_11100_01000_00000_00000
//   maxMoves   the most moves in one game (default 10)
//   newGame    false = no Scramble or Clear, only Reset (default true)
//   allowForce false = flips only (default true)
//   maxForces  the most forces at a time in one game (default: no limit)
//   title      a short title above the board
import "./FlipTilesElement";
import { N } from "./flipTiles";

export interface FlipTilesOptions {
  solver?: boolean;
  start?: string | number;
  maxMoves?: number;
  newGame?: boolean;
  allowForce?: boolean;
  maxForces?: number;
  title?: string;
}

// The start board as a number: tile k (row by row from the top left) is bit k
const toState = (start: string | number): number => {
  if (typeof start === "number") {
    if (!Number.isInteger(start) || start < 0 || start >= 2 ** N) {
      throw new Error(`FlipTiles: start=${start} is not a board: use a whole number from 0 to 2^${N} - 1`);
    }
    // Read the 25 binary digits from the first (top left tile) to the last, like the string
    start = start.toString(2).padStart(N, "0");
  }
  const bits = start.replace(/\s/g, "");
  if (!new RegExp(`^[01]{${N}}$`).test(bits)) {
    throw new Error(`FlipTiles: start="${start}" is not a board: use ${N} zeros and ones (spaces are ignored)`);
  }
  return [...bits].reduce((state, bit, k) => state | (Number(bit) << k), 0);
};

// The light wave over a solved board sweeps each row from left to right, one column every
// WAVE_STEP; the next row starts when the one above is two thirds of the way (4 steps) across.
const WAVE_STEP = 70; // ms
const ROW_STEP = (2 / 3) * 4 * WAVE_STEP;
const waveDelay = (k: number) => Math.round((k % 5) * WAVE_STEP + Math.floor(k / 5) * ROW_STEP);
const WAVE_LENGTH = waveDelay(N - 1); // when the last tile (bottom right) starts

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function createFlipTiles(options: FlipTilesOptions = {}): HTMLElement {
  const { solver = true, start, maxMoves = 10, newGame = true, allowForce = true, maxForces, title } = options;
  if (!Number.isInteger(maxMoves) || maxMoves < 1) {
    throw new Error(`FlipTiles: maxMoves=${maxMoves} must be a whole number of at least 1`);
  }
  const startState = start === undefined ? undefined : toState(start);

  const tiles = Array.from({ length: N }, (_, k) => {
    const one = startState !== undefined && ((startState >>> k) & 1) === 1;
    return `<button type="button" class="tile${one ? " one" : ""}" style="--wave-delay: ${waveDelay(k)}ms"
      data-tile="${k}" aria-label="Tile ${Math.floor(k / 5) + 1}, ${(k % 5) + 1}">
      <span class="force-mark"></span><span class="flip-mark"></span>
      <span class="made-flip"></span><span class="made-force"></span><span class="glint"></span><span class="rim"></span><span class="face"></span><span class="sheen"></span><span class="drift"></span></button>`;
  }).join("");

  const solverHtml = solver ? `
    <div class="solver">
      <div class="ranking" role="group" aria-label="Solution">
        <button type="button" data-ranking="hide" aria-pressed="true">Hide</button>
        <button type="button" data-ranking="fewestMoves" aria-pressed="false">MinSteps</button>
        <button type="button" data-ranking="fewestForces" aria-pressed="false">MinForces</button>
      </div>
    </div>
    <p class="status" aria-live="polite"></p>` : "";

  const hint = allowForce
    ? `<span class="with-mouse">Click to flip. Right-click to force.</span>
       <span class="with-touch">Tap to flip, tap and hold to force.</span>`
    : `<span class="with-mouse">Click to flip. No forcing.</span>
       <span class="with-touch">Tap to flip. No forcing.</span>`;

  const controls = newGame || solver ? `
    <div class="controls">
      ${newGame ? `<button type="button" class="scramble">Scramble</button>
        <button type="button" class="clear">Clear</button>
        <button type="button" class="reset">Reset</button>` : ""}
      ${solver ? `<button type="button" class="next">Solve Step</button>` : ""}
    </div>` : "";

  const element = document.createElement("flip-tiles");
  element.className = "flip-tiles";
  element.style.setProperty("--wave-length", `${WAVE_LENGTH}ms`);
  if (startState !== undefined) element.dataset.start = String(startState);
  element.dataset.maxMoves = String(maxMoves);
  element.dataset.allowForce = String(allowForce);
  if (maxForces !== undefined) element.dataset.maxForces = String(maxForces);
  element.innerHTML = `
    ${title ? `<p class="title">${escape(title)}</p>` : ""}
    ${solverHtml}
    <div class="board" role="grid" aria-label="The board">
      ${tiles}
      <canvas class="runes" aria-hidden="true"></canvas>
      <div class="solved" aria-live="polite"><strong></strong></div>
    </div>
    <p class="hint">${hint}</p>
    <div class="moves">
      <button type="button" class="back" aria-label="Back one move" title="Back one move">&lt;</button>
      <span class="move-number" aria-live="polite" style="min-width: ${`Move ${maxMoves} / ${maxMoves}`.length}ch">Move 0 / ${maxMoves}</span>
      <button type="button" class="forward" aria-label="Forward one move" title="Forward one move">&gt;</button>
      ${newGame ? "" : `<button type="button" class="reset">Reset</button>`}
    </div>
    ${controls}`;
  return element;
}
