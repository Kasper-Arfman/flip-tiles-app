// The final challenge, Digamma: six levels, each its own board, the game's last stars. On 6x6:
// Solve it (within 12 moves, at most 2 forces: a gold star, the stages' 700th), Flips-only and
// Fewest moves; then the same three on 7x7 (blue, bonus stars: they open at 1000 to 4999 of them,
// FINAL_GOAL_OPENS). Each is a run of warm-ups, then its board, against a clock counting down from
// 5:00, like ranked mode.
//
// The boards and their solutions are in levels/digamma.json (scripts/digamma-puzzles.mjs): Solve
// it, one way within its limits, not a light chase; Flips-only, half the tiles to flip (the most
// combinations there are); Fewest moves, one best way, as many moves as could be found.
//
// It plays like a level, and looks like one: the same tiles turning over with a ripple, the forces
// given (as many as the fewest-moves solution uses), the board lighting up when solved, and the
// star dropping in. (The level widget, src/game, is made for 5x5: this board is drawn here, with
// the widget's own CSS classes, so it looks and moves the same.) Hints cost FINAL_HINT_COST each:
// one move of the solution, marked on its tile. Not saved yet: the stars are shown, not kept.
import data from "../levels/digamma.json";
import { createFlipTiles } from "../game/createFlipTiles";
import type { FlipTilesChange } from "../game/FlipTilesElement";
import warmupData from "../levels/warmups.json";
import { go } from "../nav";
import {
  FINAL_HINT_COST, FINAL_RUN_STARS, awardFinalStar, buyFinalHint, coins, finalHintSeed, finalHintsBought, finalSolve,
  FINAL_GOAL_OPENS, hasFinalStar, isFinalGoalOpen, recordFinalSolve, stageStars, type FinalGoal,
} from "../progress";
import { SHAPES, SKINS, skinVariables } from "../skins";
import { sound } from "../sound";
import { popup } from "./codex";
import { canTopUp, openTopUp } from "./topUp";
import { LOCK, bigStarGold, coin, screen, stageTitle, star, topbar } from "./ui";

export type { FinalGoal };

// The final challenge's stage: Digamma, the lost letter of the Greek alphabet (ϝ, U+03DD)
export const DIGAMMA = { symbol: "ϝ", name: "Digamma" };
type Move = { tile: number; kind: "flip" | "force" };

const TIME = 5 * 60_000; // a try: 5 minutes
const HOLD_MS = 450; // a press this long is a force (as on the levels)
const RIPPLE_MS = 60; // each step further from the pressed tile turns over this much later
const WAVE_STEP = 70; // the light wave over a solved board: one column every WAVE_STEP ms
const ROW_STEP = (2 / 3) * 4 * WAVE_STEP;
const STAMP_SHARE = 0.65; // Solved! when the wave is this far through
const waveDelay = (size: number, k: number) => Math.round((k % size) * WAVE_STEP + Math.floor(k / size) * ROW_STEP);

// The goals: how many moves the star takes (at most), the forces given, whether its star is blue
// (a bonus star) or gold (Solve it: a stage star), and the solution its hints show
const moves = (s: { flips: number[]; forces: number[] }): Move[] => [
  ...s.flips.map((tile) => ({ tile, kind: "flip" as const })),
  ...s.forces.map((tile) => ({ tile, kind: "force" as const })),
];
// Each level its own board (levels/digamma.json: see there, and scripts/digamma-puzzles.mjs)
type Level = { name: string; target: number; forces: number; blue: boolean; size: number; board: string; solution: Move[] };
const NAMES: Record<FinalGoal, string> = {
  solve: "Solve it", flips: "Flips-only", moves: "Fewest moves", solve7: "Solve it", flips7: "Flips-only", moves7: "Fewest moves",
};
const GOALS = Object.fromEntries(Object.entries(data.levels).map(([goal, l]) => [goal, {
  name: NAMES[goal as FinalGoal], target: l.target, forces: l.forces, blue: goal !== "solve", size: l.size,
  board: l.board.join(""), solution: moves(l.solution),
}])) as Record<FinalGoal, Level>;
const SOLUTION = (goal: FinalGoal) => GOALS[goal].solution;

const QUESTION = `<span class="final-question" aria-hidden="true">?</span>`;

// Every level is a run: first quick boards, then the board. The 6x6 levels' warm-ups are 5x5 boards
// (warmups.json, made by scripts/curate-levels.mjs: not levels of the game) of 3, 4 and 5 flips;
// the 7x7 levels' are 6x6 boards, made on the spot (sixBoard), of 5, 5 and 6 flips. Solve it (6x6):
// 11, each worth its 3 stars (x 11, and the board's 1: FINAL_RUN_STARS, 34); the others 10, for
// no stars
const WARMUPS: Record<FinalGoal, { count: number; size: 5 | 6; flips: 3 | 4 | 5 | 6 }> = {
  solve: { count: 11, size: 5, flips: 3 }, flips: { count: 10, size: 5, flips: 4 }, moves: { count: 10, size: 5, flips: 5 },
  solve7: { count: 10, size: 6, flips: 5 }, flips7: { count: 10, size: 6, flips: 5 }, moves7: { count: 10, size: 6, flips: 6 },
};
// The tiles a flip of tile k changes (k and the 4 around it, cut off by the edges), or a force (k)
const crossOf = (size: number, k: number, kind: "flip" | "force" = "flip") => {
  const [r, c] = [Math.floor(k / size), k % size];
  const around = kind === "force" ? [[0, 0]] : [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
  return around.map(([dr, dc]) => [r + dr, c + dc]).filter(([y, x]) => y >= 0 && y < size && x >= 0 && x < size)
    .map(([y, x]) => y * size + x);
};
// A 6x6 warm-up board: `flips` different tiles flipped, the colors maybe swapped. It takes exactly
// that many flips: 6x6 has one flip set per color, and the other color's is far longer (the flips
// that turn a board all one color are 28 tiles: at least 28 - 6 more). Not one where forcing the
// odd tiles one by one is as quick.
const sixBoard = (flips: number): number[] => {
  for (;;) {
    const board = Array(36).fill(0);
    const tiles = [...Array(36).keys()].sort(() => Math.random() - 0.5).slice(0, flips);
    for (const k of tiles) for (const t of crossOf(6, k)) board[t] ^= 1;
    const ones = board.filter(Boolean).length;
    if (Math.min(ones, 36 - ones) <= flips) continue;
    return Math.random() < 0.5 ? board : board.map((v) => v ^ 1);
  }
};
// A 6x6 warm-up, played as the 5x5 ones (whose widget, src/game, is 5x5 only): the final board's
// tiles and turn, a tap flips, a tap and hold (a right click) forces, as many as wanted; Undo and
// Reset under it. onSolved once it is all one color.
function sixWarmup(board: number[], onSolved: () => void): HTMLElement {
  const element = document.createElement("div");
  element.className = "flip-tiles six-warmup";
  element.innerHTML = `<div class="board" role="grid" aria-label="The warm-up">${board.map((v, k) =>
    `<button type="button" class="tile${v ? " one" : ""}" data-tile="${k}" style="--wave-delay: ${waveDelay(6, k)}ms"
      aria-label="Tile ${Math.floor(k / 6) + 1}, ${(k % 6) + 1}"><span class="made-flip"></span><span class="made-force"></span><span class="glint"></span></button>`).join("")}</div>
    <div class="six-warmup-actions"><button type="button" class="six-undo">Undo</button><button type="button" class="six-reset">Reset</button></div>`;
  const tiles = [...element.querySelectorAll<HTMLButtonElement>(".tile")];
  let state = board.slice();
  let moves: Move[] = [];
  let done = false;
  const draw = (origin: number, before: number[]) => {
    const [or, oc] = [Math.floor(origin / 6), origin % 6];
    tiles.forEach((tile, k) => {
      if (state[k] !== before[k]) {
        tile.style.setProperty("--flip-delay", `${(Math.abs(Math.floor(k / 6) - or) + Math.abs((k % 6) - oc)) * RIPPLE_MS}ms`);
        tile.classList.remove("flipping");
        void tile.offsetWidth; // (restart the animation)
        tile.classList.add("flipping");
      }
      tile.classList.toggle("one", state[k] === 1);
      tile.classList.toggle("flipped", moves.some((m) => m.tile === k && m.kind === "flip"));
      tile.classList.toggle("forced", moves.some((m) => m.tile === k && m.kind === "force"));
    });
    if (moves.length && state.every((v) => v === state[0])) {
      done = true;
      onSolved();
    }
  };
  // (the same move again takes it back, as on the board)
  const redo = (next: Move[], origin: number) => {
    if (done) return;
    const before = state;
    moves = next;
    state = board.slice();
    for (const m of moves) for (const t of crossOf(6, m.tile, m.kind)) state[t] ^= 1;
    draw(origin, before);
  };
  const play = (move: Move) => {
    if (done) return;
    const again = moves.some((m) => m.tile === move.tile && m.kind === move.kind);
    sound[move.kind === "force" ? "force" : "flip"]();
    redo(again ? moves.filter((m) => !(m.tile === move.tile && m.kind === move.kind)) : [...moves, move], move.tile);
  };
  for (const tile of tiles) {
    const k = Number(tile.dataset.tile);
    let timer: number | undefined;
    let held = false;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
      tile.classList.remove("holding");
    };
    tile.addEventListener("pointerdown", (e) => {
      held = false;
      if (e.pointerType === "mouse" || done) return;
      tile.classList.add("holding");
      timer = window.setTimeout(() => {
        cancel();
        held = true;
        play({ tile: k, kind: "force" });
        navigator.vibrate?.(30);
      }, HOLD_MS);
    });
    tile.addEventListener("pointerleave", cancel);
    tile.addEventListener("pointercancel", cancel);
    tile.addEventListener("click", () => {
      cancel();
      if (!held) play({ tile: k, kind: "flip" });
      held = false;
    });
    tile.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (!held && timer === undefined) play({ tile: k, kind: "force" });
    });
  }
  element.querySelector(".six-undo")!.addEventListener("click", () => {
    if (moves.length) redo(moves.slice(0, -1), moves.at(-1)!.tile);
  });
  element.querySelector(".six-reset")!.addEventListener("click", () => {
    if (moves.length) redo([], moves.at(-1)!.tile);
  });
  return element;
}
// A level played again, once won: the player chose to skip the warm-ups (the "minions"), straight
// to the board, with no clock (asked on the challenge's screen; kept for Try again)
let skipMinions = false;
// A 5x5 board ("01000 11100 ..."), turned, mirrored and its colors swapped at random: the same
// puzzle, not to be recognized
const scramble = (board: string) => {
  const bits = board.replace(/\s/g, "");
  const turns = Math.floor(Math.random() * 4), mirror = Math.random() < 0.5, swap = Math.random() < 0.5;
  const out = [...Array(25)].map((_, k) => {
    let [r, c] = [Math.floor(k / 5), k % 5];
    for (let i = 0; i < turns; i++) [r, c] = [c, 4 - r];
    if (mirror) c = 4 - c;
    const bit = bits[r * 5 + c];
    return swap ? (bit === "1" ? "0" : "1") : bit;
  });
  return out.join("");
};



// The final challenge's screen: what it is, and its levels, a square each, with its name and star
// above it: Solve it, and once every bonus star is earned also flips only and fewest moves (before
// that they aren't shown). Until its star is earned the square is a question mark (the board is
// kept a secret); then the square becomes the board, without its solution (a picture:
// public/final/board.png, a screenshot of the play board before any move).
export function finalScreen() {
  // Digamma beaten: its levels in rows of three, a third of the width each, their names under them:
  // the 6x6 board's (Solve it, "Solved", on the left, in a finished level's gold rim with its
  // glimmers and sheen: tier.css), then the 7x7 board's. One not open yet: a gray question mark,
  // the bonus stars that open it (FINAL_GOAL_OPENS), "Locked".
  // Before: the 6x6 board's open ones, one under the other, as wide as the screen, names above.
  const row = hasFinalStar("solve");
  // (a won level: its board as the play screen draws it, a picture: public/final/board.png for
  // Solve it, public/final/<goal>.png for the others: screenshots of the board's tiles before any
  // move, made with Playwright, the level opened with Skip)
  const picture = (goal: FinalGoal) => `final/${goal === "solve" ? "board" : goal}.png`;
  const level = (goal: FinalGoal) => {
    if (!isFinalGoalOpen(goal)) {
      const opens = FINAL_GOAL_OPENS[goal];
      const last = goal === "moves7"; // (the last bonus star: "All")
      return row ? `<li class="final-level-item closed">
        <span class="final-level">${QUESTION}<span class="final-opens" aria-label="${last ? "Every bonus star" : `${opens} bonus stars`}"><span class="blue-stars">${star(true)}</span> ${last ? "All" : opens}</span></span>
        <span class="final-level-name final-locked">${LOCK}Locked</span>
      </li>` : "";
    }
    const won = hasFinalStar(goal);
    // (in the rows, a third of the width each: one short word, to fit narrow phones)
    const short = goal.startsWith("solve") ? (won ? "Solved" : "Solve") : goal.startsWith("flips") ? "Flips" : "Moves";
    const title = row ? short : GOALS[goal].name;
    const name = `<span class="final-level-name">${title} <span class="${GOALS[goal].blue ? "blue-stars" : ""}">${star(won)}</span></span>`;
    // (won: in a finished level's rim, its glimmers and sheen: gold for Solve it's star, ice blue,
    // as a mastered bonus level's, for the bonus stars)
    const beaten = row && won;
    const inside = !won ? QUESTION : `${beaten
      ? `<span class="final-rim" aria-hidden="true"></span><span class="glint" aria-hidden="true"></span><span class="sheen" aria-hidden="true"></span>`
      : ""}`;
    return `<li class="final-level-item${beaten ? ` beaten${GOALS[goal].blue ? " blue" : ""}` : ""}">
      ${row ? "" : name}
      <a class="final-level${won ? " won" : ""}" href="#/final/${goal}"
        aria-label="${GOALS[goal].name}${won ? ", star earned" : ""}"
        ${won ? `style="background-image: url('${picture(goal)}')"` : ""}>${inside}</a>
      ${row ? name : ""}
    </li>`;
  };
  // (nothing says how big the board is: that is for the first try to show; once Solve it is won, a
  // line with the size in it above each row, as above a stage's groups)
  // (the stage of Digamma, ϝ: the lost Greek letter, after the last one of the stages)
  const element = screen("final-screen", `
    ${topbar(stageTitle(DIGAMMA), "#/")}
    ${hasFinalStar("solve") ? "" : `<section class="final-intro">
      <h2>Are you ready?</h2>
      <p>One last board. ${["", "One last star", "Two last stars", "Three last stars"][(["solve", "flips", "moves"] as const).filter(isFinalGoalOpen).length]}. Limited time.</p>
    </section>`}
    ${row ? `<p class="grade-divider"><span>6×6</span></p>` : ""}
    <ol class="final-levels${row ? " row" : ""}">${level("solve")}${level("flips")}${level("moves")}</ol>
    ${row ? `<p class="grade-divider"><span>7×7</span></p>
    <ol class="final-levels row">${level("solve7")}${level("flips7")}${level("moves7")}</ol>` : ""}`);
  // A level won before: asked first, the whole run again or the board alone
  element.querySelectorAll<HTMLAnchorElement>("a.final-level").forEach((link) => link.addEventListener("click", (e) => {
    const goal = link.hash.slice("#/final/".length) as FinalGoal;
    skipMinions = false;
    if (!hasFinalStar(goal)) return;
    e.preventDefault();
    const dialog = popup("reward-dialog replay-dialog", "<h2>Play again</h2>", `
      <p class="hint-dialog-text">Do you want to include the warm-up stage?</p>
      <div class="dialog-buttons"><button type="button" class="full-run">Full run</button>
        <button type="button" class="primary skip-minions">Skip</button></div>`);
    const play = (skip: boolean) => {
      skipMinions = skip;
      dialog.close();
      go(`#/final/${goal}`);
    };
    dialog.querySelector(".full-run")!.addEventListener("click", () => play(false));
    dialog.querySelector(".skip-minions")!.addEventListener("click", () => play(true));
  }));
  return element;
}

// A try: the clock counts down from 5:00 over the board. Solved in time: the star, if in the goal's
// number of moves. At 0:00 the try has failed: the board goes dark, and only Try again (a fresh
// 5:00) or back.
export function finalPlay(goal: FinalGoal, rerender: () => void) {
  const { name, target, forces: maxForces, size: SIZE, board: BOARD } = GOALS[goal];
  const TILES = SIZE * SIZE;
  // The solution's moves in this player's own order (finalHintSeed): the hints come in it
  const hintOrder = SOLUTION(goal).slice();
  let seed = finalHintSeed(goal) || 1;
  for (let i = hintOrder.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = seed % (i + 1);
    [hintOrder[i], hintOrder[j]] = [hintOrder[j], hintOrder[i]];
  }
  const tilesHtml = [...BOARD].map((bit, k) => `<button type="button" class="tile${bit === "1" ? " one" : ""}"
      style="--wave-delay: ${waveDelay(SIZE, k)}ms" data-tile="${k}" aria-label="Tile ${Math.floor(k / SIZE) + 1}, ${(k % SIZE) + 1}">
      <span class="force-mark"></span><span class="flip-mark"></span>
      <span class="made-flip"></span><span class="made-force"></span></button>`).join("");
  // Every level is a run: its quick warm-ups first (see warm-ups below), then the board. A timeline
  // (a circle per warm-up, the boss at the end) shows the way; on Solve it (6x6) also the gold star
  // counter, its warm-ups' stars flying into it.
  const { count: WARMUP_COUNT, size: WARMUP_SIZE, flips: WARMUP_FLIPS } = WARMUPS[goal];
  const starRun = goal === "solve";
  const wonBefore = hasFinalStar("solve"); // (the run's stars: already counted)
  // (played again with Skip: the board alone, and no clock)
  const untimed = skipMinions && hasFinalStar(goal);
  const base = stageStars() - (wonBefore ? FINAL_RUN_STARS : 0); // (the stages' stars without the run's)
  const runBar = untimed ? "" : `<div class="run-bar">
      <ol class="run-line" aria-label="The run: ${WARMUP_COUNT} warm-ups, then the board">
        ${Array.from({ length: WARMUP_COUNT }, (_, i) => `<li class="run-dot${i === 0 ? " current" : ""}"></li>`).join("")}
        <li class="run-boss" aria-label="The board">${DIGAMMA.symbol}</li>
      </ol>
      ${starRun ? `<span class="run-stars">${star(true)} <span class="run-count">${base + (wonBefore ? FINAL_RUN_STARS : 0)}</span></span>` : ""}
    </div>`;
  // (level-screen: the levels' own styles for the forces row, the hint bar and the result)
  const element = screen(`final-screen final-play level-screen${untimed ? "" : " warming"}`, `
    ${topbar(stageTitle(DIGAMMA), "#/final", `<button type="button" class="buy-hint final-hint">Hint · ${coin()} ${FINAL_HINT_COST}</button>`)}
    ${runBar}
    <div class="final-top">
      ${untimed ? "" : `<div class="final-clock" role="timer">5:00</div>`}
      <button type="button" class="final-goal-star${GOALS[goal].blue ? " blue-stars" : ""}" aria-pressed="false"
        aria-label="${name}: hide or show the hints">${star(false)}
        <span class="final-goal-name">${name} <small class="final-progress">(0/${target})</small></span></button>
    </div>
    ${untimed ? "" : `<div class="run-warmup"><p class="run-label">Warm-up, go fast!</p><div class="run-slot"></div></div>`}
    ${maxForces > 0 ? `<p class="available-forces" role="img">Available forces:
      <span class="force-slots">${Array.from({ length: maxForces }, () => `<i class="force-slot filled"></i>`).join("")}</span></p>`
      : ""}
    <div class="flip-tiles final-tiles" style="--wave-length: ${waveDelay(SIZE, TILES - 1)}ms; --size: ${SIZE}">
      <div class="board final-grid" role="grid" aria-label="The board">
        ${tilesHtml}
        <div class="solved" aria-live="polite"><strong></strong></div>
        <div class="result" hidden aria-live="polite">
          <div class="result-stars" role="img"></div>
          <p class="result-title"></p>
        </div>
      </div>
    </div>
    <div class="final-actions">
      <button type="button" class="final-undo">Undo</button>
      <button type="button" class="final-reset">Reset</button>
    </div>
    <div class="final-again" hidden><button type="button" class="final-back">Back</button><button type="button" class="final-retry">Try again</button></div>`);

  const flipTiles = element.querySelector<HTMLElement>(".final-tiles")!;
  const tiles = [...element.querySelectorAll<HTMLButtonElement>(".tile")];
  const forceRow = element.querySelector<HTMLElement>(".available-forces"); // (none in Flips-only)
  const forceSlots = [...element.querySelectorAll<HTMLElement>(".force-slot")];
  const result = element.querySelector<HTMLElement>(".result")!;
  const hintButton = element.querySelector<HTMLButtonElement>(".buy-hint")!;

  // --- the run's warm-ups: WARMUP_COUNT boards of WARMUP_FLIPS flips, each turned, mirrored and its
  // colors swapped at random, played on the levels' own 5x5 board. Each solved: the next at once
  // (on Solve it, the counter up by 3). After the last: the board. ------------------------------
  // (the warm-up being played; WARMUP_COUNT: on to the board, at once when the minions are skipped)
  let warm = untimed ? WARMUP_COUNT : 0;
  let shown = base + (wonBefore ? FINAL_RUN_STARS : 0); // (the counter, as it shows now)
  const count = element.querySelector<HTMLElement>(".run-count");
  // The counter runs up (or down) to `to`, quickly, a number at a time
  const countTo = (to: number) => {
    if (!count || wonBefore) return; // (won before: it stays at the stages' full count)
    const from = shown;
    shown = to;
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 500);
      count.textContent = String(Math.round(from + (to - from) * t));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    count.parentElement!.classList.remove("bump");
    void count.offsetWidth;
    count.parentElement!.classList.add("bump");
  };
  // A warm-up's 3 stars on their way, as a completed stage's coins fly into the pouch (home.ts,
  // flyCoins; its styles too): "+3" rises from the board, the stars burst out of its middle, hang
  // a moment, then fly into the counter one after the other, each adding 1 as it lands
  const flyStars = (from: HTMLElement, reward: number) => {
    const add = (n: number) => {
      if (!count || wonBefore || ended) return;
      shown += n;
      count.textContent = String(shown);
      count.parentElement!.classList.remove("bump");
      void count.offsetWidth;
      count.parentElement!.classList.add("bump");
    };
    if (!count || matchMedia("(prefers-reduced-motion: reduce)").matches) return add(reward);
    const box = from.getBoundingClientRect();
    const icon = (count.parentElement!.querySelector(".star") ?? count).getBoundingClientRect();
    const start = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const end = { x: icon.left + icon.width / 2, y: icon.top + icon.height / 2 };
    const plus = document.createElement("div");
    plus.className = "reward-plus";
    plus.innerHTML = `+${reward} ${star(true)}`;
    plus.style.left = `${start.x}px`;
    plus.style.top = `${start.y - 30}px`;
    document.body.append(plus);
    plus.addEventListener("animationend", () => plus.remove());
    for (let i = 0; i < reward; i++) {
      const flyer = document.createElement("div");
      flyer.className = "flying-coin flying-star";
      flyer.innerHTML = star(true);
      flyer.style.left = `${start.x}px`;
      flyer.style.top = `${start.y}px`;
      document.body.append(flyer);
      // Out in a direction of its own, 50 to 80 px, then to the counter
      const angle = (i / reward) * 2 * Math.PI + Math.random() * 0.6;
      const reach = 50 + Math.random() * 30;
      const out = { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach * 0.8 };
      const to = { x: end.x - start.x, y: end.y - start.y };
      const spin = Math.random() < 0.5 ? -1 : 1;
      const flight = flyer.animate([
        { transform: "translate(-50%, -50%) scale(0.3)", opacity: 0, easing: "cubic-bezier(0.15, 0.8, 0.3, 1)" },
        { transform: `translate(calc(${out.x}px - 50%), calc(${out.y}px - 50%)) scale(1.2) rotate(${spin * 90}deg)`, opacity: 1, offset: 0.35 },
        { transform: `translate(calc(${out.x}px - 50%), calc(${out.y + 6}px - 50%)) scale(1.1) rotate(${spin * 110}deg)`,
          opacity: 1, offset: 0.5, easing: "cubic-bezier(0.55, 0, 0.85, 0.4)" },
        { transform: `translate(calc(${to.x}px - 50%), calc(${to.y}px - 50%)) scale(0.6) rotate(${spin * 360}deg)`, opacity: 1 },
      ], { duration: 1000, delay: i * 90, fill: "both" });
      flight.onfinish = () => {
        flyer.remove();
        add(1);
        sound.coin();
      };
    }
  };
  const showLine = () => element.querySelectorAll<HTMLElement>(".run-line li").forEach((li, i) => {
    li.classList.toggle("done", i < warm);
    li.classList.toggle("current", i === warm);
  });
  // 5x5: WARMUP_COUNT different boards, at random from the warm-up boards of its flips (each also
  // turned, mirrored and maybe color-swapped, see scramble); 6x6: made as they come (sixBoard)
  const pool = WARMUP_SIZE === 5 ? warmupData.boards[WARMUP_FLIPS as 3 | 4 | 5].slice() : [];
  const gammas = WARMUP_SIZE === 5
    ? Array.from({ length: WARMUP_COUNT }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]) : [];
  const nextWarmup = () => {
    if (ended) return;
    showLine();
    const slot = element.querySelector<HTMLElement>(".run-slot");
    if (warm >= WARMUP_COUNT) {
      // The boss: the board
      element.classList.remove("warming");
      slot?.replaceChildren();
      showHintButton();
      return;
    }
    let done = false;
    const won = () => {
      if (done || ended) return;
      done = true;
      warm++;
      if (starRun && !wonBefore) flyStars(widget, 3); // (its 3 stars fly into the counter)
      sound.climb(warm - 1); // (a note higher with each warm-up)
      window.setTimeout(nextWarmup, 350); // (a moment to see it solved)
    };
    const widget = WARMUP_SIZE === 6 ? sixWarmup(sixBoard(WARMUP_FLIPS), won) : createFlipTiles({
      solver: false, newGame: false, start: scramble(gammas[warm]), maxMoves: 50, allowForce: true,
    });
    // (a 5x5 one in a skin and a tile shape picked at random, on this board only: one more thing
    // that changes, so the warm-ups never settle into a rhythm; never a special one (skins.ts): those are
    // prizes. A 6x6 one in the board's own look: final.css, .six-warmup)
    if (WARMUP_SIZE === 5) {
      const skins = SKINS.filter((k) => !k.special), shapes = SHAPES.filter((k) => !k.special);
      const look = {
        skin: skins[Math.floor(Math.random() * skins.length)].id,
        shape: shapes[Math.floor(Math.random() * shapes.length)].id,
      };
      for (const [name, value] of Object.entries(skinVariables(look))) widget.style.setProperty(name, value);
    }
    widget.addEventListener("flip-tiles-change", (e) => {
      if ((e as CustomEvent<FlipTilesChange>).detail.solved) won();
    });
    slot!.replaceChildren(widget);
  };

  // The board: tile k is 1 (yellow) or 0 (green); a flip changes a tile and the 4 around it
  const start = [...BOARD].map(Number);
  let moves: Move[] = [];
  let state = start.slice();
  let ended = false;
  const changed = (move: Move) => crossOf(SIZE, move.tile, move.kind);
  const solvedState = (s: number[]) => s.every((v) => v === s[0]);
  const forcesUsed = () => moves.filter((m) => m.kind === "force").length;

  // Draw the board: the tiles that changed turn over, the further from `origin`, the later (a
  // ripple, as on the levels); the moves made marked on their tiles; the hints bought marked too
  const draw = (origin: number, before: number[]) => {
    const [or, oc] = [Math.floor(origin / SIZE), origin % SIZE];
    const hints = hintOrder.slice(0, finalHintsBought(goal));
    tiles.forEach((tile, k) => {
      if (state[k] !== before[k]) {
        const distance = Math.abs(Math.floor(k / SIZE) - or) + Math.abs((k % SIZE) - oc);
        tile.style.setProperty("--flip-delay", `${distance * RIPPLE_MS}ms`);
        tile.classList.remove("flipping");
        void tile.offsetWidth; // (restart the animation)
        tile.classList.add("flipping");
      }
      tile.classList.toggle("one", state[k] === 1);
      tile.classList.toggle("flipped", moves.some((m) => m.tile === k && m.kind === "flip"));
      tile.classList.toggle("forced", moves.some((m) => m.tile === k && m.kind === "force"));
      tile.classList.toggle("flip", hints.some((m) => m.tile === k && m.kind === "flip"));
      tile.classList.toggle("force", hints.some((m) => m.tile === k && m.kind === "force"));
    });
    // The goal's progress under its star; past the goal's moves, the star fades (missed this try)
    const counted = goal === "flips" ? moves.length - forcesUsed() : moves.length;
    element.querySelector(".final-progress")!.textContent = `(${counted}/${target})`;
    element.querySelector(".final-goal-star")!.classList.toggle("missed", counted > target);
    forceSlots.forEach((slot, i) => slot.classList.toggle("filled", i < maxForces - forcesUsed()));
    forceRow?.setAttribute("aria-label", `Available forces: ${maxForces - forcesUsed()} of ${maxForces}`);
    // (only a solve within the goal's moves counts, as in ranked: another just stays on the board,
    // and the clock runs on)
    if (moves.length && solvedState(state) && counted <= target && (goal !== "flips" || forcesUsed() === 0)) solved();
  };
  // A move: made, or (the same move again) taken back
  const play = (move: Move) => {
    if (ended) return;
    const again = moves.some((m) => m.tile === move.tile && m.kind === move.kind);
    if (move.kind === "force" && !again && forcesUsed() >= maxForces) {
      // (no forces left: the row shakes, as on the levels)
      forceRow?.classList.remove("denied");
      void forceRow?.offsetWidth;
      forceRow?.classList.add("denied");
      return;
    }
    const before = state.slice();
    moves = again ? moves.filter((m) => !(m.tile === move.tile && m.kind === move.kind)) : [...moves, move];
    for (const k of changed(move)) state[k] ^= 1;
    sound[move.kind === "force" ? "force" : "flip"]();
    draw(move.tile, before);
  };

  // A tap flips, a tap and hold forces (with a mouse: click, right click); not forces in Flips only
  for (const tile of tiles) {
    const k = Number(tile.dataset.tile);
    let timer: number | undefined;
    let held = false;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
      tile.classList.remove("holding");
    };
    tile.addEventListener("pointerdown", (e) => {
      held = false;
      if (e.pointerType === "mouse" || maxForces === 0 || ended) return;
      tile.classList.add("holding");
      timer = window.setTimeout(() => {
        cancel();
        held = true;
        play({ tile: k, kind: "force" });
        navigator.vibrate?.(30);
      }, HOLD_MS);
    });
    tile.addEventListener("pointerleave", cancel);
    tile.addEventListener("pointercancel", cancel);
    tile.addEventListener("click", () => {
      cancel();
      if (!held) play({ tile: k, kind: "flip" });
      held = false;
    });
    tile.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (maxForces > 0 && !held && timer === undefined) play({ tile: k, kind: "force" });
    });
  }
  const restart = (newMoves: Move[]) => {
    if (ended) return;
    const before = state.slice();
    moves = newMoves;
    state = start.slice();
    for (const m of moves) for (const k of changed(m)) state[k] ^= 1;
    draw(moves.at(-1)?.tile ?? Math.floor(TILES / 2), before);
  };
  element.querySelector(".final-undo")!.addEventListener("click", () => restart(moves.slice(0, -1)));
  element.querySelector(".final-reset")!.addEventListener("click", () => restart([]));

  // Hints: FINAL_HINT_COST each, one move of the solution at a time, marked on its tile. Each asks
  // first: more than a level's hint. (Short of coins: says so, with Top up where there is one.)
  const showHintButton = () => {
    // (none during the run's warm-ups: hints are for the board)
    hintButton.hidden = element.classList.contains("warming");
    if (hintButton.hidden) return;
    if (hasFinalStar(goal)) {
      // (the star earned: the hint button becomes Replay, in the same look)
      hintButton.disabled = false;
      hintButton.textContent = "▶ Replay";
      return;
    }
    const left = SOLUTION(goal).length - finalHintsBought(goal);
    hintButton.disabled = left === 0 || ended;
    if (left === 0) hintButton.textContent = "No hints left";
  };
  hintButton.addEventListener("click", () => {
    if (hasFinalStar(goal)) return openFinalReplay(goal);
    const short = coins() < FINAL_HINT_COST;
    const dialog = popup("final-hint-dialog final-dark", `<h2>${short ? "Not enough coins" : "A costly hint"}</h2>`, `
      <p class="hint-dialog-text">This hint costs ${coin()} ${FINAL_HINT_COST}, more than usual.
        ${short ? "" : "Proceed?"}</p>
      <p class="hint-dialog-text final-balance">You have ${coin()} ${coins()}.</p>
      <div class="dialog-buttons">
        <button type="button" class="cancel">Cancel</button>
        ${short
          ? canTopUp() ? `<button type="button" class="primary top-up">Top up</button>` : ""
          : `<button type="button" class="primary proceed">Proceed</button>`}
      </div>`);
    dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
    dialog.querySelector(".top-up")?.addEventListener("click", () => {
      dialog.close();
      openTopUp(showHintButton);
    });
    dialog.querySelector(".proceed")?.addEventListener("click", () => {
      dialog.close();
      if (!ended && buyFinalHint(goal, SOLUTION(goal).length)) {
        draw(Math.floor(TILES / 2), state);
        showHintButton();
      }
    });
  });

  // Solved: the board lights up (as on the levels), then the star drops in, if in the goal's moves
  function solved() {
    ended = true;
    window.clearInterval(timer);
    const perfect = true; // (only a solve within the goal's moves gets here: see draw)
    const slowest = Math.max(0, ...tiles.map((t) => parseFloat(t.style.getPropertyValue("--flip-delay")) || 0));
    const solvedDelay = slowest + 520; // (--flash-time + --flip-time)
    const stampDelay = Math.round(solvedDelay + STAMP_SHARE * waveDelay(SIZE, TILES - 1));
    flipTiles.style.setProperty("--solved-delay", `${solvedDelay}ms`);
    flipTiles.style.setProperty("--stamp-delay", `${stampDelay}ms`);
    flipTiles.classList.add("is-solved");
    flipTiles.classList.toggle("all-one", state[0] === 1);
    element.querySelector(".solved strong")!.textContent = "Solved!";
    element.classList.add("solved-final");
    sound.solved(0.35);
    // The star (a perfect solve): big and blue above Solved!, turning around its own axis (no
    // drop into a socket, as on a level: this is the one star of its kind)
    // (solid: a few darker copies behind its face, each a little further back, make its thickness,
    // seen as it turns)
    // (Solve it's star: gold, as the stages' stars; the other two: blue)
    const DEPTH = 7;
    const blue = GOALS[goal].blue;
    result.querySelector(".result-stars")!.innerHTML = perfect
      ? `<span class="final-prize${blue ? "" : " gold"}">${Array.from({ length: DEPTH }, (_, i) =>
        `<span class="prize-layer" style="--z: ${i + 1}">${bigStarGold(blue)}</span>`).join("")}` +
        `<span class="prize-face">${bigStarGold(blue)}</span></span>`
      : "";
    result.classList.toggle("gold", !blue);
    element.querySelector(".final-goal-star .star")!.classList.toggle("earned", perfect);
    if (perfect) {
      awardFinalStar(goal); // (kept: shown on the challenge's screen from now on)
      recordFinalSolve(goal, moves); // (to watch back: Replay)
    }
    {
      // (the run won: the line done; on Solve it all its stars, the counter up to the stages' full count)
      warm = WARMUP_COUNT + 1;
      showLine();
      countTo(base + FINAL_RUN_STARS);
    }
    result.querySelector(".result-title")!.textContent = perfect
      ? "The star is yours!"
      : `in ${moves.length} moves: the star needs ${goal === "flips" ? `${target} flips` : goal === "solve" ? `at most ${target}` : target}`;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      if (!element.isConnected) return;
      result.hidden = false;
      if (perfect) sound.fanfare(0); // (the three-star fanfare of the levels)
      // (solved: Continue, to the home screen)
      const again = element.querySelector<HTMLElement>(".final-again")!;
      again.querySelector<HTMLElement>(".final-back")!.hidden = true;
      again.querySelector(".final-retry")!.textContent = "Continue";
      again.hidden = false;
    }, reduced ? 0 : stampDelay);
    result.classList.toggle("final-won", perfect);
    showHintButton();
  }

  // Out of time: the board goes dark, and the try has failed (no clock when skipped: no limit)
  const begin = Date.now();
  const clock = element.querySelector<HTMLElement>(".final-clock");
  const tick = () => {
    if (!element.isConnected && Date.now() - begin > 1000) return window.clearInterval(timer);
    if (ended || !clock) return;
    const left = Math.max(0, TIME - (Date.now() - begin));
    const seconds = Math.ceil(left / 1000);
    clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    clock.classList.toggle("late", left <= 30_000); // (the last half minute: red)
    if (left === 0) {
      ended = true;
      window.clearInterval(timer);
      element.classList.add("over");
      countTo(base); // (the run lost: none of its stars, the counter back down)
      // "Time's up" over the board in play (a warm-up's, or the final board), as Solved! is: the
      // tiles go dark under it
      const board = element.querySelector<HTMLElement>(element.classList.contains("warming") ? ".run-slot .board" : ".final-tiles .board");
      board?.insertAdjacentHTML("beforeend", `<div class="time-up" role="alert">
        <strong>Time's up</strong><span>The puzzle wins this time.</span></div>`);
      element.querySelector<HTMLElement>(".final-again")!.hidden = false;
      showHintButton();
    }
  };
  const timer = untimed ? undefined : window.setInterval(tick, 250);
  // Try again (out of time): a fresh try; Continue (solved): back to the challenge's screen, but after
  // Solve it (the gold star) and the last level (the last bonus star) to the home screen
  element.querySelector(".final-retry")!.addEventListener("click", () => {
    if (element.classList.contains("solved-final")) go(goal === "solve" || goal === "moves7" ? "#/" : "#/final", true);
    else rerender();
  });
  // The goal's name and star: a press hides the hints bought (their marks on the tiles), another
  // shows them again
  const goalButton = element.querySelector<HTMLElement>(".final-goal-star")!;
  goalButton.addEventListener("click", () => {
    const hide = element.classList.toggle("hide-hints");
    goalButton.setAttribute("aria-pressed", String(hide));
  });
  // Back (out of time): to the challenge's screen
  element.querySelector(".final-back")!.addEventListener("click", () => go("#/final", true));
  draw(Math.floor(TILES / 2), state);
  showHintButton();
  nextWarmup(); // (the first warm-up, or at once the board when skipped)
  return element;
}

// Replay (once the goal's star is earned, in place of the hint button): a popup, "Your solution",
// as on the levels (replayDialog.ts, whose board is 5x5: this one draws the 6x6 board itself, in
// its own skin). The solve that earned the star (a star earned before solves were kept: the stored
// solution), on the start board, each move numbered on its tile; < and > step through it, and so
// does a tap on the next move's tile.
function openFinalReplay(goal: FinalGoal) {
  const { size: SIZE, board: BOARD } = GOALS[goal];
  const recorded = finalSolve(goal);
  const moves = recorded ?? SOLUTION(goal);
  const dialog = popup("replay-dialog final-dark final-replay", `<h2>${recorded ? "Your solution" : "A solution"}</h2>`, `
    <div class="replay-board">
      <div class="flip-tiles final-tiles" style="--size: ${SIZE}">
        <div class="board final-grid" role="grid" aria-label="The board">
          ${[...BOARD].map((bit, k) => `<button type="button" class="tile${bit === "1" ? " one" : ""}" data-tile="${k}"
            aria-label="Tile ${Math.floor(k / SIZE) + 1}, ${(k % SIZE) + 1}"></button>`).join("")}
        </div>
        <div class="moves">
          <button type="button" class="back" aria-label="Back one move" title="Back one move">&lt;</button>
          <span class="move-number" aria-live="polite"></span>
          <button type="button" class="forward" aria-label="Forward one move" title="Forward one move">&gt;</button>
        </div>
      </div>
    </div>
    <p class="replay-caption" aria-live="polite"></p>`);
  const tiles = [...dialog.querySelectorAll<HTMLElement>(".tile")];
  const caption = dialog.querySelector<HTMLElement>(".replay-caption")!;
  const number = dialog.querySelector<HTMLElement>(".move-number")!;
  const back = dialog.querySelector<HTMLButtonElement>(".back")!;
  const forward = dialog.querySelector<HTMLButtonElement>(".forward")!;

  // A numbered badge per move, on its tile (a tile can have a flip and a force: two badges)
  const badges = moves.map((move, i) => {
    const badge = document.createElement("span");
    badge.className = `move-badge ${move.kind}`;
    badge.textContent = String(i + 1);
    tiles[move.tile].append(badge);
    if (tiles[move.tile].querySelectorAll(".move-badge").length > 1) tiles[move.tile].classList.add("two-badges");
    return badge;
  });

  const state = [...BOARD].map(Number);
  let made = 0;
  // A move made or taken back: its tiles turn over (a flip: the tile and the 4 around it)
  const apply = (move: Move) => {
    const [r, c] = [Math.floor(move.tile / SIZE), move.tile % SIZE];
    const around = move.kind === "force" ? [[0, 0]] : [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of around) {
      const [y, x] = [r + dr, c + dc];
      if (y < 0 || y >= SIZE || x < 0 || x >= SIZE) continue;
      const k = y * SIZE + x;
      state[k] ^= 1;
      tiles[k].style.setProperty("--flip-delay", `${(Math.abs(dr) + Math.abs(dc)) * RIPPLE_MS}ms`);
      tiles[k].classList.remove("flipping");
      void tiles[k].offsetWidth; // (restart the animation)
      tiles[k].classList.add("flipping");
    }
  };
  const show = () => {
    tiles.forEach((tile, k) => {
      tile.classList.toggle("one", state[k] === 1);
      tile.classList.toggle("next-tile", moves[made]?.tile === k);
    });
    badges.forEach((badge, i) => {
      badge.classList.toggle("made", i < made);
      badge.classList.toggle("next", i === made);
    });
    number.textContent = `Move ${made} / ${moves.length}`;
    back.disabled = made === 0;
    forward.disabled = made === moves.length;
    const next = moves[made];
    caption.textContent = next
      ? `${made === 0 ? "Tap the next tile, or press >." : ""} Next: ${next.kind} ${made + 1}`.trim()
      : "Solved!";
  };
  forward.addEventListener("click", () => {
    if (made === moves.length) return;
    apply(moves[made++]);
    show();
  });
  back.addEventListener("click", () => {
    if (made === 0) return;
    apply(moves[--made]);
    show();
  });
  // (a tap on the next move's tile steps forward, like >; the other tiles do nothing)
  dialog.querySelector(".board")!.addEventListener("click", (e) => {
    const tile = (e.target as Element).closest<HTMLElement>(".tile");
    if (tile && Number(tile.dataset.tile) === moves[made]?.tile) forward.click();
  });
  dialog.addEventListener("contextmenu", (e) => e.preventDefault());
  show();
}
