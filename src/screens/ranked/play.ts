// A ranked game (#/ranked/play): the clock, the board and the moves counted, the hints that appear
// after a while, and the end: a win, or time is up and the solution is shown; then the time
// score counting to its new value.
import { createFlipTiles } from "../../game/createFlipTiles";
import type { FlipTilesChange, FlipTilesControls } from "../../game/FlipTilesElement";
import { MASKS, type Move } from "../../game/flipTiles";
import { go, goUp } from "../../nav";
import { sound } from "../../sound";
import { boardText, hintSolution, solutionFrom } from "../../ranked/puzzles";
import { activeGame, elapsed, lastGame, loseGame, myStats, startGame, trySolve } from "../../ranked/ranked";
import { sendGames } from "../../ranked/online";
import { FORCE, HINT_AFTER, HINT_EVERY, NEW_BEST_MARGIN, hintsAt, TIME_LIMIT, boardId, formatScore, formatTime } from "../../ranked/rules";
import { openCodex } from "../codex";
import { codexOpen } from "../../progress";
import { BULB, screen, topbar } from "../ui";
import { label, LEAVE_GAME } from "./shared";

// A lost game's solution on the board (rankedPlay, showSolution): a moment's pause first, the
// board back to its start (and time to see it), then a move every SOLUTION_STEP, then a moment
// before the result (ms)
const SOLUTION_PAUSE = 700;
const SOLUTION_RESET = 1100;
const SOLUTION_STEP = 450;
const SOLUTION_END = 900;

// The symbol of the moves card next to the clock (as a level's goals have their star): a check
// mark in a circle, empty during the game, stamped gold once solved (the card's "stamped" class)
const CHECK_ICON = `<svg class="check-icon" viewBox="0 0 24 24" aria-hidden="true">` +
  `<circle cx="12" cy="12" r="10" /><path d="M7 12.5l3.3 3.3L17 9" /></svg>`;

export function rankedPlay(rerender: () => void) {
  const game = activeGame();
  if (!game) {
    queueMicrotask(() => go("#/ranked", true));
    return screen("ranked-play", "");
  }
  const forced = game.mode === "moves" && game.maxForces > 0;
  const element = screen("ranked-play", `
    ${topbar(`Ranked · ${label(game.mode, game.difficulty)}`, "#/ranked",
      `<button type="button" class="open-codex topbar-codex"${codexOpen() ? "" : " hidden"}>${BULB} Codex</button>`)}
    <div class="clock-row">
      <span></span>
      <div class="clock-box">
        <div class="ranked-clock" role="timer">0:00</div>
        <div class="best-bar" hidden><span class="bar-label"></span><div class="best-fill"></div></div>
      </div>
      <p class="ranked-progress">${CHECK_ICON}<span>${game.mode === "flips" ? "Flips" : "Moves"}</span><small class="count">(0/${game.difficulty})</small></p>
    </div>
    ${game.mode === "flips" ? "" : `<p class="available-forces" role="img">Available forces:
      ${forced ? `<span class="force-slots">${Array.from({ length: game.maxForces }, () => `<i class="force-slot filled"></i>`).join("")}</span>` : "none"}</p>`}
    <div class="board-slot"></div>
    <div class="result ranked-result" hidden aria-live="polite">
      <p class="result-title" hidden>Time's up</p>
      <div class="score-change" aria-label="">
        <span class="score-label">Time</span>
        <span class="score-value"></span>
        <span class="score-delta"></span>
        <span class="new-best" hidden>New personal best!</span>
      </div>
      <div class="result-buttons">
        <button type="button" class="ranked-done">Done</button>
        <button type="button" class="primary ranked-again">New game</button>
      </div>
    </div>`);

  const widget = createFlipTiles({
    solver: false, newGame: false, start: boardText(game.board), maxMoves: 50,
    allowForce: forced, maxForces: game.maxForces,
  }) as HTMLElement & FlipTilesControls;
  element.querySelector(".board-slot")!.append(widget);
  const result = element.querySelector<HTMLElement>(".result")!;
  widget.querySelector(".board")!.append(result);

  const clock = element.querySelector<HTMLElement>(".ranked-clock")!;
  const count = element.querySelector<HTMLElement>(".ranked-progress .count")!;
  // (no forces row in flips mode)
  const forceRow = element.querySelector<HTMLElement>(".available-forces");
  const forceSlots = [...(forceRow?.querySelectorAll<HTMLElement>(".force-slot") ?? [])];
  widget.addEventListener("flip-tiles-no-forces-left", () => {
    if (!forceRow) return;
    forceRow.classList.remove("denied");
    void forceRow.offsetWidth;
    forceRow.classList.add("denied");
  });

  // A solve with too many moves isn't one: the board takes off its "solved" state at once,
  // before anything is drawn, so it just shows the finished tiles, no Solved! animation, and the
  // tiles still take moves (take some back). For a real win the state goes back on, and the
  // animation plays then.
  const setSolvedLook = (on: boolean) => {
    if (!on) {
      widget.hideSolved(); // (the classes and the wires: these are drawn by script)
      return;
    }
    let state = game.board;
    for (const m of solvedWith ?? []) state ^= m & FORCE ? 1 << (m & 31) : MASKS[m & 31];
    widget.classList.add("is-solved");
    widget.classList.toggle("all-one", (state >>> 0) !== 0);
  };

  let solvedWith: number[] | null = null; // the moves on the board, when they solve it
  let played: Move[] = []; // the moves on the board
  let over = false;
  // The score on this leaderboard before this game (5:00 before the first)
  const scoreBefore = myStats()[boardId(game.mode, game.difficulty)]?.score ?? TIME_LIMIT;
  const bestBefore = myStats()[boardId(game.mode, game.difficulty)]?.best ?? TIME_LIMIT;
  // A ruler against your own speed: a green bar under the clock that empties when the clock
  // reaches your score (the Time on your record). The hints' countdown goes first: a bar in the next hint's
  // color that empties by each next hint (3:00, then every 30 s), from 2:30 at the latest, and as
  // soon as there's no score bar (the first game: from the start, 3 minutes; past your score: from
  // then), while the board has hints left.
  // (what the bar counts down to, small in front of it: "time to beat", "hint ◇")
  const bestFill = element.querySelector<HTMLElement>(".best-fill")!;
  const barLabel = element.querySelector<HTMLElement>(".bar-label")!;
  const bestBar = element.querySelector<HTMLElement>(".best-bar")!;

  // The score's change, once the result shows: the old score counts to the new one, then the
  // difference pops in, green when it went down (better), red when it went up (worse)
  const showScoreChange = () => {
    const { score: after, best } = myStats()[boardId(game.mode, game.difficulty)]!;
    const box = result.querySelector<HTMLElement>(".score-change")!;
    const value = box.querySelector<HTMLElement>(".score-value")!;
    const delta = box.querySelector<HTMLElement>(".score-delta")!;
    const change = after - scoreBefore;
    const better = change < -50; // (less than a twentieth of a second: no change)
    const worse = change > 50;
    // The difference in seconds, with tenths ("0.5s", "11.2s"): a loss can change the score by
    // under a second; a minute or more as a score ("1m 07s")
    const amount = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : formatScore(ms));
    box.classList.toggle("better", better);
    box.classList.toggle("worse", worse);
    delta.textContent = better ? `▼ ${amount(-change)}` : worse ? `▲ ${amount(change)}` : "=";
    box.setAttribute("aria-label",
      `Time ${formatScore(after)}, ${better ? `${amount(-change)} better` : worse ? `${amount(change)} worse` : "the same"}`);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900;
    const start = performance.now();
    const step = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      const eased = 1 - (1 - t) ** 3;
      value.textContent = formatScore(scoreBefore + (after - scoreBefore) * eased);
      if (t < 1) requestAnimationFrame(step);
      else {
        box.classList.add("settled"); // (the difference pops in)
        // (a new best, with the difference: what the leaderboards rank by)
        box.querySelector<HTMLElement>(".new-best")!.hidden = !(best < bestBefore - NEW_BEST_MARGIN);
      }
    };
    value.textContent = formatScore(scoreBefore);
    requestAnimationFrame(step);
  };

  // A lost game (the time is up): the solution in two passes. The board as it was left, its hints
  // gone; then back to the start board (as Reset does; not when no move was made), and from there
  // the solution's moves one at a time, in reading order (left to right, top to bottom:
  // puzzles.ts, solutionFrom with no moves played). The board ends solved (without its Solved!),
  // and then the result (`then`)
  const showSolution = (then: () => void) => {
    const moves = solutionFrom(game, []);
    widget.canPress = () => false;
    widget.setMarks([]);
    const start = SOLUTION_PAUSE + (played.length ? SOLUTION_RESET : 0);
    if (played.length) window.setTimeout(() => element.isConnected && widget.resetGame(), SOLUTION_PAUSE);
    moves.forEach((move, i) => window.setTimeout(() => {
      if (!element.isConnected) return;
      widget.showMove(move);
      if (i === moves.length - 1) widget.hideSolved();
    }, start + i * SOLUTION_STEP));
    window.setTimeout(() => element.isConnected && then(), start + moves.length * SOLUTION_STEP + SOLUTION_END);
  };

  // `celebrateIn`: a win, in how many ms the board's Solved! appears (the result comes with it)
  const finish = (won: boolean, celebrateIn = 0) => {
    over = true;
    clearInterval(timer);
    element.classList.add("ranked-over");
    element.classList.remove("too-many");
    // (no going back a move, nor Reset, on a finished game: inert, which the board's redraws leave
    // alone, unlike disabled; ranked.css grays them out)
    for (const button of element.querySelectorAll<HTMLButtonElement>(".flip-tiles :is(.back, .reset)")) button.inert = true;
    const done = lastGame()!;
    // (a win: only the buttons; a loss also says so)
    result.querySelector<HTMLElement>(".result-title")!.hidden = won;
    if (won) setSolvedLook(true);
    if (won) sound.solved(0.35);
    else sound.lose();
    clock.textContent = formatTime(done.time);
    // A win stamps the check, gold
    if (won) element.querySelector(".ranked-progress")!.classList.add("stamped");
    // Won: together with the board's Solved!; lost: after the solution (showSolution)
    const showResult = () => {
      result.hidden = false;
      showScoreChange();
    };
    if (won) window.setTimeout(showResult, celebrateIn);
    else showSolution(showResult);
    void sendGames();
  };

  // Hints: from 3:00 one move of a solution, then one more every 30 seconds (rules.ts, hintsAt),
  // marked on the board as on the levels (a hollow diamond, gold = flip, red = force)
  const hints = hintSolution(game);
  let hintsShown = 0;
  let lastTick = 0; // (the second of the last tick, in the last 10 seconds)

  const tick = () => {
    if (over) return;
    if (!element.isConnected) return clearInterval(timer);
    const t = elapsed();
    clock.textContent = formatTime(t);
    {
      const hasScore = scoreBefore < TIME_LIMIT;
      const pastScore = hasScore && t >= scoreBefore;
      // The hints come first, while the board has more: the countdown to the next one from 2:30
      // at the latest (then 30 seconds to each), and earlier when there's no score bar to show (the
      // first game: from the start; past your score: from your score)
      const shown = hintsAt(t, hints.length);
      const nextHint = HINT_AFTER + shown * HINT_EVERY;
      const hintFrom = shown ? nextHint - HINT_EVERY : Math.min(hasScore ? scoreBefore : 0, HINT_AFTER - HINT_EVERY);
      const hintSoon = shown < hints.length && (!hasScore || pastScore || t >= nextHint - HINT_EVERY);
      const part = (from: number, to: number) => 1 - (t - from) / (to - from);
      const phase = hintSoon ? "hint" : !hasScore ? "" : !pastScore ? "time" : "slower";
      bestFill.style.transform = `scaleX(${phase === "hint" ? part(hintFrom, nextHint) : phase === "time" ? part(0, scoreBefore) : 0})`;
      // (the next hint's color, on the bar and its diamond: gold for a flip, red for a force)
      bestBar.dataset.next = hintSoon ? hints[shown].kind : "flip";
      if (bestBar.dataset.phase !== phase) {
        bestBar.dataset.phase = phase;
        // (no bar only once the hints are all shown on a first game)
        bestBar.hidden = phase === "";
        barLabel.innerHTML = { hint: `hint <i class="hint-diamond"></i>`, time: "time to beat", slower: "", "": "" }[phase];
      }
    }
    const n = hintsAt(t, hints.length);
    if (n !== hintsShown) {
      if (n > hintsShown) sound.hint();
      hintsShown = n;
      widget.setMarks(hints.slice(0, n));
    }
    // The last 10 seconds: a tick each second
    const left = Math.ceil((TIME_LIMIT - t) / 1000);
    if (left <= 10 && left > 0 && left !== lastTick) {
      lastTick = left;
      sound.tick();
    }
    if (t >= TIME_LIMIT) {
      loseGame("time");
      finish(false);
    }
  };
  const timer = window.setInterval(tick, 100);
  // (the first tick once the screen is on the page: tick stops the clock for a screen that left it)
  queueMicrotask(tick);

  widget.addEventListener("flip-tiles-change", (e) => {
    if (over) return;
    const { moves, solved, celebrateIn } = (e as CustomEvent<FlipTilesChange>).detail;
    played = moves;
    const forces = moves.filter((m) => m.kind === "force").length;
    count.textContent = `(${moves.length}/${game.difficulty})`;
    count.classList.toggle("over", moves.length > game.difficulty);
    forceSlots.forEach((slot, i) => slot.classList.toggle("filled", i < game.maxForces - forces));
    const encoded = moves.map((m) => m.tile + (m.kind === "force" ? FORCE : 0));
    solvedWith = solved ? encoded : null;
    if (solved && trySolve(encoded)) return finish(true, celebrateIn);
    // Solved, but with more moves than allowed: not a win, and nothing happens (the count shows
    // it, e.g. (13/12)); take moves back
    element.classList.toggle("too-many", solved);
    if (solved) setSolvedLook(false);
  });

  element.querySelector(".open-codex")!.addEventListener("click", openCodex);
  // The back arrow gives up: asked here, before leaving the screen, so a player who stays keeps the
  // moves on the board (other ways out: main.ts asks, and then the game starts from its first board)
  element.querySelector(".up")!.addEventListener("click", (e) => {
    if (over) return;
    e.stopPropagation(); // (main.ts: the back arrow in every top bar)
    if (!confirm(LEAVE_GAME)) return;
    // (the time may have run out while asking)
    if (activeGame()) loseGame("left the game");
    over = true;
    clearInterval(timer);
    goUp("#/ranked");
  });
  result.querySelector(".ranked-done")!.addEventListener("click", () => go("#/ranked", true));
  result.querySelector(".ranked-again")!.addEventListener("click", () => {
    startGame(game.mode, game.difficulty);
    rerender();
  });
  return element;
}
