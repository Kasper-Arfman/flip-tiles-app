// Animations: a board solved (solved.html). Tiles flipped, and the solve: the
// flash, the lit sheet, the wires and Solved!, each of which can be switched off to find the one
// that costs the frames on a phone.
import { createFlipTiles } from "../../game/createFlipTiles";
import "../../game/FlipTilesElement";
import { animationPage, type Play, type Scene } from "./harness";

// The tiles a flip of tile k changes (itself and its 4 neighbours), as bits
function flipBits(k: number) {
  const r = Math.floor(k / 5), c = k % 5;
  let bits = 1 << k;
  if (r > 0) bits |= 1 << (k - 5);
  if (r < 4) bits |= 1 << (k + 5);
  if (c > 0) bits |= 1 << (k - 1);
  if (c < 4) bits |= 1 << (k + 1);
  return bits;
}
const randomTile = () => Math.floor(Math.random() * 25);

// A board, then the tiles pressed one by one, `gap` ms apart (after a short pause to see it)
function presses(name: string, gap: number, start: () => { board: number; presses: number[] }): Scene {
  let planned = start();
  return {
    name,
    length: 400 + planned.presses.length * gap + 3500,
    play: async ({ stage, wait, slow }: Play) => {
      planned = start();
      // (as a string, tile k its k-th digit: a number's first binary digit would be the top-left tile)
      const board = Array.from({ length: 25 }, (_, k) => (planned.board >>> k) & 1).join("");
      const element = createFlipTiles({ start: board, solver: false, newGame: false, maxMoves: 10 });
      stage.replaceChildren(element);
      if (!await wait(400)) return;
      for (const k of planned.presses) {
        element.querySelector<HTMLElement>(`.tile[data-tile="${k}"]`)!.click();
        slow();
        if (!await wait(gap)) return;
      }
    },
  };
}

animationPage("solved", [
  presses("Solve: one flip", 0, () => {
    const k = randomTile();
    return { board: flipBits(k), presses: [k] };
  }),
  presses("Solve: three flips", 700, () => {
    const keys = [randomTile(), randomTile(), randomTile()].filter((k, i, all) => all.indexOf(k) === i);
    return { board: keys.reduce((b, k) => b ^ flipBits(k), 0), presses: keys };
  }),
  // (two tiles apart from the flips, so it never solves)
  presses("Flips (no solve)", 900, () => ({ board: 1 << 0 | 1 << 24, presses: [12, 6, 18, 12] })),
], [
  { id: "wires", name: "Wires", hide: ".runes" },
  { id: "flash", name: "Flash", hide: ".tile::before" },
  { id: "lit", name: "Lit sheet", hide: ".tile::after" },
  { id: "stamp", name: "Solved!", hide: ".solved" },
]);
