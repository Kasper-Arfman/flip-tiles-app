// The flip tiles widget: its behaviour, as a custom element <flip-tiles>. Copied from the website
// (astro-website/src/components/FlipTiles.astro); the markup it works on comes from createFlipTiles.ts.
import { playWires } from "./wires";
import { N, MASKS, apply, isSolved, loadTable, type Move, type Ranking, type SolutionTable } from "./flipTiles";

const HOLD_MS = 450; // how long to hold a tile on a touch screen to force it
const RIPPLE_MS = 60; // each step further from the pressed tile turns over this much later
const CENTER = 12; // Scramble and Clear ripple out from the middle tile
// Solved! appears when the light wave over a solved board is this far through its sweep (a
// little before the last tiles have lit up)
const STAMP_SHARE = 0.65;

// A time from the CSS (a custom property such as --flip-time), in ms. In ms or in s: the build's
// minifier writes 260ms as .26s, so a plain parseFloat read 0.26 there.
function cssMs(style: CSSStyleDeclaration, name: string) {
  const value = style.getPropertyValue(name).trim();
  const number = parseFloat(value);
  if (Number.isNaN(number)) return 0;
  return value.endsWith("ms") ? number : value.endsWith("s") ? number * 1000 : number;
}
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The detail of the "flip-tiles-change" event, sent after every change to the board
export interface FlipTilesChange {
  moves: Move[]; // the moves made, in order, without the ones undone or cancelled
  solved: boolean; // the moves solved the board
  // On the move that solved it: in how many ms Solved! appears (0 without animations), so a page
  // can start its own celebration together with it (the level screen's stars). Otherwise 0.
  celebrateIn: number;
}

// What a page can do with the widget once it is on the page (the app's level screen uses these
// for hints and replays)
export interface FlipTilesControls {
  setMarks(moves: Move[]): void; // show these moves on the board: a hollow diamond, gold = flip, red = force
  playMove(move: Move): void; // make a move, as if the tile was pressed
  // Make a move whatever the game's limits (the most moves, forces), as the page shows it (ranked: a
  // lost game's solution)
  showMove(move: Move): void;
  resetGame(): void; // back to the start board
  setHistory(moves: Move[]): void; // these moves as the game's history, at its start (step with < >)
  // A solve that doesn't count (ranked: too many moves): no Solved! animation, its wires
  // included; the solved tiles stay and still take moves
  hideSolved(): void;
  // Asked before a press of the player's own (tap, hold, click) is made: false ignores it. The
  // level screen uses it for the tutorial (only the move shown) and a solved board (no more moves
  // until Retry). Moves the page makes itself (playMove) aren't asked about.
  canPress: (tile: number, force: boolean) => boolean;
}

class FlipTiles extends HTMLElement implements FlipTilesControls {
  // (set in connectedCallback; until then they do nothing)
  setMarks: (moves: Move[]) => void = () => {};
  playMove: (move: Move) => void = () => {};
  showMove: (move: Move) => void = () => {};
  resetGame: () => void = () => {};
  setHistory: (moves: Move[]) => void = () => {};
  hideSolved: () => void = () => {};
  canPress: (tile: number, force: boolean) => boolean = () => true;

  connectedCallback() {
    const tiles = [...this.querySelectorAll<HTMLButtonElement>(".tile")];
    // Without the solver (solver={false}), there is no status, switch or solve button
    const status = this.querySelector<HTMLParagraphElement>(".status");
    const rankingButtons = [...this.querySelectorAll<HTMLButtonElement>(".ranking button")];
    const next = this.querySelector<HTMLButtonElement>(".next");

    let state = 0;

    // The current game: the board it started with (Reset goes back to it), and the boards
    // after each move since, with the tile of that move (where the ripple starts): at most
    // `maxMoves` of them. `at` is the one on the board.
    const maxMoves = Number(this.dataset.maxMoves);
    const back = this.querySelector<HTMLButtonElement>(".back")!;
    const forward = this.querySelector<HTMLButtonElement>(".forward")!;
    const reset = this.querySelector<HTMLButtonElement>(".reset")!;
    let initial = 0;
    // (The first step is the start board; its kind is never used.)
    let steps: { state: number; tile: number; kind: Move["kind"] }[] = [];
    let at = 0;
    const moveNumber = this.querySelector<HTMLSpanElement>(".move-number")!;
    const solvedText = this.querySelector<HTMLElement>(".solved strong")!;
    // The wires over a solved board (wires.ts), and how to stop them when it isn't anymore
    const runes = this.querySelector<HTMLCanvasElement>(".runes")!;
    let stopWires = () => {};
    const newGame = (board: number) => {
      initial = state = board;
      steps = [{ state: board, tile: CENTER, kind: "flip" }];
      at = 0;
    };
    const same = (a: Move, b: Move) => a.tile === b.tile && a.kind === b.kind;
    // The history keeps the presses as they were made, so Back (<) takes back the last one. What
    // counts is the net moves: a move made twice cancels out (order doesn't matter, every move is
    // its own inverse), so tapping A, B, A leaves only B: one move, for the count, the stars and
    // ranked (the page gets these, FlipTilesChange.moves), and the diamonds on the board.
    const netMoves = (): Move[] => {
      const net: Move[] = [];
      for (const { tile, kind } of steps.slice(1, at + 1)) {
        const i = net.findIndex((m) => same(m, { tile, kind }));
        if (i >= 0) net.splice(i, 1);
        else net.push({ tile, kind });
      }
      return net;
    };
    const full = () => netMoves().length >= maxMoves; // no more moves allowed in this game
    // The move is one of the net moves: making it again cancels it out
    const isRepeat = (move: Move) => netMoves().some((m) => same(m, move));
    // After a move: forget the moves that were undone (no going forward to them anymore). The same
    // tile pressed right after itself takes that press back (nothing to keep in the history);
    // otherwise the press is added, also when it cancels an earlier one (see netMoves).
    const record = (move: Move) => {
      steps = steps.slice(0, at + 1);
      if (at > 0 && same(steps[at], move)) steps.pop();
      else steps.push({ state: apply(steps[at].state, move), ...move });
      at = steps.length - 1;
    };
    let showing = false; // the solution is shown on the board
    const loaded = new Map<Ranking, SolutionTable>();
    const loadFailed = new Set<Ranking>(); // tables whose download failed (choosing again retries)
    // The solution shown; while hidden, the move count and Next move use the fewest forces one
    let chosen: Ranking = "fewestForces";
    const ranking = () => chosen;
    const plan = (): Move[] | null => loaded.get(ranking())?.solve(state) ?? null;

    // Tiles that change color turn over, the further from `origin` (the tile that was pressed),
    // the later: a small ripple
    let shown = 0;
    // The side each tile shows (.face-one: its shape and detail in a skin, skin.css): it changes
    // when the tile is edge-on, by a timer, not by a delayed CSS transition. A transition of the
    // shape (a picture from a CSS variable) starts over whenever the tile is restyled mid-turn (the
    // mouse over it, say), so the shape came late. A tile turned again before then: its timer
    // replaced. (data-faces: this board's tiles have them; boards drawn elsewhere don't.)
    this.dataset.faces = "";
    const faceTimers = new Map<HTMLElement, number>();
    for (const tile of tiles) tile.classList.toggle("face-one", tile.classList.contains("one"));
    // Moves marked on the board by the page (setMarks), shown when the solver's aren't
    let pageMarks: Move[] = [];
    const draw = (origin = CENTER) => {
      const moves = plan();
      const marked = showing ? moves : pageMarks;
      const flips = new Set(marked?.filter((m) => m.kind === "flip").map((m) => m.tile));
      const forces = new Set(marked?.filter((m) => m.kind === "force").map((m) => m.tile));
      // The moves made so far (net: see netMoves), marked on their tiles (a gold diamond = flipped,
      // a red one = forced, like the hints), so the player sees what to press again to undo one
      const made = netMoves();
      const madeFlips = new Set(made.filter((m) => m.kind === "flip").map((m) => m.tile));
      const madeForces = new Set(made.filter((m) => m.kind === "force").map((m) => m.tile));
      // (edge-on: the flash, then half the turn, after the tile's ripple delay; the times from the CSS)
      const timing = getComputedStyle(this);
      const edgeOn = cssMs(timing, "--flash-time") + cssMs(timing, "--flip-time") / 2;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      tiles.forEach((tile, k) => {
        const one = ((state >>> k) & 1) === 1;
        if ((((shown ^ state) >>> k) & 1) === 1) {
          const distance = Math.abs(Math.floor(k / 5) - Math.floor(origin / 5)) + Math.abs((k % 5) - (origin % 5));
          tile.style.setProperty("--flip-delay", `${distance * RIPPLE_MS}ms`);
          tile.classList.remove("flipping");
          void tile.offsetWidth; // restart the animation, also when it is still running
          tile.classList.add("flipping");
          clearTimeout(faceTimers.get(tile));
          if (still) tile.classList.toggle("face-one", one);
          else faceTimers.set(tile, window.setTimeout(() => {
            faceTimers.delete(tile);
            tile.classList.toggle("face-one", one);
          }, distance * RIPPLE_MS + edgeOn));
        } else if (!faceTimers.has(tile)) {
          tile.classList.toggle("face-one", one); // (not turning: its side as it is)
        }
        tile.classList.toggle("one", one);
        tile.classList.toggle("flip", flips.has(k));
        tile.classList.toggle("force", forces.has(k));
        tile.classList.toggle("flipped", madeFlips.has(k));
        tile.classList.toggle("forced", madeForces.has(k));
      });
      shown = state;
      back.disabled = at === 0;
      forward.disabled = at === steps.length - 1;
      reset.disabled = steps.length === 1;
      moveNumber.textContent = `Move ${made.length} / ${maxMoves}`;
      this.classList.toggle("full", full());
      // Solved! once a move has solved the board (not for a board that starts out solved),
      // after the slowest tile has turned over
      const solvedNow = at > 0 && isSolved(state);
      let celebrateIn = 0;
      if (solvedNow && !this.classList.contains("is-solved")) {
        // The light wave starts once the slowest tile has turned over; Solved! comes when the
        // wave is STAMP_SHARE of the way (the times in ms, from the CSS: flip-tiles.css)
        const slowest = Math.max(0, ...tiles.map((t) => parseFloat(t.style.getPropertyValue("--flip-delay")) || 0));
        const css = getComputedStyle(this);
        const ms = (name: string) => cssMs(css, name);
        const solvedDelay = slowest + ms("--flash-time") + ms("--flip-time");
        const stampDelay = Math.round(solvedDelay + STAMP_SHARE * ms("--wave-length"));
        this.style.setProperty("--solved-delay", `${solvedDelay}ms`);
        this.style.setProperty("--stamp-delay", `${stampDelay}ms`);
        celebrateIn = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : stampDelay;
        stopWires = playWires(runes, {
          delay: solvedDelay,
          waveLength: ms("--wave-length"),
          lightTime: ms("--light-time"),
          settleTime: ms("--settle-time"),
        });
      } else if (!solvedNow) {
        stopWires();
        stopWires = () => {};
      }
      this.classList.toggle("is-solved", solvedNow);
      this.classList.toggle("all-one", solvedNow && state !== 0); // solved all yellow
      solvedText.textContent = solvedNow ? "Solved!" : "";
      // Tell the page: the moves on the board now (after undoing, cancelling and going back),
      // and whether they solved it. The app's level screen counts its stars from this.
      const detail: FlipTilesChange = {
        moves: made,
        solved: solvedNow,
        celebrateIn,
      };
      this.dispatchEvent(new CustomEvent("flip-tiles-change", { detail }));
      if (next) next.disabled = !showing || !moves || moves.length === 0 || full(); // only with a solution shown
      // Only while a solution is shown, and not for a solved board
      if (!status) return;
      if (!showing || isSolved(state)) status.textContent = "";
      else if (!moves) {
        status.textContent = loadFailed.has(ranking())
          ? "The solution could not be loaded. Reload the page to try again."
          : "Loading the solution…";
      } else {
        const nForces = forces.size;
        status.textContent = `Solvable in ${count(moves.length, "move")}` +
          (nForces ? `, of which ${count(nForces, "force")}` : "") + ".";
      }
    };

    // The table for the current ranking, downloaded the first time it is needed
    const ensureTable = () => {
      const wanted = ranking();
      if (loaded.has(wanted)) return;
      loadFailed.delete(wanted); // trying (again): show "Loading" instead of the error
      draw();
      loadTable(wanted)
        .then((table) => loaded.set(wanted, table))
        .catch(() => loadFailed.add(wanted))
        .finally(() => draw());
    };

    // Press a tile: flip its cross, or force only that tile
    const allowForce = this.dataset.allowForce !== "false";
    // (Returns whether the move was made.)
    const maxForces = Number(this.dataset.maxForces ?? Infinity);
    const press = (k: number, force: boolean) => {
      if (force && !allowForce) return false; // flips only in this game
      const move: Move = { kind: force ? "force" : "flip", tile: k };
      // The most moves in a game: go back or start over first (or take one of them back)
      if (full() && !isRepeat(move)) return false;
      // All forces in use: take one back first (forcing that tile again is allowed). Tell the page.
      if (force && !isRepeat(move) && netMoves().filter((m) => m.kind === "force").length >= maxForces) {
        this.dispatchEvent(new CustomEvent("flip-tiles-no-forces-left"));
        return false;
      }
      state = apply(state, move);
      record(move);
      draw(k);
      // (for the app's sounds: a tile was pressed, see sound.ts)
      this.dispatchEvent(new CustomEvent("flip-tiles-press", { detail: move, bubbles: true }));
      return true;
    };

    // With a mouse: click flips, right click or shift click forces. On a touch screen: a tap
    // flips, a tap and hold forces; moving the finger (to scroll) does neither.
    // A tap counts when the finger lifts (pointerup), not on the click that follows: when taps
    // come fast, or the next finger lands before the last one lifted, phones (iOS above all)
    // leave out some of those clicks, and the taps were lost. The click a tap still makes is
    // then skipped. (A click without a touch first, from a mouse or the keyboard, still counts.)
    // Several fingers at once work too: each tile follows its own finger, and the taps are made
    // one after the other, in the order the fingers lift (events never run at the same time).
    let lastTouch = -Infinity; // when a touch last pressed or held a tile (ms, performance.now)
    // (the player's own presses: only those the page allows, see canPress)
    const pressTile = (k: number, force: boolean) => this.canPress(k, force) && press(k, force);
    tiles.forEach((tile, k) => {
      let holdTimer: number | undefined;
      let start = { x: 0, y: 0 };
      let touching = false; // a touch is down on this tile, and may still become a tap
      const cancelHold = () => {
        clearTimeout(holdTimer);
        holdTimer = undefined;
        tile.classList.remove("holding");
      };
      tile.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") return;
        touching = true;
        start = { x: e.clientX, y: e.clientY };
        // No hold to force: in a flips-only game, or when the page doesn't allow a force here now
        // (then the tile doesn't shrink as if it would)
        if (!allowForce || !this.canPress(k, true)) return;
        tile.classList.add("holding");
        holdTimer = window.setTimeout(() => {
          cancelHold();
          touching = false; // (the hold is the move: lifting the finger adds no flip)
          lastTouch = performance.now();
          if (pressTile(k, true)) navigator.vibrate?.(30); // a small buzz, where phones support it
        }, HOLD_MS);
      });
      tile.addEventListener("pointermove", (e) => {
        if (touching && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
          touching = false; // a swipe or a scroll, not a tap
          cancelHold();
        }
      });
      tile.addEventListener("pointerup", (e) => {
        cancelHold();
        if (e.pointerType === "mouse" || !touching) return;
        touching = false;
        lastTouch = performance.now();
        pressTile(k, false);
      });
      const endTouch = () => {
        touching = false;
        cancelHold();
      };
      tile.addEventListener("pointercancel", endTouch); // (the browser took the touch, to scroll)
      tile.addEventListener("pointerleave", (e) => {
        // (a finger lifting also leaves the tile: after its pointerup, so nothing is lost)
        if (e.pointerType === "mouse") cancelHold();
      });
      tile.addEventListener("click", (e) => {
        if (performance.now() - lastTouch < 800) return; // a touch's click: already counted
        pressTile(k, e.shiftKey);
      });
      // Right click forces. A long press on a touch screen also opens this menu on some phones
      // (Android): there, the hold does the forcing, so only stop the menu.
      tile.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (holdTimer === undefined && !touching && performance.now() - lastTouch >= 800) pressTile(k, true);
      });
    });

    // A random board that can be solved with flips alone: random flips on a solved board. As
    // in the Python GUI, keep trying until the shown solution has no forces either.
    const scramble = () => {
      for (let tries = 0; tries < 1000; tries++) {
        state = 0;
        for (let k = 0; k < N; k++) if (Math.random() < 0.5) state ^= MASKS[k];
        const moves = plan();
        if (!isSolved(state) && (!moves || moves.every((m) => m.kind === "flip"))) break;
      }
    };
    // Scramble and Clear start a new game
    this.querySelector(".scramble")?.addEventListener("click", () => {
      scramble();
      newGame(state);
      draw();
    });
    this.querySelector(".clear")?.addEventListener("click", () => {
      newGame(0);
      draw();
    });

    // Back and forward through the moves; the ripple starts at the tile of the move that is
    // undone or redone
    back.addEventListener("click", () => {
      if (at === 0) return;
      const { tile } = steps[at];
      state = steps[--at].state;
      draw(tile);
    });
    forward.addEventListener("click", () => {
      if (at === steps.length - 1) return;
      state = steps[++at].state;
      draw(steps[at].tile);
    });
    // Back to the board the game started with, as a fresh start
    reset.addEventListener("click", () => {
      newGame(initial);
      draw();
    });
    // Next move plays the forces first, then the flips: the single tiles are fixed up front, so
    // the flips at the end turn the board one color all at once. Moves can be done in any
    // order, so this doesn't make the solution any longer.
    next?.addEventListener("click", () => {
      const moves = plan();
      if (!moves?.length || full()) return;
      const move = moves.find((m) => m.kind === "force") ?? moves[0];
      state = apply(state, move);
      record(move);
      draw(move.tile);
    });
    // The switch: hide the solution, or show one of the two
    for (const button of rankingButtons) {
      button.addEventListener("click", () => {
        const choice = button.dataset.ranking!;
        showing = choice !== "hide";
        if (showing) chosen = choice as Ranking;
        rankingButtons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        ensureTable();
        draw();
      });
    }

    // Start downloading the table once the widget is (nearly) in view; without the solver,
    // there is nothing to download
    if (rankingButtons.length) {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          ensureTable();
        }
      }, { rootMargin: "300px" });
      observer.observe(this);
    }

    // For the page: marks, moves and Reset (see FlipTilesControls)
    this.hideSolved = () => {
      stopWires();
      stopWires = () => {};
      this.classList.remove("is-solved", "all-one");
      solvedText.textContent = "";
    };
    this.setMarks = (moves) => {
      pageMarks = moves;
      draw();
    };
    this.playMove = (move) => press(move.tile, move.kind === "force");
    this.showMove = (move) => {
      state = apply(state, move);
      record(move);
      draw(move.tile);
    };
    this.resetGame = () => reset.click();
    // A game played before: the start board, with its moves ready for the forward button
    this.setHistory = (moves) => {
      newGame(initial);
      for (const m of moves) steps.push({ state: apply(steps[steps.length - 1].state, m), ...m });
      shown = state; // no turning over: the board is as it was
      draw();
    };

    // The start board: the given one, or a random one. It appears as it is, without turning over.
    if (this.dataset.start !== undefined) state = Number(this.dataset.start);
    else scramble();
    newGame(state);
    shown = state;
    draw();
  }
}

if (!customElements.get("flip-tiles")) customElements.define("flip-tiles", FlipTiles);
