// The ranked lobby (#/ranked): pick a game mode and a difficulty (a locked one: what opens it),
// your record on that leaderboard (time score, position, points), the how-to popups, and Play.
import { go } from "../../nav";
import { DIFFICULTIES, RANKED_MODES, type RankedMode } from "../../ranked/puzzles";
import { hasJoined, lastChoice, myStats, playerName, startGame, takeCutOff } from "../../ranked/ranked";
import { fetchLeaderboard } from "../../ranked/online";
import { HINT_AFTER, pointsAt, SCORE_RATE_END, SCORE_RATE_GAMES, TIME_LIMIT, boardId, formatPoints, formatScore, formatTime } from "../../ranked/rules";
import { isDifficultyOpen, unlockStage } from "../../ranked/unlock";
import { popup } from "../codex";
import { rankedLessonDue, starsToUnlock } from "../../progress";
import { LOCK, plural, screen, stageTitle, star, topbar } from "../ui";
import { cardArt } from "../homeArt";
import { lobbyLesson } from "./lesson";
import { showLeaderboard } from "./leaderboard";
import { confirmReset, openRename } from "./dialogs";
import { MODE_NAMES, label, choice, escape, myLook, rulesClass, STOPWATCH, TROPHY } from "./shared";

// The edit button beside the player's name (Welcome <name>): a pencil
const PENCIL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.2L15.6 5.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19z" /><path d="M13.8 7l3.2 3.2" fill="none" /></svg>`;

// The button to the leaderboard of the mode and difficulty chosen (the lobby's record): a list
// of high scores, a star on the first row
const HISCORES = `<svg viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M5 2.8l1.1 2.2 2.4.35-1.75 1.7.4 2.4L5 8.3l-2.15 1.15.4-2.4L1.5 5.35l2.4-.35z" />` +
  `<rect x="10" y="4.5" width="12" height="3" rx="1.5" />` +
  `<circle cx="5" cy="13" r="2" /><rect x="10" y="11.5" width="12" height="3" rx="1.5" />` +
  `<circle cx="5" cy="20" r="2" /><rect x="10" y="18.5" width="12" height="3" rx="1.5" /></svg>`;

export function rankedLobby(rerender: () => void) {
  const mode = (choice.mode ??= lastChoice().mode);
  choice.difficulty ??= lastChoice().difficulty;
  // A difficulty opens with its stage (unlock.ts); the choice falls back to the first open one
  const open = DIFFICULTIES[mode].filter((d) => isDifficultyOpen(mode, d));
  if (!open.includes(choice.difficulty)) choice.difficulty = open[0] ?? DIFFICULTIES[mode][0];
  const difficulty = choice.difficulty;
  const anyOpen = open.length > 0;
  const stats = myStats()[boardId(mode, difficulty)];
  const cutOff = takeCutOff();

  const element = screen("ranked-screen", `
    ${topbar(stageTitle({ symbol: STOPWATCH, name: "Play Ranked" }), "#/", `<button type="button" class="rules-button" aria-label="How ranked works">?</button>`)}
    ${cutOff ? `<p class="ranked-notice">${plural(cutOff, "ranked game")} ended when the app closed: counted as ${cutOff === 1 ? "a loss" : "losses"}.</p>` : ""}
    ${hasJoined() ? `<p class="welcome">Welcome <strong class="${myLook()}">${escape(playerName())}</strong>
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

  // (the pencil after "Welcome <name>": change the name)
  element.querySelector(".rename")?.addEventListener("click", () => openRename(rerender));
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
        choice.mode = m;
        choice.difficulty = Number(button.dataset.difficulty);
        rerender();
      });
    }
    for (const button of picker.querySelectorAll<HTMLButtonElement>("[data-locked]")) {
      button.addEventListener("click", () => showUnlock(m, Number(button.dataset.locked)));
    }
  }
  // Leaderboards: the one of the mode and difficulty chosen here
  element.querySelector(".leaderboards-link")!.addEventListener("click", () => showLeaderboard(boardId(mode, difficulty)));
  // The trophy: Across the Board, the leaderboard of all leaderboards
  element.querySelector(".global-link")!.addEventListener("click", () => showLeaderboard("overall"));
  element.querySelector(".play-ranked")!.addEventListener("click", (e) => {
    (e.currentTarget as HTMLButtonElement).disabled = true;
    startGame(mode, difficulty);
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

// A locked difficulty's popup: the stage that opens it, and how many stars that stage still needs
function showUnlock(mode: RankedMode, d: number) {
  const stage = unlockStage(mode, d);
  if (!stage) return;
  const left = starsToUnlock(stage);
  popup("unlock-dialog", `<h2>${MODE_NAMES[mode]} · ${label(mode, d)}</h2>`, `
    <p class="hint-dialog-text unlock-stage">${LOCK} Unlock stage ${stage.name} to play this.</p>
    ${left > 0 ? `<p class="hint-dialog-text unlock-left">${plural(left, "more star")} to go ${star(true)}</p>` : ""}`);
}
