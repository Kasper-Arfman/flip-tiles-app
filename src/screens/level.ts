// A level: its three goals, the board, hints, a replay of the best solve, and when it is solved,
// the level's stars.
//
// The board is the flip tiles widget (src/game). After every move it sends a "flip-tiles-change"
// event with the moves on the board; making a move twice cancels it, so these are the moves that
// count. From them this screen shows the progress on each goal, the forces left, dims the goals this attempt can no longer reach,
// and when the board is solved, works out the stars:
//   1. solved
//   2. only flips, and exactly minFlips of them (fewer is impossible)
//   3. exactly minMoves moves (fewer is impossible)
//
// Hints: the goals "N moves" and "N flips" are buttons. Tapping one shows the hints bought
// for it on the board (a hollow diamond, gold = flip that tile, red = force it); each hint costs a coin and
// shows one more move of a solution for that goal. The order of moves doesn't matter, so the
// marks stay right whatever moves have been made already.
//
// Replay: every solve is recorded (see progress.ts); Replay opens a popup to step through them
// (replayDialog.ts).
import { createFlipTiles } from "../game/createFlipTiles";
import type { FlipTilesChange, FlipTilesControls } from "../game/FlipTilesElement";
import { TIERS, findTier, levelName, nextLevel, type Level } from "../levels/levels";
import { currentRoute, go } from "../nav";
import { sound } from "../sound";
import {
  ALL_STARS, HINT_COST, STAR_FLIPS, STAR_MOVES, STAR_SOLVED, award, buyHint, codexOpen, coins, countStars,
  finishTutorial, hasRecordedSolves, hintLessonDue, hintNudgeDue, hintsBought, isLevelOpen, isTierComplete, markHintNudged, nextLesson, recordSolve,
  solutionFor, starsOf, tutorialStep, type HintGoal,
} from "../progress";
import { onlyButtonsClose, openCodex, placeTip, pointAt, popup } from "./codex";
import { HAND, PRACTICE_GOALS, practise, tell } from "./practice";
import { RIM_LIGHTS, runRimLights } from "./rimLights";
import { showBonusTabOf } from "./tier";

// The tutorial's hold step (1.2): a dark overlay over the screen with a hole, the tile to hold with
// the hand and its words under it; taps go through it.
function spotlightHold(screenEl: HTMLElement, tile: HTMLElement | null): Element | undefined {
  if (!tile) return undefined;
  // (the tile to hold: a large circle, centered on the tile, the hand and its words)
  const circle = (r: DOMRect) =>
    `<circle cx="${r.left + r.width / 2}" cy="${r.top + r.height / 2}" r="${1.5 * (Math.max(r.width, r.height) / 2 + 6)}" fill="black" />`;
  const union = (a: DOMRect, b: DOMRect) => {
    const left = Math.min(a.left, b.left), top = Math.min(a.top, b.top);
    return new DOMRect(left, top, Math.max(a.right, b.right) - left, Math.max(a.bottom, b.bottom) - top);
  };
  // (the tile, with the hand and its words under it)
  const guide = screenEl.querySelector<HTMLElement>(".touch-guide");
  const around = [...(guide?.querySelectorAll<HTMLElement>(".touch-finger, .touch-text") ?? [])]
    .reduce((box, el) => union(box, el.getBoundingClientRect()), tile.getBoundingClientRect());
  return overlayWithHoles(screenEl, circle(around));
}

// The overlay itself, with its holes: black shapes, in the screen's pixels
function overlayWithHoles(screenEl: HTMLElement, holes: string): Element {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "hold-spotlight");
  svg.innerHTML = `<defs><mask id="hold-holes">
      <rect width="100%" height="100%" fill="white" />
      ${holes}
    </mask></defs>
    <rect class="spotlight-overlay" width="100%" height="100%" mask="url(#hold-holes)" />`;
  screenEl.append(svg);
  return svg;
}

// The hint lesson (showHint, toggleHint): all dark but a circle around the hint's diamond, and the
// star to tap, if any (with room for its pulsing ring)
const HOME_SHOWN_MS = 800; // the home screen at the tutorial's end, before Gamma opens
const HINT_SHOWN_MS = 2000; // "There is your hint!", before the lesson goes on by itself
const HIDDEN_SHOWN_MS = 1500; // "Hidden!" before "Reveal hints", and "Hints visible!" before the diamond
function spotlightHint(screenEl: HTMLElement, tile: HTMLElement, goal?: HTMLElement): Element {
  const g = goal?.getBoundingClientRect();
  const t = tile.getBoundingClientRect();
  return overlayWithHoles(screenEl, `
    ${g ? `<rect x="${g.left - 8}" y="${g.top - 8}" width="${g.width + 16}" height="${g.height + 16}" rx="16" fill="black" />` : ""}
    <circle cx="${t.left + t.width / 2}" cy="${t.top + t.height / 2}" r="${0.6 * t.width}" fill="black" />`);
}

// How long a player may struggle with a level never solved before a popup suggests a hint (at
// most once a day)
const HINT_NUDGE_MS = 120_000;
import { confirmFlips, warnsAboutFlips } from "./flipsWarning";
import { openReplays } from "./replayDialog";
import { BULB, bigStarGold, bigStarSocket, coin, notice, plural, screen, star, topbar } from "./ui";
import { adsAvailable, watchAd } from "../ads";
import { adOffer } from "../adRewards";

// The result's animation (stars and buttons over the solved board): its timing, in seconds, all
// here to tweak. It starts together with the board's Solved! (the widget says when that is: a
// little before its wave of light is through, STAMP_SHARE in src/game/FlipTilesElement.ts), and
// the times count from then. The CSS (styles/components/result.css) takes them from here.
const RESULT_TIMING = {
  firstStar: 0, // the first star starts to drop
  betweenStars: 0.45, // each next star drops this much later
  starDrop: 0.55, // one star's drop: from big above the board to settled in its socket
  finalePause: 0, // three stars: the finale (glow, jump, "Three stars!") this long after the last star settled
};
// (a star touches its socket 55% into its drop, as in the star-land keyframes: the ring, the
// sparks and the ding come then)
const TOUCHDOWN = 0.55;

export function levelScreen(level: Level) {
  showBonusTabOf(level); // (back on its stage's screen: the bonus tab of this level)
  const next = nextLevel(level);
  const tierHash = `#/tier/${level.tier}`;
  const nextIsOpen = () => next !== undefined && isLevelOpen(findTier(level.tier)!, next);
  const earnedBefore = (bit: number) => (starsOf(level) & bit) !== 0;
  // The flips goal by what it asks (its count follows in its "(0/2)"). Before: "2 flips":
  //   flips: plural(level.minFlips, "flip"),
  const goalNames: Record<HintGoal, string> = {
    flips: "Flips-only", moves: plural(level.minMoves, "move"),
  };
  // A step of the tutorial (a new player's first levels, Alpha and Beta), where the only way on is Continue
  // (no back arrow, hints or Retry). Alpha 1 and 2: a finger shows the one move to make, a tap and a
  // hold. Beta: the first puzzles of their own, with a safety net (practice.ts). Nothing on
  // the screen but the board and what to do (tutorial.css; from the hold step on: the forces too): no name,
  // coins, goals or stars. The stars are earned all the same, and show from Gamma 1 on
  const tutorial = tutorialStep() === level;
  // The tutorial's last step, Gamma 1: a level like any other, but there is no way back, and a popup
  // first explains the three stars (explainStars). It is solved twice: with 3 forces (the hand
  // shows each), then, the board set again, with 3 flips (with Beta's safety net)
  const starLesson = tutorial && level.tier === TIERS[2].id;
  const forcing = starLesson && !(starsOf(level) & STAR_MOVES);
  const flipping = starLesson && !forcing;
  // The very last step: Alpha 2 once more, to buy a hint (below: the hints)
  const hintLesson = tutorial && hintLessonDue();
  const guided = tutorial && !starLesson && !hintLesson;
  const practising = guided && level.tier !== TIERS[0].id;
  const holding = guided && !practising && level.number === 2;
  // A bonus level: its stars are blue (blue-stars, in icons.css), the big ones of the result too
  const bonusLevel = findTier(level.tier)?.main !== undefined;

  const element = screen(`level-screen${guided ? " guided" : ""}${practising ? " practising" : holding ? " holding" : starLesson ? " star-lesson" : hintLesson ? " hint-lesson" : ""}${bonusLevel ? " blue-stars" : ""}`, `
    ${topbar(levelName(level), tutorial ? undefined : tierHash, `${coin()} <span class="coin-count">${coins()}</span>`)}
    <div class="hint-bar"${tutorial && !hintLesson ? " hidden" : ""}>
      <button type="button" class="replay" hidden>▶ Replay</button>
      <button type="button" class="open-codex"${codexOpen() ? "" : " hidden"}>${BULB} Codex</button>
      <button type="button" class="buy-hint">Hint · ${coin()} ${HINT_COST}</button>
      <button type="button" class="ad-hint primary" hidden>▶ Free hint <small class="ad-left"></small></button>
    </div>
    <ol class="goals">
      <li class="goal" data-star="${STAR_SOLVED}">${RIM_LIGHTS}${star(earnedBefore(STAR_SOLVED))}<span>Solve it</span></li>
      <li><button type="button" class="goal" data-star="${STAR_MOVES}" data-goal="moves" aria-pressed="false">
        ${RIM_LIGHTS}${star(earnedBefore(STAR_MOVES))}<span>${goalNames.moves}</span><small class="goal-progress">(0/${level.minMoves})</small></button></li>
      <li><button type="button" class="goal${level.expertFlips ? " expert" : ""}" data-star="${STAR_FLIPS}"
        data-goal="flips" aria-pressed="false"${level.expertFlips ? ` aria-description="Expert: far harder than the rest of this stage"` : ""}>
        ${RIM_LIGHTS}${level.expertFlips ? `<span class="expert-badge">Expert</span>` : ""}
        ${star(earnedBefore(STAR_FLIPS))}<span>${goalNames.flips}</span><small class="goal-progress">(0/${level.minFlips})</small></button></li>
    </ol>
    <p class="available-forces" role="img">Available forces:
      ${level.maxForces > 0 && !flipping
        ? `<span class="force-slots">${Array.from({ length: level.maxForces }, () => `<i class="force-slot filled"></i>`).join("")}</span>`
        : "none"}</p>
    <div class="board-slot">
      ${guided && !practising && !holding ? `<p class="practice-text">Welcome to Flip Tiles. Let's flip your first tile.</p>` : ""}
      ${holding ? `<p class="practice-text">A tile can either be <strong>flipped</strong> or <strong>forced</strong>.</p>` : ""}
      ${forcing ? `<p class="practice-text" hidden>Solve it with ${level.maxForces} forces. Tap and hold!</p>` : ""}
      ${flipping ? `<p class="practice-text">To earn the last star, solve it using only flips.</p>` : ""}
      ${practising ? `<p class="practice-text">${PRACTICE_GOALS[level.number - 1]} <span class="flips-made">Flips <span class="count">0/${level.minFlips}</span></span></p>` : ""}
    </div>
    <div class="result" hidden aria-live="polite">
      <div class="result-stars" role="img"></div>
      <p class="result-title"></p>
      <div class="result-bottom">
        <div class="result-buttons">
          <button type="button" class="again${forcing ? " to-tap" : ""}"${tutorial && !forcing ? " hidden" : ""}>Retry</button>
          <button type="button" class="next-level"${forcing ? " disabled" : ""}>Next level</button>
        </div>
      </div>
    </div>`);

  const widget = createFlipTiles({
    solver: false,
    newGame: false,
    start: level.board,
    maxMoves: 50, // every tile flipped and forced once: no real limit
    allowForce: level.maxForces > 0 && !flipping,
    maxForces: flipping ? 0 : level.maxForces,
  }) as HTMLElement & FlipTilesControls;
  element.querySelector(".board-slot")!.append(widget);

  // The forces left work like the hearts of a game: all full at the start, one empties per force
  // used, and they shake when the player tries to force with none left
  const forceRow = element.querySelector<HTMLElement>(".available-forces")!;
  const forceSlots = [...forceRow.querySelectorAll<HTMLElement>(".force-slot")];
  widget.addEventListener("flip-tiles-no-forces-left", () => {
    forceRow.classList.remove("denied");
    void forceRow.offsetWidth; // (restart the shake, also when it is still running)
    forceRow.classList.add("denied");
  });

  // The result: a layer of decorations over the solved board, so it goes inside the board
  const result = element.querySelector<HTMLElement>(".result")!;
  widget.querySelector(".board")!.append(result);

  // The tutorial's finger, over the tile to press: tapping (1.1), or tapping and holding (1.2),
  // with what it does written under it. Only that move on that tile works, so the step is always
  // solved (see canPress below).
  let finger: HTMLElement | undefined;
  let hintedTile: number | undefined; // (Alpha 2's hint: the tile it marks, the only one to press then)
  let taskShown = !forcing; // (Gamma 1: the hand and the bubble wait for the popup, showTask)
  let spotlight: Element | undefined; // (the hold step's dark overlay)
  let tutorialMove: { tile: number; force: boolean } | undefined;
  if ((guided && !practising) || forcing) {
    const bits = level.board.replace(/\s/g, "");
    const hold = holding || forcing;
    const target = forcing ? level.solutionMoves.forces[0]
      : holding ? [...bits].findIndex((b) => bits.split(b).length === 2) : 12; // the odd one / the middle
    finger = document.createElement("div");
    finger.className = `touch-guide ${hold ? "hold" : "tap"}`;
    finger.setAttribute("aria-hidden", "true");
    finger.hidden = !taskShown;
    finger.style.setProperty("--x", `${((target % 5) + 0.5) * 20}%`);
    finger.style.setProperty("--y", `${(Math.floor(target / 5) + 0.5) * 20}%`);
    // (a tap: a ripple; a hold: a hollow ring that a growing disc fills, like a loading circle)
    const press = hold
      ? `<span class="hold-track"><span class="hold-fill"></span></span>`
      : `<span class="touch-ring"></span>`;
    finger.innerHTML = `${press}${HAND}${
      forcing ? "" : `<span class="touch-text">${holding ? "Tap and hold to force" : "Tap to flip"}</span>`}`;
    widget.querySelector(".board")!.append(finger);
    // 1.1: only a flip (a tap or a click) on the middle; 1.2: only a force (a hold, or a right
    // click) on the odd tile
    tutorialMove = { tile: target, force: hold };
    // 1.2: the screen dark but for the tile to hold (with the hand and its words under it)
    // (spotlightHold)
    if (holding) window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (element.isConnected) spotlight = spotlightHold(element, widget.querySelector<HTMLElement>(`.tile[data-tile="${target}"]`));
    }));
  }
  // The player's presses on the tiles: none once the board is solved (the result is on it; Retry,
  // or < to take the last move back, opens it again), and in the tutorial only its one move
  // (Alpha), or none while a wrong flip is taken back (Beta)
  const mayPractise = practising ? practise(element, widget, level)
    : flipping ? practise(element, widget, level, "Look at the corner: flip the three tiles nearest to it.")
    : undefined;
  widget.canPress = (tile, force) =>
    !element.classList.contains("level-complete") &&
    (!hintLesson || (tile === hintedTile && !force)) &&
    (!mayPractise || mayPractise()) &&
    (!tutorialMove || (tile === tutorialMove.tile && force === tutorialMove.force));
  let resultTimer: number | undefined;
  // (the goals' stars, gold with their trim: the ones of `stars`; a star just won turns gold as its
  // big star lands in the result, starTimers)
  let starTimers: number[] = [];
  const showGoalStars = (stars: number) => {
    for (const goal of goals) {
      goal.querySelector(".star")!.classList.toggle("earned", (stars & Number(goal.dataset.star)) !== 0);
    }
  };
  const hideResult = () => {
    clearTimeout(resultTimer);
    // (a star still to land: gold at once)
    if (starTimers.length) showGoalStars(starsOf(level));
    starTimers.forEach(clearTimeout);
    starTimers = [];
    result.hidden = true;
  };
  const goals = [...element.querySelectorAll<HTMLElement>(".goal")];
  // (the lights on a goal's gold trim, shown once its star is earned: level.css)
  for (const goal of goals) runRimLights(goal.querySelector<HTMLElement>(".rim-lights")!);
  const progressMoves = element.querySelector<HTMLElement>('[data-goal="moves"] .goal-progress')!;
  const progressFlips = element.querySelector<HTMLElement>('[data-goal="flips"] .goal-progress')!;
  const practiceCount = element.querySelector<HTMLElement>(".practice-text .count"); // (Beta, guided)
  const goalButtons = [...element.querySelectorAll<HTMLButtonElement>("button.goal")];
  const buyButton = element.querySelector<HTMLButtonElement>(".buy-hint")!;
  const adButton = element.querySelector<HTMLButtonElement>(".ad-hint")!;
  const adLeft = adButton.querySelector<HTMLElement>(".ad-left")!;
  const replayButton = element.querySelector<HTMLButtonElement>(".replay")!;
  const coinCount = element.querySelector<HTMLElement>(".coin-count")!;

  let nudgeTimer = 0; // (the popup suggesting a hint: see "stuck?" below)

  // --- hints ---------------------------------------------------------------------------------
  let hintGoal: HintGoal | null = null; // the goal whose hints are shown

  // A goal whose star is earned sells no more hints (its hints bought before still show)
  const starEarned = (goal: HintGoal) => (starsOf(level) & (goal === "flips" ? STAR_FLIPS : STAR_MOVES)) !== 0;
  const hintsLeft = (goal: HintGoal) => (starEarned(goal) ? 0 : solutionFor(level, goal).length - hintsBought(level, goal));

  const showHints = () => {
    goalButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.goal === hintGoal)));
    coinCount.textContent = String(coins());
    const left = hintGoal ? hintsLeft(hintGoal) : hintsLeft("flips") + hintsLeft("moves");
    // Not enough coins for a hint (and hints left to give): a short video pays for one (ads.ts), at
    // once (no waiting for the next video), as long as today's limit isn't reached
    // (today's videos all watched: it stays, greyed out, "No more ads today")
    const offer = adOffer(true);
    adButton.hidden = tutorial || left === 0 || coins() >= HINT_COST || !adsAvailable();
    if (!adButton.classList.contains("busy")) adButton.disabled = !offer.canWatch;
    adLeft.textContent = offer.canWatch ? `Watch an ad · ${offer.todayLeft} left today` : "No more ads today";
    // (the free hint takes the paid Hint button's place: not enough coins for that one anyway)
    buyButton.hidden = !adButton.hidden;
    if (!hintGoal) {
      widget.setMarks([]);
      // Always ready to sell a hint (it asks which one), unless there are none left to sell
      buyButton.disabled = coins() < HINT_COST || left === 0;
      return;
    }
    const solution = solutionFor(level, hintGoal);
    const shown = hintsBought(level, hintGoal);
    widget.setMarks(solution.slice(0, shown));
    buyButton.disabled = left === 0 || coins() < HINT_COST;
  };

  // Buy one more hint for a goal, and show that goal's hints
  const getHint = (goal: HintGoal) => {
    hintGoal = goal;
    buyHint(level, goal, hintLesson); // (the tutorial's is free)
    showHints();
  };

  for (const button of goalButtons) {
    button.addEventListener("click", () => {
      const goal = button.dataset.goal as HintGoal;
      hintGoal = hintGoal === goal ? null : goal; // tap again to hide
      showHints();
    });
  }
  buyButton.addEventListener("click", () => {
    if (hintGoal) getHint(hintGoal);
    else chooseHint(); // no goal picked yet: ask which hint
  });
  // A free hint: a short video pays its coins (AD_REWARD, more than HINT_COST), then the hint is
  // bought from them as usual, and the rest is the player's ("A hint, and 5 coins!"); with no goal
  // picked yet, the coins, and the popup that asks which hint
  adButton.addEventListener("click", () => {
    adButton.disabled = true;
    adButton.classList.add("busy");
    void watchAd(true).then((result) => {
      adButton.classList.remove("busy");
      adButton.disabled = false;
      if (result.outcome === "unavailable") alert(result.message);
      if (result.outcome === "rewarded") {
        if (coins() >= HINT_COST && hintGoal) {
          getHint(hintGoal);
          const kept = result.coins - HINT_COST;
          notice(kept > 0 ? `A hint, and ${kept} coins!` : "A hint!");
        } else {
          notice(`+${result.coins} coins!`);
          if (coins() >= HINT_COST) chooseHint();
        }
      }
      showHints();
    });
  });

  // A popup to pick which hint to buy, when no goal is picked yet
  const chooseHint = () => {
    const option = (goal: HintGoal) => {
      const total = solutionFor(level, goal).length;
      const shown = hintsBought(level, goal);
      // (a star already earned: nothing left to help with)
      const note = starEarned(goal) ? "★ Star earned" : shown >= total ? "all hints shown" : `${shown} of ${total} hints shown`;
      return `<button type="button" class="hint-option" data-goal="${goal}" ${hintsLeft(goal) === 0 ? "disabled" : ""}>
        <strong>${goalNames[goal]}</strong>
        <span>${note}</span></button>`;
    };
    const dialog = document.createElement("dialog");
    dialog.className = "app-dialog hint-dialog";
    dialog.innerHTML = `<div class="dialog-box">
      <header class="dialog-head">
        <h2>Which hint?</h2>
        <button type="button" class="close" aria-label="Close">×</button>
      </header>
      <p class="hint-dialog-text">A hint shows one move of a solution, for ${coin()} ${HINT_COST}.</p>
      <div class="hint-options">${option("moves")}${option("flips")}</div>
    </div>`;
    document.body.append(dialog);
    const close = () => dialog.close();
    dialog.querySelector(".close")!.addEventListener("click", close);
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) close(); // a tap next to the box
    });
    for (const button of dialog.querySelectorAll<HTMLButtonElement>(".hint-option")) {
      button.addEventListener("click", () => {
        close();
        getHint(button.dataset.goal as HintGoal);
      });
    }
    window.addEventListener("hashchange", close, { once: true });
    dialog.addEventListener("close", () => {
      window.removeEventListener("hashchange", close);
      dialog.remove();
    });
    dialog.showModal();
  };

  // --- replay: a popup with the recorded solves ------------------------------------------------
  const showReplayButton = () => {
    replayButton.hidden = !hasRecordedSolves(level);
  };
  replayButton.addEventListener("click", () => openReplays(level));
  const codexButton = element.querySelector<HTMLButtonElement>(".open-codex")!;
  codexButton.addEventListener("click", openCodex);

  // --- the moves on the board ----------------------------------------------------------------
  let lastMoves = ""; // the widget also reports when nothing changed (e.g. new hint marks)
  const update = ({ moves, solved, celebrateIn }: FlipTilesChange) => {
    const key = moves.map((m) => `${m.kind}${m.tile}`).join(",");
    if (key === lastMoves && lastMoves !== "") return;
    lastMoves = key;

    const forces = moves.filter((m) => m.kind === "force").length;
    const flips = moves.length - forces;
    forceSlots.forEach((slot, i) => slot.classList.toggle("filled", i < level.maxForces - forces));
    forceRow.setAttribute("aria-label", `Available forces: ${level.maxForces - forces} of ${level.maxForces}`);
    progressMoves.textContent = `(${moves.length}/${level.minMoves})`;
    progressFlips.textContent = `(${flips}/${level.minFlips})`;
    if (practiceCount) practiceCount.textContent = `${flips}/${level.minFlips}`;
    // (Gamma 1 with forces: on to the next tile to force)
    const nextForce = forcing ? level.solutionMoves.forces.find((k) => !moves.some((m) => m.tile === k)) : undefined;
    if (finger && nextForce !== undefined) {
      tutorialMove = { tile: nextForce, force: true };
      finger.style.setProperty("--x", `${((nextForce % 5) + 0.5) * 20}%`);
      finger.style.setProperty("--y", `${(Math.floor(nextForce / 5) + 0.5) * 20}%`);
      finger.hidden = !taskShown;
    } else if (finger) finger.hidden = moves.length > 0; // (the finger has done its job once a move is made)
    if (moves.length > 0) spotlight?.remove(); // (and the hold step's dark overlay too)

    // Goals this attempt can't reach any more (a goal already earned stays lit)
    const missed = (forces > 0 || flips > level.minFlips ? STAR_FLIPS : 0) |
      (moves.length > level.minMoves ? STAR_MOVES : 0);
    for (const goal of goals) goal.classList.toggle("missed", (missed & Number(goal.dataset.star)) !== 0);

    if (solved) window.clearTimeout(nudgeTimer); // (solved: no need for the hint popup)
    if (!solved) {
      hideResult();
      element.classList.remove("level-complete");
      return;
    }
    const earned = STAR_SOLVED |
      (forces === 0 && flips === level.minFlips ? STAR_FLIPS : 0) |
      (moves.length === level.minMoves ? STAR_MOVES : 0);
    const tier = findTier(level.tier)!;
    const wasComplete = isTierComplete(tier);
    const fresh = award(level, earned);
    // (Alpha 2's flips-only star opens the Codex: the way on leads home, whose popup leads there, codexLessonDue, main.ts)
    // This solve earned the stage's last star: its only button goes to the main menu, where the
    // stage's reward flies into the coin pouch
    const stageDone = !wasComplete && isTierComplete(tier);
    result.classList.toggle("stage-done", stageDone);
    recordSolve(level, moves, earned);
    showReplayButton();
    const best = starsOf(level);

    // This solve gave the level its last star: the three-star finale
    const perfect = !guided && fresh !== 0 && best === ALL_STARS;
    result.classList.toggle("perfect", perfect);
    // (under the board's own Solved!)
    result.querySelector(".result-title")!.textContent = stageDone
      ? "Stage complete!"
      : perfect ? "Three stars!" : `in ${plural(moves.length, "move")}`;
    // The level's stars (its best, also the ones from earlier solves), in an arc: solved on the
    // left, flips only (the hardest) as the big one in the middle, fewest moves on the right. Each
    // drops into its socket, from easy to hard: left, right, then the middle.
    const landing = guided ? [] : [STAR_SOLVED, STAR_MOVES, STAR_FLIPS].filter((s) => best & s);
    // The timing (RESULT_TIMING, counted from the moment the result appears): when each star
    // starts to drop, and when the last one has settled
    const T = RESULT_TIMING;
    const dropAt = (i: number) => T.firstStar + T.betweenStars * i;
    const settled = landing.length ? dropAt(landing.length - 1) + T.starDrop : 0;
    result.style.setProperty("--land", `${T.starDrop}s`);
    result.style.setProperty("--touchdown", `${(TOUCHDOWN * T.starDrop).toFixed(3)}s`);
    result.style.setProperty("--finale", `${(settled + T.finalePause).toFixed(3)}s`);
    result.querySelector(".result-stars")!.innerHTML = [STAR_SOLVED, STAR_FLIPS, STAR_MOVES].map((s) => {
      const kind = best & s ? "earned" : "empty";
      const delay = kind === "earned" ? ` style="--delay: ${dropAt(landing.indexOf(s)).toFixed(3)}s"` : "";
      const sparks = kind === "earned"
        ? Array.from({ length: 8 }, (_, i) => `<span class="spark" style="--angle: ${i * 45 + 22.5}deg"></span>`).join("")
        : "";
      return `<span class="result-star ${kind}"${delay}>${bigStarSocket()}` +
        `${kind === "empty" ? "" : bigStarGold(bonusLevel)}${sparks}</span>`;
    }).join("");
    result.querySelector(".result-stars")!.setAttribute("aria-label", `${countStars(best)} of 3 stars`);
    // (after this solve's stars: they may just have opened the next group)
    // (the stage's last level leads to the menu, where the stages are)
    result.querySelector(".next-level")!.textContent =
      stageDone ? "Main menu" : tutorial ? "Continue" : next === undefined ? "Menu" : nextIsOpen() ? "Next level" : "All levels";
    // (not called "solved": the widget's CSS already uses .solved for its Solved! banner)
    element.classList.add("level-complete");
    // The decorations come together with the board's Solved!
    hideResult();
    // The goals' stars: the ones from earlier solves gold already; each one just won turns gold, with
    // its trim, as its big star touches its socket (as its ding)
    showGoalStars(best & ~fresh);
    let shown = best & ~fresh;
    landing.forEach((s, i) => {
      const at = celebrateIn + 1000 * (dropAt(i) + TOUCHDOWN * T.starDrop);
      if (fresh & s) starTimers.push(window.setTimeout(() => {
        showGoalStars(shown |= s);
        // (its rim fading in, the star swelling: level.css)
        goals.find((g) => Number(g.dataset.star) === s)!.querySelector(".star")!.classList.add("just-earned");
      }, at));
    });
    if (!landing.length) showGoalStars(best); // (the tutorial: no stars landing)
    sound.solved(0.35); // (the jingle, as the board lights up)
    resultTimer = window.setTimeout(() => {
      result.hidden = false; // (its animations start now)
      // A ding as each star touches its socket (as its ring goes out), and a fanfare for the finale
      landing.forEach((_, i) => sound.star(i, dropAt(i) + TOUCHDOWN * T.starDrop));
      if (perfect || stageDone) sound.fanfare(settled + T.finalePause);
    }, celebrateIn);
  };
  widget.addEventListener("flip-tiles-change", (e) => update((e as CustomEvent<FlipTilesChange>).detail));

  result.querySelector(".again")!.addEventListener("click", () => {
    // (Gamma 1 solved with forces: Retry is the only way on, to the same board, now with flips)
    if (forcing) {
      element.replaceWith(levelScreen(level));
      window.scrollTo(0, 0);
      return;
    }
    const retry = () => {
      hideResult();
      widget.resetGame();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    // (a level whose flips-only solution is very hard: asks first, see flipsWarning.ts)
    if (warnsAboutFlips(level)) confirmFlips(retry);
    else retry();
  });
  element.querySelector(".next-level")!.addEventListener("click", () => {
    // A stage's last level: home, the menu. Otherwise, instead of
    // this level in the history (back from the next level goes to the tier): the next level;
    // when its group isn't open yet, the tier, where it says what opens it.
    // (the tutorial goes on from Alpha to Beta on the home screen: home.ts, introduceStage)
    // (a stage just completed: its button says Main menu)
    // (Gamma 1 done: home, where a popup leads to the tutorial's last step)
    if (holding || flipping || result.classList.contains("stage-done")) return go("#/", true);
    if (next === undefined) return go("#/", true);
    go(nextIsOpen() ? `#/level/${next!.tier}/${next!.number}` : tierHash, true);
  });

  // --- Gamma 1 in the tutorial: the three stars ------------------------------------------------
  // (in the middle of the screen, the three goals spotlit above it)
  const explainStars = () => {
    const way = (name: string, text: string) => `<li>${star(true)}<span><strong>${name}</strong> ${text}</span></li>`;
    const dialog = popup("entry-new-dialog lesson-news star-lesson", `<h2>Three ways to earn a star</h2>`, `
      <ul class="star-ways">
        ${way("Solve it", "Solve the puzzle any way you like.")}
        ${way("Moves", "Solve it in the fewest moves possible, flips and forces.")}
        ${way(goalNames.flips, "Solve it in the fewest flips possible, without forces.")}
      </ul>
      <p class="hint-dialog-text">You don't have to earn all three stars on the same attempt.</p>
      <div class="dialog-buttons"><button type="button" class="primary got-it">Got it</button></div>`);
    onlyButtonsClose(dialog);
    dialog.querySelector(".got-it")!.addEventListener("click", () => dialog.close());
    const row = element.querySelector(".goals")!;
    row.classList.add("codex-spotlight");
    dialog.classList.add("spotlit");
    dialog.addEventListener("close", () => {
      row.classList.remove("codex-spotlight");
      showTask();
    });
  };
  // (what to do, the bubble over the board and the hand: only once the popup before it is read)
  const showTask = () => {
    taskShown = true;
    element.querySelector<HTMLElement>(".practice-text")!.hidden = false;
    if (finger) finger.hidden = false;
  };
  // (once the screen is shown)
  if (forcing) window.requestAnimationFrame(() => {
    if (element.isConnected) explainStars();
  });

  // --- Alpha 2, the tutorial's last step: the hints ---------------------------------------------
  // Its flips-only star is hard: the player gets a hint for it (free), hides
  // and shows it, flips the tile it marks, and the tutorial is done. (Closed halfway: no second hint to buy.)
  if (hintLesson) window.requestAnimationFrame(() => {
    if (!element.isConnected) return;
    // The hint is on the board: a tap on its star hides it, another one shows it again. (The
    // tile it marks is lit too, so the player sees it go and come back.) The tips are speech
    // bubbles at the star, above it where there is room: Hide hints (tap), Hidden! (for a
    // moment, nothing to tap, under the hint), Reveal hints (tap), Hints visible! (as Hidden!).
    const toggleHint = () => {
      const goal = element.querySelector<HTMLElement>('.goal[data-goal="flips"]')!;
      const reveal = () => pointAt(goal, "Reveal hints", "Tap the star again to bring your hint back.", () => {
        pause("Hints visible!", () => {
          document.documentElement.classList.remove("revealing");
          element.classList.remove("toggling-hint");
          overlay!.remove();
          hand.remove();
          followHint();
        });
      }, true, undefined, true);
      // (the overlay's holes: the hint's tile, and the star unless `star` is false)
      const spotlight = (star: boolean) => {
        overlay?.remove();
        overlay = spotlightHint(element, markedTile(), star ? goal : undefined) as SVGElement;
        overlay.style.animation = "none"; // (dark already: no fading in again)
      };
      // A tip under the hint, for a moment, then `then`: only the hint's tile lit, no tap
      // anywhere, the hand away (nothing to do but look)
      const pause = (heading: string, then: () => void) => {
        document.documentElement.classList.add("revealing");
        spotlight(false);
        hand.hidden = true;
        const tip = tipAtHint(heading, true);
        const block = (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
        };
        document.addEventListener("click", block, true);
        document.addEventListener("mousedown", block, true);
        window.setTimeout(() => {
          document.removeEventListener("click", block, true);
          document.removeEventListener("mousedown", block, true);
          tip.remove();
          if (!element.isConnected) return;
          then();
        }, HIDDEN_SHOWN_MS);
      };
      const sayHidden = () => pause("Hidden!", () => {
        spotlight(true);
        hand.hidden = false;
        reveal();
      });
      pointAt(goal, "Hide hints", "You can hide your hints at any time. Tap the star they belong to.", sayHidden,
        true, undefined, true);
      // (the tapping hand, as over the tiles, with its fingertip on the star)
      const spot = goal.querySelector(".star")!.getBoundingClientRect();
      const hand = document.createElement("div");
      hand.className = "touch-guide tap on-star";
      hand.setAttribute("aria-hidden", "true");
      hand.style.setProperty("--x", `${spot.left + spot.width / 2}px`);
      hand.style.setProperty("--y", `${spot.top + spot.height / 2}px`);
      hand.innerHTML = `<span class="touch-ring"></span>${HAND}`;
      element.append(hand);
      let overlay: SVGElement | undefined;
      spotlight(true);
    };
    const markedTile = () =>
      widget.querySelector<HTMLElement>(`.tile[data-tile="${solutionFor(level, "flips")[0].tile}"]`)!;
    // A tip with no arrow, in the middle of the screen; when the hint is there itself, just under its
    // circle. With `near`: just under the circle (above it when there is no room).
    const tipAtHint = (heading: string, near = false) => {
      const tip = document.createElement("div");
      tip.className = `lesson-tip no-arrow${near ? "" : " centered"}`;
      tip.innerHTML = `<strong>${heading}</strong>`;
      element.append(tip);
      const hint = markedTile().getBoundingClientRect();
      if (near) {
        const reach = 0.6 * hint.width + 14; // (from the tile's middle: the circle's edge, some room)
        const middleY = hint.top + hint.height / 2;
        const above = middleY + reach + tip.offsetHeight > window.innerHeight - 8;
        tip.classList.toggle("above", above);
        if (above) tip.style.bottom = `${window.innerHeight - (middleY - reach)}px`;
        else tip.style.top = `${middleY + reach}px`;
        return tip;
      }
      const half = tip.offsetHeight / 2 + 0.1 * hint.height + 12; // (its own half, the circle's edge, some room)
      const middle = window.innerHeight / 2;
      const clear = middle + half < hint.top || middle - half > hint.bottom;
      tip.style.top = `${clear ? middle : hint.bottom + half}px`;
      return tip;
    };
    // First just the hint, for a moment: nothing to tap (the overlay takes the taps)
    const showHint = () => {
      element.classList.add("toggling-hint");
      const overlay = spotlightHint(element, markedTile());
      overlay.classList.add("blocking");
      const tip = tipAtHint("There is your hint!");
      window.setTimeout(() => {
        if (!element.isConnected) return;
        overlay.remove();
        tip.remove();
        toggleHint();
      }, HINT_SHOWN_MS);
    };
    // Then the hand over the tile it marks, until the player flips it
    const followHint = () => {
      buyButton.disabled = true;
      hintedTile = solutionFor(level, "flips")[0].tile;
      const hand = document.createElement("div");
      hand.className = "touch-guide tap";
      hand.setAttribute("aria-hidden", "true");
      hand.style.setProperty("--x", `${((hintedTile % 5) + 0.5) * 20}%`);
      hand.style.setProperty("--y", `${(Math.floor(hintedTile / 5) + 0.5) * 20}%`);
      hand.innerHTML = `<span class="touch-ring"></span>${HAND}`;
      widget.querySelector(".board")!.append(hand);
      const bubble = document.createElement("p");
      bubble.className = "practice-text";
      bubble.textContent = "The diamond marks a tile to flip. Tap it!";
      element.querySelector(".board-slot")!.append(bubble);
      widget.addEventListener("flip-tiles-press", () => {
        hintedTile = undefined;
        hand.remove();
        bubble.remove();
        // (the flip seen first, then the popups: the first low, under the board)
        window.setTimeout(() => {
          if (element.isConnected) wrapUp();
        }, 1200);
      }, { once: true });
    };
    const wrapUp = () => {
      tell("That's how hints work!", `The other flips are for you to figure out! If you are still stuck, you can always
        buy more hints!`, "Got it", () => {
        tell("You're ready!", "Solve puzzles and earn stars to open new stages.", "Let's play!", () => {
          // Home, just long enough to see where that is, then on to Gamma's puzzles, where the
          // player was (unless they tapped something else meanwhile, or a lesson starts there)
          finishTutorial();
          go("#/", true);
          window.setTimeout(() => {
            if (currentRoute().screen === "home" && !nextLesson()) go(`#/tier/${TIERS[2].id}`);
          }, HOME_SHOWN_MS);
        });
      }, "lesson-news low");
    };
    hintGoal = "flips";
    const bought = hintsBought(level, "flips") > 0;
    showHints();
    if (bought) return showHint();
    buyButton.disabled = false; // (also without coins)
    buyButton.textContent = "Hint · Free";
    const tough = tell("A tough one!", `To earn the last star, solve this puzzle in
      <strong>${plural(level.minFlips, "flip")} without using forces</strong>. That's a real challenge! On hard puzzles like these,
      you might want a small hint that does not give away the solution.`, "Continue", () => {
      pointAt(buyButton, "Your first hint", "Let's buy a hint to see how this works. The first one is on the house!", showHint, false);
    }, "lesson-news");
    // (the Flips-only goal spotlit above it, while it is open)
    const goal = element.querySelector('.goal[data-goal="flips"]')!;
    goal.classList.add("codex-spotlight");
    tough.classList.add("spotlit");
    tough.addEventListener("close", () => goal.classList.remove("codex-spotlight"));
  });

  // --- stuck? ----------------------------------------------------------------------------------
  // A player who has spent HINT_NUDGE_MS on a level never solved, without solving it, is told that
  // hints can help: a popup, at most once a day (progress.ts: hintNudgeDue). Not in the
  // tutorial, nor over another popup. "Buy a hint" does what the Hint button does (which hint;
  // or, short of coins, the free hint for a video).
  if (!tutorial && hintNudgeDue() && !(starsOf(level) & STAR_SOLVED)) {
    nudgeTimer = window.setTimeout(() => {
      if (!element.isConnected || !hintNudgeDue() || (starsOf(level) & STAR_SOLVED)) return;
      if (document.querySelector("dialog[open]")) return;
      markHintNudged();
      const dialog = popup("hint-nudge-dialog", `<h2>Struggling with this level?</h2>`, `
        <p class="hint-dialog-text">Buy a hint! A hint shows one move of a solution, for ${coin()} ${HINT_COST}.</p>
        <div class="dialog-buttons">
          <button type="button" class="keep-trying">Keep trying</button>
          <button type="button" class="primary nudge-hint">Buy a hint</button>
        </div>`);
      // The button that gives the hint, spotlit (codex.css) while the popup is open
      const hintButton = adButton.hidden ? buyButton : adButton;
      hintButton.classList.add("codex-spotlight");
      dialog.classList.add("spotlit");
      dialog.addEventListener("close", () => hintButton.classList.remove("codex-spotlight"));
      dialog.querySelector(".keep-trying")!.addEventListener("click", () => dialog.close());
      dialog.querySelector(".nudge-hint")!.addEventListener("click", () => {
        dialog.close();
        hintButton.click();
      });
    }, HINT_NUDGE_MS);
  }

  // The hints bought before show from the start, for a star still to earn (with hints for both: the
  // fewest moves'); a tap on the star hides them
  hintGoal = (["moves", "flips"] as const).find((goal) => !starEarned(goal) && hintsBought(level, goal) > 0) ?? null;
  showHints();
  // (the board takes marks only once it is on the screen)
  if (hintGoal) window.requestAnimationFrame(() => {
    if (element.isConnected) showHints();
  });
  showReplayButton();
  return element;
}
