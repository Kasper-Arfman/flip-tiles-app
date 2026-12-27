// Ranked mode's screens (the rules: src/ranked/rules.ts; the games: src/ranked/ranked.ts):
//   #/ranked              the lobby: pick the mode and the difficulty, see your record, Play
//   #/ranked/play         a game: the clock, the board, the Codex (no hints)
//   #/ranked/leaderboard  the online leaderboards, and joining them
// Leaving a game's screen while it is on counts as a loss: main.ts asks first.
import { createFlipTiles } from "../game/createFlipTiles";
import { runRimLights } from "./rimLights";
import type { FlipTilesChange, FlipTilesControls } from "../game/FlipTilesElement";
import { MASKS, type Move } from "../game/flipTiles";
import { go, goUp, previousHash } from "../nav";
import { sound } from "../sound";
import { DIFFICULTIES, RANKED_MODES, boardText, hintSolution, solutionFrom, type RankedMode } from "../ranked/puzzles";
import {
  activeGame, elapsed, hasJoined, join, lastChoice, lastGame, loseGame, myStats, hasReward, playerName, startGame,
  takeCutOff, trySolve,
} from "../ranked/ranked";
import {
  cancelReport, claimName, fetchLeaderboard, fetchPlayer, myInfo, isReported, knownTopPlayer, leaveLeaderboards, resetRanked, reportName,
  savedLeaderboard, savedPlayer, sendGames, type Leaderboard, type Medals, type PlayerInfo,
} from "../ranked/online";
import { RENAME_COST } from "../monetization";
import { openTopUp } from "./topUp";
import { isOffensive } from "../ranked/names";
import type { Entry } from "../../netlify/leaderboard";
import {
  FORCE, HINT_AFTER, HINT_EVERY, NAME_MAX, NEW_BEST_MARGIN, RECOVER_GAMES, pointsAt, SCORE_RATE_END, SCORE_RATE_GAMES, hintsAt, TIME_LIMIT, boardId, formatPoints, formatScore, formatTime, type BoardId,
} from "../ranked/rules";
import { isDifficultyOpen, unlockStage } from "../ranked/unlock";
import { openCodex, pointAt, popup } from "./codex";
import { codexOpen, coins, finishRankedLesson, hasMastered, isHero, rankedLessonDue, spend, starsToUnlock } from "../progress";
import { BULB, LOCK, coin, plural, screen, stageTitle, star, topbar } from "./ui";
import { darkMode } from "../theme";
import { cardArt } from "./homeArt";

const MODE_NAMES: Record<RankedMode, string> = { moves: "Fewest moves", flips: "Flips only" };
const unit = (mode: RankedMode) => (mode === "flips" ? "flip" : "move");
// A leaderboard's title, over its table: "Flips only · 4 flips"
function boardTitle(board: BoardId) {
  if (board === "overall") return "Top Ranked Players";
  if (board === "bonus") return "Bonus Stars";
  const [m, d] = board.split("-") as [RankedMode, string];
  return `${MODE_NAMES[m]} · ${plural(Number(d), unit(m))}`;
}
// "5 moves", "4 flips" (a difficulty is just its number: no stage names)
const label = (mode: RankedMode, d: number) => plural(d, unit(mode));

export const LEAVE_GAME = "Leave? It counts as a loss.";

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// A stopwatch, for the home screen's card and the lobby
export const STOPWATCH = `<svg class="stopwatch" viewBox="0 0 24 24" aria-hidden="true">` +
  `<circle cx="12" cy="13.5" r="7.5" fill="none" stroke-width="2" /><path d="M12 13.5V9.5M10 3h4M18 7l1.4-1.4" fill="none" stroke-width="2" stroke-linecap="round" /></svg>`;

// The button to Across the Board (the home screen's Ranked row, the lobby's game modes): a trophy
export const TROPHY = `<svg viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4.5a2.5 3 0 0 0 3 4M17 6h2.5a2.5 3 0 0 1-3 4" fill="none" stroke-width="1.8" />` +
  `<path d="M10.5 14h3v3h-3zM8 19.5h8v1.5H8z" /></svg>`;

// The edit button beside the player's name (Welcome <name>): a pencil
const PENCIL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.2L15.6 5.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19z" /><path d="M13.8 7l3.2 3.2" fill="none" /></svg>`;

// The #1 of a leaderboard: a small crown just before the name (in the place's column, so the
// names stay in line)
// The #1's glimmers on its rim: two soft round lights, half the rim apart (ranked.css; runRimGlint)
const RIM_GLINT = `<span class="rim-glint" aria-hidden="true"><i></i><i></i></span>`;

// (the lights run clockwise round the rim at one speed everywhere: rimLights.ts)
function runRimGlint(root: HTMLElement) {
  const glint = root.querySelector<HTMLElement>(".rim-glint");
  if (glint) runRimLights(glint);
}
const CROWN = `<svg class="first-crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>`;

// The button to the leaderboard of the mode and difficulty chosen (the lobby's record): a list
// of high scores, a star on the first row
const HISCORES = `<svg viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M5 2.8l1.1 2.2 2.4.35-1.75 1.7.4 2.4L5 8.3l-2.15 1.15.4-2.4L1.5 5.35l2.4-.35z" />` +
  `<rect x="10" y="4.5" width="12" height="3" rx="1.5" />` +
  `<circle cx="5" cy="13" r="2" /><rect x="10" y="11.5" width="12" height="3" rx="1.5" />` +
  `<circle cx="5" cy="20" r="2" /><rect x="10" y="18.5" width="12" height="3" rx="1.5" /></svg>`;

// --- the lobby -----------------------------------------------------------------------------

let mode: RankedMode | undefined;
let difficulty: number | undefined;

// The looks a name can have (ranked.css): a master's, with every bonus star, and a tester's
// (a master's blue overrules a Flip Hero's gold)
const look = (player: { tester?: boolean; master?: boolean; hero?: boolean }) =>
  [player.master ? "master" : player.hero ? "hero" : "", player.tester ? "tester" : ""].join(" ").trim();

// The how-to popups (How ranked works, your time, your points): in dark mode (theme.ts) dark, as the
// player popups (hiscore-dialog, ranked.css)
const rulesClass = () => `ranked-rules${darkMode() ? " hiscore-dialog" : ""}`;

export function rankedLobby(rerender: () => void) {
  mode ??= lastChoice().mode;
  difficulty ??= lastChoice().difficulty;
  // A difficulty opens with its stage (unlock.ts); the choice falls back to the first open one
  const open = DIFFICULTIES[mode].filter((d) => isDifficultyOpen(mode!, d));
  if (!open.includes(difficulty)) difficulty = open[0] ?? DIFFICULTIES[mode][0];
  const anyOpen = open.length > 0;
  const stats = myStats()[boardId(mode, difficulty)];
  const cutOff = takeCutOff();

  const element = screen("ranked-screen", `
    ${topbar(stageTitle({ symbol: STOPWATCH, name: "Play Ranked" }), "#/", `<button type="button" class="rules-button" aria-label="How ranked works">?</button>`)}
    ${cutOff ? `<p class="ranked-notice">${plural(cutOff, "ranked game")} ended when the app closed: counted as ${cutOff === 1 ? "a loss" : "losses"}.</p>` : ""}
    ${hasJoined() ? `<p class="welcome">Welcome <strong class="${look({ tester: hasReward("tester"), master: hasMastered(), hero: isHero() })}">${escape(playerName())}</strong>
      <button type="button" class="rename" aria-label="Change name">${PENCIL}</button></p>` : ""}
    <section class="ranked-card mode-card">
      <div class="card-art" aria-hidden="true">${cardArt()}</div>
      <h2>Select game mode</h2>
      ${RANKED_MODES.map((m) => `<h3>${MODE_NAMES[m]}</h3>
      <div class="difficulty-picker" role="radiogroup" aria-label="${MODE_NAMES[m]}" data-mode="${m}">
        ${DIFFICULTIES[m].map((d) => isDifficultyOpen(m, d)
          ? `<button type="button" role="radio" data-difficulty="${d}" aria-checked="${m === mode && d === difficulty}">${d}</button>`
          : `<button type="button" class="locked" data-locked="${d}"
              aria-label="${d}, locked: opens with stage ${unlockStage(m, d)?.name}"><span
              class="locked-symbol" aria-hidden="true"><span>${unlockStage(m, d)?.symbol ?? ""}</span></span><span
              class="locked-badge">${LOCK}</span></button>`).join("")}
      </div>`).join("")}
      <a class="leaderboard-button dark-mode-button global-link" href="#/ranked/leaderboard" aria-label="Across the Board">${TROPHY}</a>
    </section>
    <section class="ranked-card record-card">
      <div class="record-text">
      <h2>Your record</h2>
      <dl class="ranked-stats">
        <dt>Solved</dt><dd>${stats ? stats.wins : "–"}</dd>
        <dt class="time-name">Time <button type="button" class="time-help" aria-label="How your time works">?</button></dt><dd class="time-value"><span class="time-now">${formatScore(stats?.score ?? TIME_LIMIT)}</span>${
          stats ? `<span class="best-value">(Your best: ${formatScore(stats.best)})</span>` : ""}</dd>
        <div class="time-row" aria-hidden="true"></div>
        <dt>Position</dt><dd class="ranked-position">${!hasJoined()
          ? `<a href="#/ranked/leaderboard">Join the leaderboards</a>`
          : stats ? "…" : "not ranked"}</dd>
        <dt>Points <button type="button" class="time-help points-help" aria-label="How your points work">?</button></dt><dd class="ranked-points"><span class="points-now">${
          !hasJoined() ? "–" : stats ? "…" : "0"}</span><span class="best-value points-avg" hidden></span></dd>
      </dl>
      </div>
      <a class="leaderboard-button dark-mode-button leaderboards-link" href="#/ranked/leaderboard" aria-label="Leaderboard of ${label(mode, difficulty)}">${HISCORES}</a>
    </section>
    <button type="button" class="primary dark-mode-button play-ranked"${anyOpen ? "" : " disabled"}>${anyOpen ? `Play · ${label(mode, difficulty)}` : "Play"}</button>
    <button type="button" class="ranked-rules-link reset-ranked">Reset progress</button>`);

  welcomeLine(rerender, element);
  element.querySelector(".reset-ranked")!.addEventListener("click", () => confirmReset(rerender));
  // How ranked works: a popup, from the ? in the top bar
  element.querySelector(".rules-button")!.addEventListener("click", () => {
    popup(rulesClass(), `<h2>How ranked works</h2>`, `<ul>
      <li>Solve puzzles quickly on a timer.</li>
      <li>Your <b>time score</b> estimates your average completion time. Your <b>best</b> time score determines your leaderboard position.</li>
      <li>Each <b>game mode</b> has a separate leaderboard.</li>
      <li>Climb every leaderboard through consistent fast play, and gain <b>points</b>.</li>
      <li>The player with the most points is the <b>Best Across the Board</b> - their name appears on the home screen.</li>
      <li>Stuck? Hints start to appear after ${formatTime(HINT_AFTER)}.</li>
      <li>Leaving the game or closing the app results in a penalty.</li>
    </ul>`);
  });
  // Your time: why a 3-second solve doesn't make it 0:03 (beginners wonder). A popup from the ?
  // next to it, with the formula (the rate it ends at; the first games count for more: scoreRate).
  element.querySelector(".time-help")!.addEventListener("click", () => {
    popup(rulesClass(), `<h2>How your time works</h2>`, `
    <ul>
      <li>Your time score measures how fast you solve puzzles.</li>
      <li>It starts at ${formatTime(TIME_LIMIT)}. Each game nudges it a little bit in the right direction (your most recent time).</li>
    </ul>

    <p class="time-formula">time score = ${1 - SCORE_RATE_END} × old time + ${SCORE_RATE_END} × new time</p>
    <ul>
      <li>In your first ${SCORE_RATE_GAMES} games, your score updates faster.</li>
      <li>Your <b>best</b> is the lowest your time score has ever been. The leaderboards rank your best, so a bad game never costs you your place.</li>
    </ul>

    <h3>Why like this?</h3>
    <ul>
      <li>One lucky puzzle won't put you on top, being fast consistently will.</li>
      <li>Recent games matter more than old games. A poor game in the past won't stop you from reaching the top!</li>
    </ul>

    <p class="rules-note">Your time won't match your real speed in the beginning, but it will after about 20-30 games. So give your score some time to settle!</p>
    `);
  });
  // Your points: what some places give (share: of the players, how many are above that place)
  element.querySelector(".points-help")!.addEventListener("click", () => {
    const places: [string, number][] = [
      ["1st place", 0], ["Top 1%", 0.01], ["Top 10%", 0.1], ["Top 50%", 0.5],
      ["Top 90%", 0.9], ["Last place", 1],
    ];
    const players = 1001; // (so each share is a whole place)
    popup(rulesClass(), `<h2>How your points work</h2>`, `
      <ul>
        <li>Points show how impressive your position on a leaderboard is.</li>
        <li>Each leaderboard gives you 0 to 100:</li>
      </ul>

      <table class="points-table">
        <thead><tr><th scope="col">Position</th><th scope="col">Points</th></tr></thead>
        <tbody>${places.map(([name, share]) => `<tr><th scope="row">${name}</th><td>${
          (100 * pointsAt(1 + Math.round(share * (players - 1)), players)).toFixed(1)}</td></tr>`).join("")}</tbody>
      </table>

      <ul>
        <li>Your average points over all leaderboards decides your place <b>Across the Board</b>.</li>
        <li>A leaderboard you're not on counts as 0 points, so play them all!</li>
      </ul>

      <h3>Why like this?</h3>
      <ul>
        <li>Climbing from 2nd to 1st is more impressive than from 1000th to 999th. That's why more points are awarded near the top.</li>
      </ul>`);
  });
  // Each mode has its own row of difficulties: one tap chooses both
  for (const picker of element.querySelectorAll<HTMLElement>(".difficulty-picker")) {
    const m = picker.dataset.mode as RankedMode;
    for (const button of picker.querySelectorAll<HTMLButtonElement>("[data-difficulty]")) {
      button.addEventListener("click", () => {
        mode = m;
        difficulty = Number(button.dataset.difficulty);
        rerender();
      });
    }
    for (const button of picker.querySelectorAll<HTMLButtonElement>("[data-locked]")) {
      button.addEventListener("click", () => showUnlock(m, Number(button.dataset.locked)));
    }
  }
  // Leaderboards: the one of the mode and difficulty chosen here
  element.querySelector(".leaderboards-link")!.addEventListener("click", () => showLeaderboard(boardId(mode!, difficulty!)));
  // The trophy: Across the Board, the leaderboard of all leaderboards
  element.querySelector(".global-link")!.addEventListener("click", () => showLeaderboard("overall"));
  element.querySelector(".play-ranked")!.addEventListener("click", (e) => {
    (e.currentTarget as HTMLButtonElement).disabled = true;
    startGame(mode!, difficulty!);
    go("#/ranked/play");
  });

  // The position on this leaderboard, from the server (a joined player with enough games here)
  // and the points it earns
  const position = element.querySelector<HTMLElement>(".ranked-position")!;
  const points = element.querySelector<HTMLElement>(".points-now")!;
  // Your average points over all leaderboards (what Across the Board ranks), after the points
  if (hasJoined()) {
    const avg = element.querySelector<HTMLElement>(".points-avg")!;
    fetchLeaderboard("overall").then((data) => {
      if (!element.isConnected) return;
      avg.textContent = `(Average: ${formatPoints(data.me?.value ?? 0)})`;
      avg.hidden = false;
    }, () => {});
  }
  if (hasJoined() && stats && anyOpen) {
    const board = boardId(mode, difficulty);
    fetchLeaderboard(board).then(
      (data) => {
        if (!element.isConnected) return;
        position.textContent = data.me ? `#${data.me.rank} of ${data.players}` : "not ranked";
        points.textContent = data.me ? formatPoints(100 * pointsAt(data.me.rank, data.players)) : "0";
      },
      () => {
        if (!element.isConnected) return;
        position.textContent = "offline";
        points.textContent = "–";
      },
    );
  }
  // (once the screen is shown)
  if (rankedLessonDue()) window.setTimeout(() => element.isConnected && lobbyLesson(element), 400);
  return element;
}

// A lost game's solution on the board (rankedPlay, showSolution): a moment's pause first, the
// board back to its start (and time to see it), then a move every SOLUTION_STEP, then a moment
// before the result (ms)
const SOLUTION_PAUSE = 700;
const SOLUTION_RESET = 1100;
const SOLUTION_STEP = 450;
const SOLUTION_END = 900;

// --- the ranked lesson ---------------------------------------------------------------------

// The first time in the lobby (progress.ts, rankedLessonDue; it starts on the home screen), one
// thing at a time, the rest grayed out:
//   1. here: your time, the game modes, then the button to the leaderboard chosen must be tapped;
//   2. that leaderboard (boardLesson), whose button leads back here;
//   3. here: the trophy must be tapped;
//   4. Across the Board (boardLesson): how its score works;
//   5. back here: the question marks of the time and the points, and the lesson is done.
// Where it is (not saved: after closing the app it starts again):
let lessonStep: "lobby" | "board" | "global" | "help" = "lobby";

function lobbyLesson(lobby: HTMLElement) {
  const find = (selector: string) => lobby.querySelector<HTMLElement>(selector)!;
  const explain = (selector: string, heading: string, text: string, then: () => void) =>
    pointAt(find(selector), heading, text, then, true, "Continue");
  const time = () => explain(".time-row", "Beat the clock!", `This is your time score. Solve puzzles quickly and
    it gets smaller. Get it as low as you can.`, modes);
  const modes = () => {
    // (above the numbers, only during this step: an arrow from the easy ones to the hard ones)
    const arrow = document.createElement("p");
    arrow.className = "harder-arrow";
    arrow.textContent = "Increasing difficulty";
    find(".mode-card h2").after(arrow);
    explain(".mode-card", "Select a game", `Choose the type of game you want to play.`, () => {
      arrow.remove();
      board();
    });
  };
  const board = () => {
    lessonStep = "board";
    // (the game mode it is about lit too; the tap leaves this screen, and the light with it)
    find('[data-difficulty][aria-checked="true"]').classList.add("also-lit");
    pointAt(find(".leaderboards-link"), "Climb the leaderboards", `Each game mode has its own leaderboard.
      Tap here to see the leaderboard for the selected game mode (${label(mode!, difficulty!)}).`, () => {}, false);
  };
  // (all three question marks lit: how ranked works, in the top bar, the time's and the points'; the tip under the points' one, or else above the time's, so that it
  // covers neither)
  const help = () => {
    const ofTime = find(".time-help:not(.points-help)");
    const ofPoints = find(".points-help");
    // (the top bar is under the gray-out, with all that is in it: a copy of its button over it, in
    // the same place)
    const ofRanked = find(".rules-button");
    const copy = ofRanked.cloneNode(true) as HTMLElement;
    copy.classList.add("lit-copy", "also-lit");
    copy.setAttribute("aria-hidden", "true");
    ofTime.classList.add("also-lit");
    pointAt(ofPoints, "Want to know more?", "These question marks explain how ranked, your time score and your points work.", () => {
      copy.remove();
      ofTime.classList.remove("also-lit");
      finishRankedLesson();
      lessonStep = "lobby";
    }, true, "Let's play!");
    const place = ofRanked.getBoundingClientRect();
    copy.style.left = `${place.left}px`;
    copy.style.top = `${place.top}px`;
    lobby.append(copy);
    const tip = document.querySelector<HTMLElement>(".lesson-tip")!;
    const below = ofPoints.getBoundingClientRect().bottom + 14;
    const fits = below + tip.offsetHeight + 8 <= window.innerHeight;
    tip.classList.remove("no-arrow");
    tip.classList.toggle("above", !fits);
    tip.style.top = fits ? `${below}px` : "auto";
    tip.style.bottom = fits ? "auto" : `${window.innerHeight - ofTime.getBoundingClientRect().top + 14}px`;
  };
  if (lessonStep === "lobby") time();
  else if (lessonStep === "help") help();
  else if (lessonStep === "board") board();
  else {
    pointAt(find(".global-link"), "One global leaderboard", `There is also one leaderboard for all game modes
      together. Tap the trophy to see it.`, () => {}, false);
  }
}

// The lesson's part on the leaderboards, once the leaderboard is loaded (or couldn't be: offline)
function boardLesson(list: HTMLElement) {
  // (the columns' names and the rows)
  const target = list.querySelector<HTMLElement>(".leaderboard-table") ?? list;
  if (lessonStep === "board") {
    const back = () => {
      lessonStep = "global";
      goUp("#/ranked");
    };
    // (not joined yet: where to, for later; the lesson goes on without)
    const joining = () => pointAt(list.closest(".leaderboard-screen")!.querySelector<HTMLElement>(".join-card")!,
      "Join the leaderboards", "Enter a name for others to see. You don't have to join to be able to play, but your scores won't be visible until you do.",
      back, true, "Continue");
    pointAt(target, `${MODE_NAMES[mode!]}, ${label(mode!, difficulty!)}`,
      "The lowest time score wins.", hasJoined() ? back : joining, true, "Continue");
    return;
  }
  // (the tip a bit below the middle of the screen: ranked.css)
  const leaderboards = list.closest<HTMLElement>(".leaderboard-screen")!;
  leaderboards.classList.add("tip-low");
  pointAt(target, "Across the Board", `Every leaderboard you climb earns <b>points</b>. The player with the
    most points is the best in the world!`, () => {
    leaderboards.classList.remove("tip-low");
    // (the 1st place lit; offline: what there is. With a copy of the home screen's Ranked card, the
    // name of the #1 on it, as there; without a name, no copy)
    const first = target.querySelector<HTMLElement>("li.first");
    const name = knownTopPlayer() ?? first?.querySelector(".name")?.textContent;
    const copy = name ? `<span class="ranked-row ranked-copy"><span class="tier-card ranked-entry">
      <span class="tier-title">${STOPWATCH} Ranked</span>
      <span class="top-player">#1 <span class="top-name">${escape(name)}</span></span></span></span>` : "";
    pointAt(first ?? target, "Become famous!", `${copy}The name of the highest ranked player is displayed on the
      home screen, for every player to see.`, () => {
      lessonStep = "help";
      goUp("#/ranked");
    }, true, "Continue");
  }, false, "Continue");
}

// A locked difficulty's popup: the stage that opens it, and how many stars that stage still needs
function showUnlock(mode: RankedMode, d: number) {
  const stage = unlockStage(mode, d);
  if (!stage) return;
  const left = starsToUnlock(stage);
  popup("unlock-dialog", `<h2>${MODE_NAMES[mode]} · ${label(mode, d)}</h2>`, `
    <p class="hint-dialog-text unlock-stage">${LOCK} Unlock stage ${stage.name} to play this.</p>
    ${left > 0 ? `<p class="hint-dialog-text unlock-left">${plural(left, "more star")} to go ${star(true)}</p>` : ""}`);
}

// --- a game --------------------------------------------------------------------------------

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

// --- the leaderboards ----------------------------------------------------------------------

let shownBoard: BoardId = "overall";
const PAGE = 10; // entries on a page of a leaderboard
// The medals: the 1st, 2nd and 3rd places of a leaderboard (counted on Across the Board)
const MEDALS = ["🥇", "🥈", "🥉"];
const MEDAL_KINDS = ["gold", "silver", "bronze"]; // (the counts' colors)
const PETER_ID = "0000000000000000"; // (the made-up player on every leaderboard: netlify/leaderboard.ts)
const NAME_REFUSED = "That name can't be used on the leaderboards. Please pick another one.";
const NAME_TAKEN = "Someone else has that name. Please pick another one.";
const NAME_OFFLINE = "Couldn't reach the server. Check your connection and try again.";

// A player's medals (a tap on their name on any leaderboard, or their medals): each 1st, 2nd and 3rd
// place, by kind ("4 moves · 2.34s"), and Report for someone else's name. A blue name (master)
// says why, for the leaderboard it was tapped on (board): "Master of Zeta" (the stage that opens
// it), or overall and bonus stars "Flip God" (every bonus star). Someone else's:
// Compare, at the bottom (showCompare).
function showMedals(e: Entry, board: BoardId, refresh: () => void) {
  const others = !e.me && e.id !== PETER_ID;
  const [mode, d] = board.split("-");
  const stage = d === undefined ? undefined : unlockStage(mode as RankedMode, Number(d));
  // (a blue name's why: in the title, right after the name)
  // (a gold name: "Flip Hero", Digamma beaten; else a tester's "Flip Tester", silver: the first of these only)
  const master = e.master
    ? `<span class="master-of">· <span class="master">${stage ? `Master of ${stage.name}` : "Flip God"}</span></span>`
    : e.hero ? `<span class="master-of">· <span class="hero">Flip Hero</span></span>`
    : e.tester ? `<span class="master-of">· <span class="tester-shine">Flip Tester</span></span>` : "";
  // (Report and Compare: side by side at the bottom, someone else's only)
  const dialog = popup("report-dialog medals-dialog hiscore-dialog", `<h2 class="medals-title"><span class="${look(e)}">${escape(e.name)}</span>${master}</h2>`, `
    <div class="medal-list"><p class="ranked-label">Loading…</p></div>
    ${others ? `<div class="dialog-buttons"><button type="button" class="report-name">Report</button>
      <button type="button" class="primary compare">Compare</button></div>` : ""}`);
  const list = dialog.querySelector<HTMLElement>(".medal-list")!;
  // A medal's row: the leaderboard, and the score there, each in its own column ("10 flips | 1m 11s")
  const row = (board: BoardId | "bonus", value: number) => {
    if (board === "bonus") return `<tr><td>Bonus stars</td><td>${plural(value, "star")}</td></tr>`;
    const [mode, d] = board.split("-");
    return `<tr><td>${label(mode as RankedMode, Number(d))}</td><td>${formatScore(value)}</td></tr>`;
  };
  // One table, so the leaderboards and the scores line up across the kinds; each kind under a head
  // ("🥇 Gold")
  const show = (medals: Medals) => {
    const kinds = MEDAL_KINDS.map((kind, i) => {
      // (Bonus stars first, then the leaderboards as the server lists them)
      const won = medals.filter((m) => m.place === i + 1).sort((a, b) => Number(b.board === "bonus") - Number(a.board === "bonus"));
      return won.length ? `<tbody><tr><th colspan="2">${MEDALS[i]} ${kind[0].toUpperCase()}${kind.slice(1)}</th></tr>
        ${won.map((m) => row(m.board, m.value)).join("")}</tbody>` : "";
    }).join("");
    list.innerHTML = kinds ? `<table class="medal-table">${kinds}</table>` : `<p class="ranked-label">No medals right now.</p>`;
  };
  // At once what this device saw last time (if it looked before), then the server's answer
  let info = savedPlayer(e.id);
  if (info) show(info.medals);
  fetchPlayer(e.id).then((answer) => {
    info = answer;
    show(answer.medals);
  }, () => {
    if (!info) list.innerHTML = `<p class="ranked-label">The medals need a connection.</p>`;
  });
  dialog.querySelector(".compare")?.addEventListener("click", () => {
    dialog.close();
    showCompare(e, info, () => showMedals(e, board, refresh));
  });
  dialog.querySelector(".report-name")?.addEventListener("click", () => {
    dialog.close();
    if (isReported(e.id)) confirmReveal(e.id, refresh);
    else confirmReport(e.id, e.name, refresh);
  });
}

// You and another player side by side, like a game's compare-hiscores: three columns, You |
// the leaderboard | them, every leaderboard in the game (the bonus stars under the names), and a gem
// in the middle pointing at whoever is better there (a lower time; more bonus stars; one who isn't
// on it loses). Yours from this device, theirs from the server (info: as shown in their medals
// popup, else fetched here).
// back: their medals popup again (Back, at the bottom)
function showCompare(e: Entry, info: PlayerInfo | null, back: () => void) {
  const name = escape(e.name);
  const dialog = popup("medals-dialog compare-dialog hiscore-dialog", `<h2>Compare players</h2>`, `
    <div class="compare-list"><p class="ranked-label">Loading…</p></div>
    <div class="dialog-buttons"><button type="button" class="compare-back">Back</button></div>`);
  const list = dialog.querySelector<HTMLElement>(".compare-list")!;
  dialog.querySelector(".compare-back")!.addEventListener("click", () => {
    dialog.close();
    back();
  });
  const show = (them: PlayerInfo) => {
    // (a server from before Compare sends no scores: said, not stuck on Loading)
    if (!them.scores) {
      list.innerHTML = `<p class="ranked-label">The server can't compare players yet.</p>`;
      return;
    }
    const me = myInfo();
    // [label, mine, theirs, shown as, lower is better]
    type Stat = [string, number | undefined, number | undefined, (v: number) => string, boolean];
    const stats: Stat[] = [
      ...RANKED_MODES.flatMap((mode) => DIFFICULTIES[mode].map((d): Stat => {
        const id = boardId(mode, d);
        return [label(mode, d), me.scores[id], them.scores[id], formatScore, true];
      })),
    ];
    // (every leaderboard, also the ones neither of you is on: "–" on both sides, no arrow)
    const rows = stats.map(([what, a, b, as, lower]) => {
      // (who is better: 1 you, -1 them, 0 the same or neither there)
      const better = a === undefined && b === undefined ? 0
        : a === undefined ? -1 : b === undefined ? 1 : a === b ? 0 : (a < b) === lower ? 1 : -1;
      return `<tr>
        <td class="mine">${a === undefined ? "–" : as(a)}</td>
        <td class="arrow">${better > 0 ? `<i class="win-gem"></i>` : ""}</td>
        <td class="stat"><span class="gold-shine">${what}</span></td>
        <td class="arrow">${better < 0 ? `<i class="win-gem"></i>` : ""}</td>
        <td class="theirs">${b === undefined ? "–" : as(b)}</td>
      </tr>`;
    }).join("");
    // (the names above, each with their bonus stars under it as on the home screen: a blue star and
    // the count in blue (none: 0); then the table)
    const stars = (v: number | undefined) => `<span class="bonus-value blue-stars">${star(true)}${v ?? 0}</span>`;
    list.innerHTML = `<div class="compare-names">
        <div class="mine"><span class="${look({ tester: hasReward("tester"), master: hasMastered(), hero: isHero() })}">You</span>${stars(me.bonus)}</div>
        <div class="theirs"><span class="${look(e)}">${name}</span>${stars(them.bonus)}</div>
      </div>
      <div class="compare-head"><span>Time</span><span>Game mode</span><span>Time</span></div>
      <table class="compare-table">
        <tbody>${rows}</tbody>
      </table>`;
  };
  if (info) show(info);
  else fetchPlayer(e.id).then(show, () => (list.innerHTML = `<p class="ranked-label">Comparing needs a connection.</p>`));
}

// A tap on someone's name: report it as offensive? (It is hidden for you at once: see reportName.)
function confirmReport(id: string, name: string, done: () => void) {
  const dialog = popup("report-dialog", `<h2>Report this name?</h2>`, `
    <p class="hint-dialog-text">Is “${escape(name)}” offensive? It will be hidden for you right away,
      and for everyone once it has been checked. Tap the hidden name to undo this.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      <button type="button" class="primary report">Report</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".report")!.addEventListener("click", () => {
    dialog.close();
    void reportName(id);
    done();
  });
}

// A tap on a name you hid: show it again, and take the report back? (Not the name itself here.)
function confirmReveal(id: string, done: () => void) {
  const dialog = popup("report-dialog", `<h2>Reveal this name again?</h2>`, `
    <p class="hint-dialog-text">It may be offensive.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">No</button>
      <button type="button" class="primary reveal">Yes</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".reveal")!.addEventListener("click", () => {
    dialog.close();
    void cancelReport(id);
    done();
  });
}

// The leaderboard the leaderboards screen opens on (the lobby: its mode and difficulty; the home
// screen's gold button: Across the Board)
export function showLeaderboard(board: BoardId) {
  shownBoard = board;
}

export function rankedLeaderboard(rerender: () => void) {
  const options = [
    `<option value="overall">Best Across the Board</option>`,
    // (not ranked: the stars earned on the bonus levels; only players with at least one)
    `<option value="bonus">Bonus Stars</option>`,
    ...RANKED_MODES.map((m) => `<optgroup label="${MODE_NAMES[m]}">${DIFFICULTIES[m]
      .map((d) => `<option value="${boardId(m, d)}">${plural(d, unit(m))}</option>`).join("")}</optgroup>`),
  ].join("");
  // (joined: the name is on the Ranked screen, "Welcome <name>"; not yet: how to join, here)
  const element = screen("ranked-screen leaderboard-screen", `
    ${topbar("Leaderboards", previousHash() === "#/" ? "#/" : "#/ranked")}
    ${hasJoined() ? "" : `<section class="ranked-card join-card">
      <h2>Join the leaderboards</h2>
      <p class="join-info">No offensive names: tap a name to report it.</p>
      <form class="join-form"><input name="name" maxlength="${NAME_MAX}" required placeholder="Your name" autocomplete="nickname" />
        <button type="submit" class="primary">Join</button></form>
      <p class="name-error" role="alert" hidden>${NAME_REFUSED}</p>
    </section>`}
    <label class="board-choice">Leaderboard <select>${options}</select></label>
    <div class="leaderboard" aria-live="polite"><p class="ranked-label">Loading…</p></div>
    ${hasJoined() ? `<button type="button" class="ranked-rules-link leave-leaderboards">Leave the leaderboards</button>` : ""}`);

  const select = element.querySelector("select")!;
  select.value = shownBoard;
  const list = element.querySelector<HTMLElement>(".leaderboard")!;
  // The page shown: PAGE entries from place offset + 1 (the top first; "Around me" moves it)
  let offset = 0;
  const show = async () => {
    const board = shownBoard;
    const from = offset;
    // The page as last seen on this device, shown at once (and offline); then the server's
    const saved = savedLeaderboard(board, from);
    const render = (data: Leaderboard, offline = false) => {
      // (a clean list of names and scores: no number of games, which players aren't proud of;
      // that stays on their own record. Across the Board: the names only; Bonus stars: the
      // stars, blue)
      const bonus = board === "bonus";
      // (Across the Board: the medals held, golds, silvers, bronzes, each in a column of its own
      // under its medal in the heading, the number in the medal's color (none: empty), and the
      // points, rounded; they decide the order)
      const overall = board === "overall";
      const medals = (m: Entry["medals"]) => (m ?? [0, 0, 0])
        .map((n, i) => `<span class="medal-count ${MEDAL_KINDS[i]}">${n || ""}</span>`).join("");
      const hasMedals = (e: Entry) => e.id !== PETER_ID && (e.medals ?? []).some((n) => n > 0);
      const value = (e: Entry) => overall
        ? hasMedals(e)
          ? `<button type="button" class="value medals medal-button" data-rank="${e.rank}" aria-label="Medals of ${escape(e.name)}">${medals(e.medals)}<span class="points">${formatPoints(e.value)}</span></button>`
          : `<span class="value medals">${medals(e.medals)}<span class="points">${formatPoints(e.value)}</span></span>`
        : bonus ? `<span class="value bonus-count blue-stars">${star(true)} ${e.value}</span>`
          : `<span class="value">${formatScore(e.value)}</span>`;
      // (the place, with the crown for the 1st; on a leaderboard the first three have their medal
      // right after the name, which a long name doesn't push away. Peter, the made-up player, gets
      // no medal)
      const place = (e: Entry) => `${e.rank}${e.rank === 1 ? CROWN : ""}`;
      const medal = (e: Entry) => !overall && e.rank <= 3 && e.id !== PETER_ID
        ? `<span class="place-medal" aria-label="${MEDAL_KINDS[e.rank - 1]} medal">${MEDALS[e.rank - 1]}</span>` : "";
      // (a name: a button that opens the player's medals, your own too (without Report there);
      // not Peter's, the made-up player with no games; a name you reported is hidden for you)
      const name = (e: Entry) =>
        e.me ? `<button type="button" class="name ${look(e)}" data-id="${e.id}" data-name="${escape(e.name)}">${escape(e.name)}</button>`
          : isReported(e.id) ? `<button type="button" class="name reported" data-id="${e.id}" aria-label="Hidden name: show it again">Hidden name</button>`
            : e.id && (e.games > 0 || bonus) ? `<button type="button" class="name ${look(e)}" data-id="${e.id}" data-name="${escape(e.name)}">${escape(e.name)}</button>`
              : `<span class="name">${escape(e.name)}</span>`;
      const row = (e: Entry) =>
        `<li class="${[e.me ? "me" : "", e.rank === 1 ? "first" : ""].join(" ").trim()}"><span class="rank">${place(e)}</span><span class="name-cell">${name(e)}${medal(e)}</span>` +
        // (the #1: glimmers running round the row's rim, clockwise: ranked.css)
        `${value(e)}${e.rank === 1 ? RIM_GLINT : ""}</li>`;
      if (!data.entries.length) {
        list.innerHTML = `<p class="ranked-label">${bonus ? "No one has bonus stars yet." : "No one is ranked here yet."}</p>`;
        return;
      }
      const first = data.entries[0].rank;
      const last = data.entries[data.entries.length - 1].rank;
      // Your own row: right under the page's rows, a small gap between (above the buttons), when
      // you aren't on the first page (and not on this one:
      // there your row is marked already)
      const mine = data.me
        ? data.me.rank <= PAGE || data.entries.some((e) => e.me) ? ""
          : `<ol class="leaderboard-list mine${bonus ? " bonus-board" : ""}">${row(data.me)}</ol>`
        : hasJoined() ? `<p class="ranked-label my-position">${bonus
          ? "Earn a bonus star to be on this leaderboard." : "You're not on this leaderboard yet."}</p>` : "";
      // (the columns' names above the list, in the rows' own columns)
      const head = `<div class="leaderboard-head" aria-hidden="true"><span>#</span><span>Name</span>${overall
        ? `<span class="medals">${MEDALS.map((m) => `<span class="medal-head">${m}</span>`).join("")}<span class="points">Avg. points</span></span>`
        : `<span>${bonus ? "Stars" : "Time"}</span>`}</div>`;
      list.innerHTML = `<div class="leaderboard-table"><h2 class="leaderboard-title">${boardTitle(board)}</h2>${head}<ol class="leaderboard-list${bonus ? " bonus-board" : ""}">${data.entries.map(row).join("")}</ol></div>
        ${mine}
        <nav class="pager" aria-label="Pages">
          <button type="button" class="page-prev" aria-label="Higher places"${first > 1 ? "" : " disabled"}>‹</button>
          <span class="page-range">${first}–${last} of ${data.players}</span>
          <button type="button" class="page-next" aria-label="Lower places"${last < data.players ? "" : " disabled"}>›</button>
        </nav>
        ${data.me ? `<div class="pager-jumps">
          <button type="button" class="page-top"${first > 1 ? "" : " disabled"}>Top</button>
          <button type="button" class="page-me">Around me</button>
        </div>` : ""}`;
      runRimGlint(list);
      list.querySelector(".page-prev")!.addEventListener("click", () => turnTo(Math.max(0, from - PAGE)));
      list.querySelector(".page-next")!.addEventListener("click", () => turnTo(from + PAGE));
      list.querySelector(".page-top")?.addEventListener("click", () => turnTo(0));
      // Around me: the page your place is on, as paging there would show it (place 103: 101–110)
      list.querySelector(".page-me")?.addEventListener("click", () => turnTo(Math.floor((data.me!.rank - 1) / PAGE) * PAGE));
      // (on every leaderboard: a name, and on Across the Board the medals too, open the player's
      // medals, with Report there; a name you hid: show it again)
      const shown = [...data.entries, ...(data.me ? [data.me] : [])];
      for (const button of list.querySelectorAll<HTMLButtonElement>("button.medal-button")) {
        button.addEventListener("click", () => showMedals(shown.find((e) => e.rank === Number(button.dataset.rank))!, board, () => void show()));
      }
      for (const button of list.querySelectorAll<HTMLButtonElement>("button.name")) {
        button.addEventListener("click", () => {
          const id = button.dataset.id!;
          if (isReported(id)) confirmReveal(id, () => void show());
          else showMedals(shown.find((e) => e.id === id)!, board, () => void show());
        });
      }
      // When the server last worked the leaderboards out (in the phone's own time; another day: with
      // the date), and offline, that this is the page as last seen
      if (data.updated) {
        const at = new Date(data.updated);
        const time = at.toDateString() === new Date().toDateString()
          ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          : at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        list.insertAdjacentHTML("beforeend", `<p class="ranked-label leaderboard-updated">${offline ? "Offline · " : ""}Last updated ${time}</p>`);
      }
    };
    if (saved) render(saved);
    else list.innerHTML = `<p class="ranked-label">Loading…</p>`;
    try {
      const data = await fetchLeaderboard(board, { offset: from, limit: PAGE });
      if (shownBoard !== board || offset !== from || !element.isConnected) return;
      render(data);
    } catch {
      if (shownBoard !== board || offset !== from || !element.isConnected) return;
      if (saved) render(saved, true);
      else list.innerHTML = `<p class="ranked-label">The leaderboards need a connection. Your games are kept and sent later.</p>`;
    }
  };
  const turnTo = (to: number) => {
    offset = to;
    void show();
  };
  select.addEventListener("change", () => {
    shownBoard = select.value as BoardId;
    turnTo(0);
  });

  // Joining: the name is asked of the server first (each name only once: claimName)
  element.querySelector(".join-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const name = (new FormData(form).get("name") as string).trim();
    if (!name) return;
    const error = element.querySelector<HTMLElement>(".name-error")!;
    const fail = (text: string) => {
      error.textContent = text;
      error.hidden = false;
    };
    if (isOffensive(name)) return fail(NAME_REFUSED);
    const button = form.querySelector<HTMLButtonElement>("button")!;
    button.disabled = true;
    try {
      const answer = await claimName(name);
      if (answer !== "ok") return fail(answer === "taken" ? NAME_TAKEN : NAME_REFUSED);
      rerender();
    } catch {
      fail(NAME_OFFLINE);
    } finally {
      button.disabled = false;
    }
  });
  element.querySelector(".leave-leaderboards")?.addEventListener("click", () => confirmLeave(rerender));
  // The ranked lesson, when it led here (not when the player came by the home screen's trophy)
  const lesson = rankedLessonDue() &&
    (lessonStep === "global" ? shownBoard === "overall" : lessonStep === "board" && shownBoard !== "overall" && shownBoard !== "bonus");
  select.disabled = lesson; // (it is about this leaderboard)
  void show().then(() => {
    if (lesson && element.isConnected) boardLesson(list);
  });
  return element;
}

// Leave the leaderboards: your name and games deleted from the server (they stay in your own
// record on this device). You can join again later, as a new player.
function confirmLeave(rerender: () => void) {
  const dialog = popup("leave-dialog", `<h2>Leave the leaderboards?</h2>`, `
    <p class="hint-dialog-text">Your name and ranked games are deleted from the game's server, and
      you are taken off every leaderboard. Your own record stays on this device. You can join again
      later, as a new player.</p>
    <p class="name-error" role="alert" hidden>Couldn't reach the server. Check your connection and try again.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      <button type="button" class="primary leave">Delete and leave</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  const button = dialog.querySelector<HTMLButtonElement>(".leave")!;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await leaveLeaderboards();
      dialog.close();
      rerender();
    } catch {
      dialog.querySelector<HTMLElement>(".name-error")!.hidden = false;
      button.disabled = false;
    }
  });
}

// Reset progress: every ranked game deleted, here and on the server (online.ts, resetRanked). Only
// after typing "reset", as there is no way back.
function confirmReset(rerender: () => void) {
  const dialog = popup("leave-dialog reset-dialog", `<h2>Reset your ranked progress?</h2>`, `
    <p class="hint-dialog-text"><strong class="warning">Warning:</strong> this deletes all your ranked games, for every game mode, also from the
      leaderboards. Every time score goes back to ${formatTime(TIME_LIMIT)}. This cannot be undone.</p>
    <form>
      <label><span>Type <strong>reset</strong> to confirm</span>
        <input type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" /></label>
      <p class="name-error" role="alert" hidden>Couldn't reach the server. Check your connection and try again.</p>
      <div class="dialog-buttons">
        <button type="button" class="cancel">Cancel</button>
        <button type="submit" class="primary" disabled>Reset</button>
      </div>
    </form>`);
  const input = dialog.querySelector("input")!;
  const button = dialog.querySelector<HTMLButtonElement>("[type=submit]")!;
  const confirmed = () => input.value.trim().toLowerCase() === "reset";
  input.addEventListener("input", () => (button.disabled = !confirmed()));
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector("form")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!confirmed()) return;
    button.disabled = true;
    try {
      await resetRanked();
      dialog.close();
      rerender();
    } catch {
      dialog.querySelector<HTMLElement>(".name-error")!.hidden = false;
      button.disabled = false;
    }
  });
}

// "Welcome <name> ✎" (the pencil: change the name), on the Ranked screen for a player who joined the leaderboards
function welcomeLine(rerender: () => void, element: HTMLElement) {
  element.querySelector(".rename")?.addEventListener("click", () => openRename(rerender));
}

// A new name: costs RENAME_COST coins (joining is free), only one no one else has. The server is
// asked first (claimName); the coins are taken once it said yes.
function openRename(rerender: () => void) {
  const enough = coins() >= RENAME_COST;
  const dialog = popup("leave-dialog rename-dialog", `<h2>Change your name</h2>`, `
    <p class="hint-dialog-text">A new name costs ${coin()} ${RENAME_COST}.${enough ? "" : ` You have ${coin()} ${coins()}.`}</p>
    <form class="join-form rename-form"><input name="name" maxlength="${NAME_MAX}" required value="${escape(playerName())}" autocomplete="nickname" /></form>
    <p class="name-error" role="alert" hidden></p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      ${enough ? `<button type="button" class="primary change">Change · ${coin()} ${RENAME_COST}</button>`
        : `<button type="button" class="primary get-coins">Get coins</button>`}
    </div>`);
  const input = dialog.querySelector<HTMLInputElement>("input")!;
  const error = dialog.querySelector<HTMLElement>(".name-error")!;
  const fail = (text: string) => {
    error.textContent = text;
    error.hidden = false;
  };
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".get-coins")?.addEventListener("click", () => {
    dialog.close();
    openTopUp(rerender);
  });
  const button = dialog.querySelector<HTMLButtonElement>(".change");
  const change = async () => {
    const name = input.value.trim();
    if (!name || !button || button.disabled) return;
    if (name === playerName()) return dialog.close(); // (nothing changed: free)
    if (isOffensive(name)) return fail(NAME_REFUSED);
    button.disabled = true;
    try {
      const answer = await claimName(name);
      if (answer !== "ok") return fail(answer === "taken" ? NAME_TAKEN : NAME_REFUSED);
      spend(RENAME_COST);
      dialog.close();
      rerender();
    } catch {
      fail(NAME_OFFLINE);
    } finally {
      button.disabled = false;
    }
  };
  button?.addEventListener("click", () => void change());
  dialog.querySelector("form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    void change();
  });
}
