// The tutorial's steps in Beta, all its four levels (guided: level.ts): the player's first real
// puzzles, with a safety net.
//   Beta 1: two plus signs apart from each other: two flips, and the board is green
//   Beta 2: two flips at the edge, each only part of a plus sign: it ends yellow. A popup first says
//           that either color can be the one to aim for
//   Beta 3 and 4: two plus signs that overlap. Which color they end in isn't said anymore
// A wrong tile flips, a popup says so, and it flips back. After HELP_AFTER wrong tiles the hand
// shows a right one, until the next right flip: nobody gets stuck here.
import type { FlipTilesChange, FlipTilesControls } from "../game/FlipTilesElement";
import type { Move } from "../game/flipTiles";
import { TIERS, type Level } from "../levels/levels";
import { onlyButtonsClose, popup } from "./codex";

const HELP_AFTER = 2; // wrong tiles, before the hand shows a right one
const TIPS = [ // after a wrong tile, per level
  "Look for the plus signs, and tap the middle of one.",
  "At the edge, a flip is only part of a plus sign. Can you spot them?",
  "Two plus signs can overlap and cancel each other. Can you spot them?",
  "Two plus signs overlap here, and one of them is cut off by the corner.",
];
const LOOK_MS = 900; // the wrong flip is seen this long before the popup covers it

// The tutorial's hand, the way casual games draw it: a white cartoon hand with a dark outline,
// tilted a little, so it shows on any tile color (the dark skins included). Its outline is the
// "hand-pointer" icon of Font Awesome Free 6.7.2 (fontawesome.com, icons licensed CC BY 4.0)
// without the lines on its palm, plus short lines between the fingers and a soft shade on the
// palm's side. Its fingertip is at (168, 0) of its 448 x 512, and it is turned around that point.
export const HAND = `<svg class="touch-finger" viewBox="0 0 448 512" aria-hidden="true">
  <g transform="rotate(-18 168 0)" stroke="#1b1d22" stroke-linecap="round" stroke-linejoin="round">
    <path fill="#ffffff" stroke-width="40" paint-order="stroke"
      d="M128 40c0-22.1 17.9-40 40-40s40 17.9 40 40l0 148.2c8.5-7.6 19.7-12.2 32-12.2c20.6 0 38.2 13 45 31.2c8.8-9.3 21.2-15.2 35-15.2c25.3 0 46 19.5 47.9 44.3c8.5-7.7 19.8-12.3 32.1-12.3c26.5 0 48 21.5 48 48l0 48 0 16 0 48c0 70.7-57.3 128-128 128l-16 0-64 0-.1 0-5.2 0c-5 0-9.9-.3-14.7-1c-55.3-5.6-106.2-34-140-79L8 336c-13.3-17.7-9.7-42.7 8-56s42.7-9.7 56 8l56 74.7L128 40z" />
    <path fill="#dfe3ea" stroke="none"
      d="M392 256c13 4 24 16 24 32l0 112c0 50-30 90-74 106c26-28 40-62 40-106l0-112c0-14 4-26 10-32z" />
    <path fill="none" stroke-width="16" d="M208 200l0 64M285 214l0 52M368 236l0 34" />
  </g>
</svg>`;

// What to do, over the board, per level (one short line)
// (the colors' names bold, in the tiles' own colors: the skin's)
const GREEN = `<strong class="tile-zero">green</strong>`;
const YELLOW = `<strong class="tile-one">yellow</strong>`;
export const PRACTICE_GOALS = [GREEN, YELLOW, "one color", "one color"].map((c) => `Flip the whole board ${c}.`);

// Guide the player on this level's board; returns whether a press is allowed now (not while a wrong
// flip is being taken back)
export function practise(element: HTMLElement, widget: HTMLElement & FlipTilesControls, level: Level, tip = TIPS[level.number - 1]): () => boolean {
  let flipped: number[] = []; // the tiles flipped now
  let wrong = 0; // wrong tiles so far
  let busy = false; // a wrong flip is on the board, until it has flipped back

  // The hand over a tile still to flip
  const hand = document.createElement("div");
  hand.className = "touch-guide tap";
  hand.hidden = true;
  hand.setAttribute("aria-hidden", "true");
  hand.innerHTML = `<span class="touch-ring"></span>${HAND}`;
  widget.querySelector(".board")!.append(hand);
  const showHand = () => {
    const target = level.solutionFlips.find((k) => !flipped.includes(k))!;
    hand.style.setProperty("--x", `${((target % 5) + 0.5) * 20}%`);
    hand.style.setProperty("--y", `${(Math.floor(target / 5) + 0.5) * 20}%`);
    hand.hidden = false;
  };

  widget.addEventListener("flip-tiles-change", (e) => {
    flipped = (e as CustomEvent<FlipTilesChange>).detail.moves.map((m) => m.tile);
  });
  widget.addEventListener("flip-tiles-press", (e) => {
    if (busy) return; // (the flip back, below)
    const move = (e as CustomEvent<Move>).detail;
    // (this comes after the change: a right tile is flipped now; pressed a second time it isn't
    // anymore, which is as wrong as any other tile)
    if (level.solutionFlips.includes(move.tile) && flipped.includes(move.tile)) {
      hand.hidden = true;
      return;
    }
    busy = true;
    wrong++;
    window.setTimeout(() => {
      if (!element.isConnected) return;
      tell("Hmm, that doesn't seem right", tip, "Try again", () => {
        if (!element.isConnected) return;
        widget.playMove(move); // (the same move again cancels it)
        busy = false;
        if (wrong >= HELP_AFTER) showHand();
      });
    }, LOOK_MS);
  });

  // (once the screen is shown)
  if (level.tier === TIERS[1].id && level.number === 2) window.requestAnimationFrame(() => {
    if (element.isConnected) tell("Green or yellow?", `Some puzzles are solved green. Some are solved yellow.
      Part of the challenge is to figure out which color to aim for.`, "Got it");
  });
  return () => !busy;
}

// A popup that only its button closes; `then` runs after it
export function tell(heading: string, text: string, button: string, then?: () => void, look = "") {
  const dialog = popup(`practice-dialog ${look}`, `<h2>${heading}</h2>`, `<p class="hint-dialog-text">${text}</p>
    <div class="dialog-buttons"><button type="button" class="primary got-it">${button}</button></div>`);
  onlyButtonsClose(dialog);
  dialog.querySelector(".got-it")!.addEventListener("click", () => dialog.close());
  if (then) dialog.addEventListener("close", then);
  return dialog;
}
