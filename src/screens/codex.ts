// The Codex: every completed stage earns an entry. (Alpha's is the first and opens the Codex: earned
// with Alpha 2's flips-only star, it is that level's own board.) The player makes a pattern on a solved board with
// at most a stage's number of forces (Alpha 1, the last three stages 3, the others 2), presses
// Discover, and from then on can see the flips-only solution of that pattern, here and in a popup
// while solving a level. Only a stage completed earns one; coins only clear them again.
//
// Flips alone can solve only one board in four, so the editor grays out every tile that can't
// lead to a pattern flips can solve, again after each force.
import { solveFlips, tilesToForce } from "../game/flipTiles";
import { TIERS, type Tier } from "../levels/levels";
import {
  ENTRY_RESET_COST, codexLessonDue, coins, discover, entryForces, entryOf, fixedEntryLevel, fixedEntryPattern,
  hasEntrySlot, entryResetAllCost, isFixedEntry, resetAllEntries, resetEntry,
} from "../progress";
import { HAND } from "./practice";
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

// A popup that only its own buttons close (the tutorial's, and the lessons'): no ×, no tap next to
// it, no Escape or back button
export function onlyButtonsClose(dialog: HTMLDialogElement) {
  dialog.querySelector(".dialog-head .close")!.remove();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) e.stopImmediatePropagation();
  }, { capture: true });
  dialog.addEventListener("cancel", (e) => e.preventDefault()); // (the back button: main.ts)
  // (a browser lets a page refuse only the first Escape, unless it says this)
  dialog.setAttribute("closedby", "none");
}

// The tip of pointAt, next to `target`, its arrow at the target's middle: under it, or above it
// when it is low on the screen (with `preferAbove`, above it whenever there is room)
export function placeTip(target: HTMLElement, html: string, arrow = true, preferAbove = false) {
  const box = target.getBoundingClientRect();
  const tip = document.createElement("div");
  tip.innerHTML = html;
  tip.className = `lesson-tip${arrow ? "" : " no-arrow"}`;
  document.body.append(tip);
  const fitsAbove = box.top - tip.offsetHeight - 14 >= 8;
  const above = preferAbove ? fitsAbove : box.bottom > window.innerHeight * 0.65;
  tip.classList.toggle("above", above);
  if (above) tip.style.bottom = `${window.innerHeight - box.top + 14}px`;
  else tip.style.top = `${box.bottom + 14}px`;
  // (the arrow at the element's middle, also when that isn't the middle of the screen)
  const card = tip.getBoundingClientRect();
  const middle = box.left + box.width / 2 - card.left;
  tip.style.setProperty("--arrow-x", `${Math.min(Math.max(middle, 22), card.width - 22)}px`);
  // (no room above something tall: at the bottom of the screen, over its end)
  if (above && card.top < 8) {
    tip.style.bottom = "calc(env(safe-area-inset-bottom) + 16px)";
    tip.classList.add("no-arrow");
  }
  return tip;
}

// Point at the one thing to tap next (the tutorial, the lessons): it is spotlit, with a tip next to
// it (not a popup: a popup would take every tap, and this one must reach it). No other tap, no
// scrolling, until it is tapped; then `then`, besides what the tap itself does. With `button`, the
// tip only explains the element: the tip has a button with this text, the one thing to tap. (Or `button`
// is a button inside the element: then only that part of it can be tapped.)
export function pointAt(target: HTMLElement, heading: string, text: string, then: () => void, arrow = true,
  button?: string | HTMLElement, preferAbove = false) {
  target.scrollIntoView({ block: "center" });
  document.documentElement.classList.add("revealing");
  target.classList.add("codex-spotlight");
  const tip = placeTip(target, `<strong>${heading}</strong>${text && `<p>${text}</p>`}${typeof button === "string"
    ? `<button type="button" class="primary tip-button">${button}</button>` : ""}`, arrow, preferAbove);
  const toTap = button instanceof HTMLElement ? button : tip.querySelector<HTMLElement>(".tip-button") ?? target;
  const block = (e: Event) => {
    // (the screen was drawn again meanwhile: what this pointed at is gone)
    if (!target.isConnected) {
      done();
      return;
    }
    if (toTap.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const done = () => {
    document.removeEventListener("click", block, true);
    document.removeEventListener("mousedown", block, true);
    window.removeEventListener("hashchange", done);
    toTap.removeEventListener("click", tapped);
    document.documentElement.classList.remove("revealing");
    target.classList.remove("codex-spotlight");
    tip.remove();
  };
  const tapped = () => {
    done();
    then();
  };
  document.addEventListener("click", block, true);
  document.addEventListener("mousedown", block, true); // (a list to choose from opens on this, not on the click)
  toTap.addEventListener("click", tapped);
  window.addEventListener("hashchange", done);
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
    popup("entry-locked-dialog", `<h2>${stageTitle(tier)}</h2>`, `<p class="hint-dialog-text">${hasEntrySlot(tier)
      ? "You earned this entry. Make it in the Codex, from the home screen."
      : isFixedEntry(tier)
      ? fixedEntryLocked()
      : `Complete stage ${tier.name} to unlock this entry.`}</p>`);
  });
  grid.innerHTML = TIERS.map((tier) => {
    const board = entryOf(tier);
    return board === undefined
      ? `<button type="button" class="entry-unknown" data-difficulty="${tier.difficulty}">${EMPTY_BOARD}</button>`
      : solutionBoard(board);
  }).join("");
}

// Alpha's entry: what earns it, and the popup once it is made, the first one: what the Codex is for
const fixedEntryLocked = () => `Solve ${TIERS[0].name} ${fixedEntryLevel().number} with flips only to unlock this`;
function announceFirstEntry() {
  const dialog = popup("entry-new-dialog", `<h2>Your first Codex entry!</h2>`, `
    <p class="hint-dialog-text">This pattern and its solution now stay in your Codex. Open it on any
      level to view the patterns you have discovered.</p>
    ${solutionBoard(entryOf(TIERS[0])!)}
    <p class="hint-dialog-text">You can discover one more pattern for each stage you complete.</p>
    <div class="dialog-buttons"><button type="button" class="primary got-it">Got it</button></div>`);
  dialog.querySelector(".got-it")!.addEventListener("click", () => dialog.close());
  onlyButtonsClose(dialog);
}

// Make the pattern of a stage's entry: on top one red diamond per force to place (the stage's
// number of forces, fixed), filled as they are placed; tap a tile of the solved board to force it
// (tap it again, or Undo, to take it back; Reset takes them all). Tiles that can't lead to a
// pattern flips can solve are gray. In the Codex lesson every tile looks available, but only the
// one of Alpha 2's pattern works: the tapping hand is on it until it is forced, then Discover pulses.
function openEditor(tier: Tier, done: () => void, lesson = false) {
  const forces = entryForces(tier);
  const lessonTile = TILES.find((k) => (fixedEntryPattern() >>> k) & 1)!; // (its pattern is one tile)
  const dialog = popup(`entry-editor${lesson ? " lesson-editor" : ""}`, `<div class="force-slots" role="img"></div>`, `
    ${lesson ? `<p class="lesson-text">Tap the tile to make the pattern of ${tier.name} ${fixedEntryLevel().number}, then press Discover.</p>` : ""}
    <div class="entry-grid">
      ${TILES.map((k) => `<button type="button" class="entry-tile" data-tile="${k}"
        aria-label="Tile ${k + 1}"><i class="force-gem" hidden></i></button>`).join("")}
      ${lesson ? `<div class="touch-guide tap" aria-hidden="true" style="--x:${(lessonTile % 5 + 0.5) * 20}%;
        --y:${(Math.floor(lessonTile / 5) + 0.5) * 20}%"><span class="touch-ring"></span>${HAND}</div>` : ""}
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
    const open = lesson ? 0 : tilesToForce(board(), forces);
    tiles.forEach((tile, k) => {
      const forced = placed.includes(k);
      tile.classList.toggle("one", forced);
      tile.disabled = !lesson && !forced && !((open >>> k) & 1);
      tile.setAttribute("aria-pressed", String(forced));
      tile.querySelector<HTMLElement>(".force-gem")!.hidden = !forced;
    });
    slotRow.innerHTML = Array.from({ length: forces }, (_, i) => `<i class="force-slot${i < placed.length ? " filled" : ""}"></i>`).join("");
    slotRow.setAttribute("aria-label", `${placed.length} of ${plural(forces, "force")} placed`);
    previous.disabled = reset.disabled = lesson || placed.length === 0;
    discoverButton.disabled = placed.length !== forces;
    if (lesson) dialog.querySelector<HTMLElement>(".touch-guide")!.hidden = placed.length > 0;
  };

  tiles.forEach((tile, k) => tile.addEventListener("click", () => {
    if (lesson && k !== lessonTile) return;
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
    // (the lesson: only Discover closes it)
    onlyButtonsClose(dialog);
  }
  draw();
}

export function codexScreen(rerender: () => void) {
  // The Codex lesson (progress.ts, codexLessonDue): the screen grayed out around Alpha's card, a
  // tip pointing at it, no way back, and only its Discover works
  const lesson = codexLessonDue();
  const row = (tier: Tier) => {
    const board = entryOf(tier);
    const head = `<h2>${stageTitle(tier)}</h2>`;
    if (board !== undefined) {
      return `<li class="entry-card">
        ${patternBoard(board)}
        <div>${head}
          <p>Solved with ${flipCount(board)}</p>
          ${isFixedEntry(tier)
            ? ""
            : `<button type="button" class="reset-entry" data-difficulty="${tier.difficulty}"
            ${coins() < ENTRY_RESET_COST ? "disabled" : ""}>Reset · ${coin()} ${ENTRY_RESET_COST}</button>`}
        </div>
      </li>`;
    }
    if (hasEntrySlot(tier)) {
      return `<li class="entry-card ready${lesson && isFixedEntry(tier) ? " lesson-card" : ""}"><div>${head}
        <button type="button" class="primary new-entry" data-difficulty="${tier.difficulty}">Discover</button>
      </div></li>`;
    }
    return `<li class="entry-card locked">${EMPTY_BOARD}<div>${head}<p>${LOCK} ${isFixedEntry(tier) ? fixedEntryLocked() : `Complete ${tier.name} to earn this`}</p></div></li>`;
  };

  const resetAll = entryResetAllCost();
  const element = screen("codex-screen", `
    ${topbar("Codex", lesson ? undefined : "#/", `${coin()} ${coins()}`)}
    ${resetAll ? `<button type="button" class="reset-all-entries" ${coins() < resetAll ? "disabled" : ""}>
      Reset all · ${coin()} ${resetAll}</button>` : ""}
    <p class="codex-intro">Draw patterns and discover their solutions.
    Use them to guide you through puzzles.</p>
    <ul class="entry-cards">${TIERS.map(row).join("")}</ul>`);

  const tierOf = (button: HTMLElement) => TIERS.find((t) => t.difficulty === Number(button.dataset.difficulty))!;
  element.addEventListener("click", (e) => {
    const target = e.target as Element;
    const create = target.closest<HTMLElement>(".new-entry");
    if (create) {
      const tier = tierOf(create);
      if (lesson && !isFixedEntry(tier)) return;
      openEditor(tier, () => {
        rerender();
        if (lesson) announceFirstEntry();
      }, lesson);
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
  // (once the screen is on the page)
  if (lesson) requestAnimationFrame(() => {
    const card = element.querySelector<HTMLElement>(".lesson-card")!;
    if (!element.isConnected) return; // (the player already left)
    pointAt(card, `Discover ${TIERS[0].name}`, `You just solved puzzle ${TIERS[0].name}-${fixedEntryLevel().number}.
      Let's add the solution to the Codex.`, () => {}, true, card.querySelector<HTMLElement>(".new-entry")!);
  });
  return element;
}
