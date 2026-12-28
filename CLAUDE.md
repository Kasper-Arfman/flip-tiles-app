# Flip Tiles app

A mobile app (Android + iOS) of the 5x5 tile-flip puzzle: a Vite + TypeScript web app, wrapped
with Capacitor. See docs/index.md for the documentation (commands: docs/developer/setup.md) and docs/structure.md for the file layout.

## The puzzle

A 5x5 board of green (0) and yellow (1) tiles; solved when all tiles have one color. Two moves:
a **flip** changes a tile and its 4 neighbours (cut off by the edges), a **force** changes only
that tile. Order doesn't matter and every move is its own inverse, so making the same move twice
cancels it (the widget counts moves that way; its history keeps every tap for Back, except the
same move twice in a row, which drops out).

## Origin

The game was built for the website (`../astro-website`): `src/components/FlipTiles.astro` (an
Astro component) and `src/lib/flipTiles.ts`, used in the post `src/content/learning/flip_tiles.mdx`.
This app is a port: the Astro markup became `src/game/createFlipTiles.ts`, the component's
`<style>` became `src/game/flip-tiles.css` (plus the site's global button style), and its
`<script>` became `src/game/FlipTilesElement.ts`. Changes made here can be carried back to the
website, and the other way round.

## Solution tables

`scripts/solve/out/5x5_moves.bin.gz` and `5x5_flips.bin.gz` hold, for every board, the
first move of an optimal solution (one byte: bits 0-4 the tile index 5r + c, bit 5 = force,
25 = solved). Only the first half (2^24 boards) is stored: a board and its color inverse share
their move. They are not in git: `python scripts/solve/5x5.py` makes them (under a minute; with
`--check` it confirms they are byte for byte the tables the levels were made with). Only
`scripts/curate-levels.mjs` reads them; the app doesn't ship them.

`scripts/solve/out/6x6_moves.bin` (32 GiB, uncompressed) is the same for 6x6: one byte per board
below 2^35 (tile 35 green), bits 0-5 the tile index 6r + c, bit 6 = force, 36 = solved.
`python scripts/solve/6x6.py` builds it (numpy + numba, an hour or more, stoppable and resumable
at any moment); `--board` looks up one board, `--test` checks the code on 4x4 and 5x5. It's for
finding 6x6 puzzles (Digamma, a possible 6x6 campaign), not used by the app.

Bit order: in this code and in the tables, tile k (row by row from the top left) is **bit k**
(the top-left tile is the lowest bit). A `start` option such as `0b01000_11100_...` is read
with its first digit as the top-left tile, and converted.

## Notes

- Every change that players or testers would notice goes into `WHATSNEW.md`, under the next
  release, in the same commit: a line for the store text and a line on what to test.

- Test in the browser with `npm run dev`; the tile presses, tap-and-hold to force, and the
  animations behave the same in the native web view.
- iOS builds need a Mac with Xcode; Android builds work on Windows with Android Studio.
