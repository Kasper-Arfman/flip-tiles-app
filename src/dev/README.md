# Developer tools

Pages for working on the game's looks, outside the game itself. Each folder holds a page and the
script behind it.

| Tool | Open with | What it is for |
| --- | --- | --- |
| [`animations/`](animations/) | `npm run animations` | the game's animations on their own, again and again, in slow motion if you like, with a count of stuttered frames (one page per kind: `solved.html`, ...) |
| [`colors/`](colors/) | `npm run colors` | designing a skin's two colors, shown live where players see them, with the contrast rules of `tests/unit/skins.test.ts` |

Both commands start the dev server and open the page. On the running dev server (`npm run dev`)
they are at `/src/dev/animations/` and `/src/dev/colors/`.

## Why they are not in the app

The game itself is a single-page app: one HTML page, `index.html` at the top of the project,
whose screens are built in TypeScript (`src/screens/`) and switched by the address after the `#`
(`src/nav.ts`). The build starts from that page alone, so these pages, and everything only they
use, never reach players. They use the game's own code and styles, so what you see here is what
players see.

More in [the setup guide](../../docs/developer/setup.md).
