// The Codex: every completed stage earns an entry (Alpha's makes itself: Alpha 2's flips-only
// solution, once that star is earned, announced with a popup). The player makes a pattern on a solved board with
// at most a stage's number of forces (Alpha 1, the last three stages 3, the others 2), presses
// Discover, and from then on can see the flips-only solution of that pattern, here and in a popup
// while solving a level. Only a stage completed earns one; coins only clear them again.
//
// Flips alone can solve only one board in four, so the editor grays out every tile that can't
// lead to a pattern flips can solve, again after each force.
import { solveFlips, tilesToForce } from "../game/flipTiles";
import { TIERS, type Tier } from "../levels/levels";
import {
  ENTRY_RESET_COST, autoEntryLevel, codexLessonDue, coins, discover, entryForces, entryOf, hasEntrySlot,
  entryResetAllCost, isAutoEntry, isLessonTier, resetAllEntries, resetEntry,
} from "../progress";
import { LOCK, coin, plural, screen, stageTitle, topbar } from "./ui";

const TILES = Array.from({ length: 25 }, (_, k) => k);

// A pattern, with a gold diamond on every tile of its flips-only solution
function patternBoard(board: number) {
  const solution = solveFlips(board) ?? [];
  return `<div class="entry-board" role="img"
      aria-label="A pattern, solved by flipping ${plural(solution.length, "tile")}, marked with diamonds">
    ${TILES.map((k) => `<span class="${(board >>> k) & 1 ? "one" : "zero"}">${
      solution.includes(k) ? `<i class="entry-mark"></i>` : ""}</span>`).join("")}
  </div>`;
}

const flipCount = (board: number) => plural(solveFlips(board)?.length ?? 0, "flip");

// A pattern with only its flips-only solution on it: a gold diamond on each tile to flip. (Only
// that one: the fewest moves are nearly always just forcing the pattern's tiles, nothing to learn.)
function solutionBoard(board: number) {
  const flips = solveFlips(board) ?? [];
  return `<div class="entry-board" role="img" aria-label="${plural(flips.length, "flip")}">
    ${TILES.map((k) => `<span class="${(board >>> k) & 1 ? "one" : "zero"}">${
      flips.includes(k) ? `<i class="entry-mark"></i>` : ""}</span>`).join("")}
  </div>`;
}

// An entry not made yet: a mystery, like a skin not found yet (a dashed line, a faded
// checkerboard and a question mark)
const EMPTY_BOARD = `<div class="entry-board empty" role="img" aria-label="Not discovered yet">
  ${TILES.map((k) => `<span class="${k % 2 ? "one" : "zero"}"></span>`).join("")}
  <b class="entry-question" aria-hidden="true">?</b></div>`;

// A popup with the shared parts: a heading, ×, closes by a tap next to it or on leaving the screen
export function popup(className: string, heading: string, body: string) {
  const dialog = document.createElement("dialog");
  dialog.className = `app-dialog ${className}`;
  dialog.innerHTML = `<div class="dialog-box">
    <header class="dialog-head">
      ${heading}
      <button type="button" class="close" aria-label="Close">×</button>
    </header>
    ${body}
  </div>`;
  document.body.append(dialog);
  const close = () => dialog.close();
  dialog.querySelector(".close")!.addEventListener("click", close);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close();
  });
  window.addEventListener("hashchange", close, { once: true });
  dialog.addEventListener("close", () => {
    window.removeEventListener("hashchange", close);
    dialog.remove();
  });
  dialog.showModal();
  return dialog;
}

// The popup on a level: all the entries in a grid, with only their flips-only solutions (an entry
// not made yet is a gray board)
export function openCodex() {
  const dialog = popup("codex-dialog", `<h2>Codex</h2>`, `<div class="entry-all"></div>`);
  const grid = dialog.querySelector<HTMLElement>(".entry-all")!;
  // A tap on a "?": what it takes to get that entry
  grid.addEventListener("click", (e) => {
    const unknown = (e.target as Element).closest<HTMLElement>(".entry-unknown");
    if (!unknown) return;
    const tier = TIERS.find((t) => t.difficulty === Number(unknown.dataset.difficulty))!;
    popup("entry-locked-dialog", `<h2>${stageTitle(tier)}</h2>`, `<p class="hint-dialog-text">${isAutoEntry(tier)
      ? autoEntryLocked()
      : hasEntrySlot(tier)
      ? "You earned this entry. Make it in the Codex, from the home screen."
      : `Complete stage ${tier.name} to unlock this entry.`}</p>`);
  });
  grid.innerHTML = TIERS.map((tier) => {
    const board = entryOf(tier);
    return board === undefined
      ? `<button type="button" class="entry-unknown" data-difficulty="${tier.difficulty}">${EMPTY_BOARD}</button>`
      : solutionBoard(board);
  }).join("");
}

// Alpha's entry (made by itself: progress.ts, claimAutoEntry): what earns it, and the popup that
// tells the player it is in the Codex now, with its pattern and the flips-only solution
const autoEntryLocked = () => `Complete ${TIERS[0].name} ${autoEntryLevel().number} to earn this`;
export function announceAutoEntry(onClose?: () => void) {
  const tier = TIERS[0];
  const board = entryOf(tier)!;
  const dialog = popup("entry-new-dialog", `<h2>New Codex entry!</h2>`, `
    <p class="hint-dialog-text">You discovered a new solution pattern! It will be useful to remember, so you
      place it into your Codex. Access your Codex at any time to look up the patterns you have learned.</p>
    ${solutionBoard(board)}
    <p class="hint-dialog-text">A pattern can be discovered each time you complete a stage.</p>
    <div class="dialog-buttons"><button type="button" class="primary got-it">Got it</button></div>`);
  dialog.querySelector(".got-it")!.addEventListener("click", () => dialog.close());
  // (only Got it closes it: no ×, no tap next to it, no Escape)
  dialog.querySelector<HTMLElement>(".dialog-head .close")!.remove();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) e.stopImmediatePropagation();
  }, { capture: true });
  dialog.addEventListener("cancel", (e) => e.preventDefault());
  // While it is open: the screen grayed out around the Codex button (on a level: at the top),
  // which pulses, so the player sees where the Codex is
  const codexButton = document.querySelector<HTMLElement>(".open-codex");
  codexButton?.classList.add("codex-spotlight");
  dialog.classList.toggle("spotlit", codexButton !== null);
  dialog.addEventListener("close", () => {
    codexButton?.classList.remove("codex-spotlight");
    onClose?.();
  });
}

// Make the pattern of a stage's entry: on top one red diamond per force to place (the stage's
// number of forces, fixed), filled as they are placed; tap a tile of the solved board to force it
// (tap it again, or Undo, to take it back; Reset takes them all). Tiles that can't lead to a
// pattern flips can solve are gray.
function openEditor(tier: Tier, done: () => void, lesson = false) {
  const forces = entryForces(tier);
  const dialog = popup("entry-editor", `<div class="force-slots" role="img"></div>`, `
    ${lesson ? `<p class="lesson-text">Tap ${plural(forces, "tile")} to make a pattern, then press Discover.</p>` : ""}
    <div class="entry-grid">
      ${TILES.map((k) => `<button type="button" class="entry-tile" data-tile="${k}"
        aria-label="Tile ${k + 1}"><i class="force-gem" hidden></i></button>`).join("")}
    </div>
    <div class="entry-controls">
      <button type="button" class="editor-previous">Undo</button>
      <button type="button" class="editor-reset">Reset</button>
    </div>
    <button type="button" class="primary discover">Discover</button>`);

  const placed: number[] = []; // the tiles forced, in order
  const board = () => placed.reduce((b, k) => b | (1 << k), 0);
  const tiles = [...dialog.querySelectorAll<HTMLButtonElement>(".entry-tile")];
  const slotRow = dialog.querySelector<HTMLElement>(".force-slots")!;
  const previous = dialog.querySelector<HTMLButtonElement>(".editor-previous")!;
  const reset = dialog.querySelector<HTMLButtonElement>(".editor-reset")!;
  const discoverButton = dialog.querySelector<HTMLButtonElement>(".discover")!;

  const draw = () => {
    const open = tilesToForce(board(), forces);
    tiles.forEach((tile, k) => {
      const forced = placed.includes(k);
      tile.classList.toggle("one", forced);
      tile.disabled = !forced && !((open >>> k) & 1);
      tile.setAttribute("aria-pressed", String(forced));
      tile.querySelector<HTMLElement>(".force-gem")!.hidden = !forced;
    });
    slotRow.innerHTML = Array.from({ length: forces }, (_, i) => `<i class="force-slot${i < placed.length ? " filled" : ""}"></i>`).join("");
    slotRow.setAttribute("aria-label", `${placed.length} of ${plural(forces, "force")} placed`);
    previous.disabled = reset.disabled = placed.length === 0;
    discoverButton.disabled = placed.length !== forces;
  };

  tiles.forEach((tile, k) => tile.addEventListener("click", () => {
    const at = placed.indexOf(k);
    if (at >= 0) placed.splice(at, 1);
    else placed.push(k);
    draw();
  }));
  previous.addEventListener("click", () => {
    placed.pop();
    draw();
  });
  reset.addEventListener("click", () => {
    placed.length = 0;
    draw();
  });
  discoverButton.addEventListener("click", () => {
    if (!discover(tier, board())) return;
    dialog.close();
    done();
  });
  if (lesson) {
    // (the lesson: only Discover closes it, no ×, no tap next to it, no Escape or back button)
    dialog.querySelector<HTMLElement>(".dialog-head .close")!.remove();
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) e.stopImmediatePropagation();
    }, { capture: true });
    dialog.addEventListener("cancel", (e) => e.preventDefault());
  }
  draw();
}

export function codexScreen(rerender: () => void) {
  // The Codex lesson (progress.ts, codexLessonDue): the screen grayed out around Beta's card, no
  // way back, and only its Discover works
  const lesson = codexLessonDue();
  const row = (tier: Tier) => {
    const board = entryOf(tier);
    const head = `<h2>${stageTitle(tier)}</h2>`;
    if (board !== undefined) {
      return `<li class="entry-card">
        ${patternBoard(board)}
        <div>${head}
          <p>Solved with ${flipCount(board)}</p>
          ${isAutoEntry(tier)
            ? `<p>From ${tier.name} ${autoEntryLevel().number}</p>`
            : `<button type="button" class="reset-entry" data-difficulty="${tier.difficulty}"
            ${coins() < ENTRY_RESET_COST ? "disabled" : ""}>Reset · ${coin()} ${ENTRY_RESET_COST}</button>`}
        </div>
      </li>`;
    }
    if (isAutoEntry(tier)) return `<li class="entry-card locked">${EMPTY_BOARD}<div>${head}<p>${LOCK} ${autoEntryLocked()}</p></div></li>`;
    if (lesson && isLessonTier(tier)) {
      return `<li class="entry-card ready lesson-card"><div>${head}
        <p class="lesson-text">Stage complete! You earned a Codex entry: draw a pattern, and its solution
          stays here for good.</p>
        <button type="button" class="primary new-entry" data-difficulty="${tier.difficulty}">Discover</button>
      </div></li>`;
    }
    if (hasEntrySlot(tier)) {
      return `<li class="entry-card ready"><div>${head}
        <button type="button" class="primary new-entry" data-difficulty="${tier.difficulty}">Discover</button>
      </div></li>`;
    }
    return `<li class="entry-card locked">${EMPTY_BOARD}<div>${head}<p>${LOCK} Complete ${tier.name} to earn this</p></div></li>`;
  };

  const resetAll = entryResetAllCost();
  const element = screen(`codex-screen${lesson ? " codex-lesson" : ""}`, `
    ${topbar("Codex", lesson ? undefined : "#/", `${coin()} ${coins()}`)}
    ${resetAll ? `<button type="button" class="reset-all-entries" ${coins() < resetAll ? "disabled" : ""}>
      Reset all · ${coin()} ${resetAll}</button>` : ""}
    <p class="codex-intro">Draw a pattern to permanently reveal its solution.
    The codex becomes a useful guide as puzzles get harder, so choose wisely!</p>
    <ul class="entry-cards">${TIERS.map(row).join("")}</ul>`);

  const tierOf = (button: HTMLElement) => TIERS.find((t) => t.difficulty === Number(button.dataset.difficulty))!;
  element.addEventListener("click", (e) => {
    const target = e.target as Element;
    const create = target.closest<HTMLElement>(".new-entry");
    if (create) {
      const tier = tierOf(create);
      if (lesson && !isLessonTier(tier)) return;
      openEditor(tier, rerender, lesson);
      return;
    }
    if (lesson) return; // (the lesson: nothing else)
    const reset = target.closest<HTMLElement>(".reset-entry");
    if (reset) {
      const tier = tierOf(reset);
      if (confirm(`Reset the ${tier.name} entry for ${ENTRY_RESET_COST} coins? You can then make a new one.`)
        && resetEntry(tier)) rerender();
      return;
    }
    if (target.closest(".reset-all-entries")) {
      if (confirm(`Reset all your entries for ${resetAll} coins? You can then make new ones.`)
        && resetAllEntries()) rerender();
    }
  });
  // (the lesson's card in view, once the screen is on the page)
  if (lesson) requestAnimationFrame(() => element.querySelector(".lesson-card")?.scrollIntoView({ block: "center" }));
  return element;
}
