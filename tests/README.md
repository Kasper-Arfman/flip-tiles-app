# Tests

Two kinds, each with its own tool:

| Folder | Kind | Tool | Run with | Takes |
| --- | --- | --- | --- | --- |
| [`unit/`](unit/) | **unit tests**: one piece of the code at a time (the puzzle's rules, the levels, the save data, purchases, ranked scoring, the leaderboard server), without a browser | [Vitest](https://vitest.dev) | `npm test` (`npm run test:watch` reruns them on every save) | seconds |
| [`e2e/`](e2e/) | **end-to-end tests** ("e2e"): the whole game, built, played in a real browser the way a player would, from the first tap to the end (the tutorial, a level, the shop, ranked, saves of old versions loading) | [Playwright](https://playwright.dev) | `npm run test:e2e` | about a minute |

Unit tests are many and fast, and say exactly what broke; end-to-end tests are few and slower,
and show the parts work together. The file names keep the two apart: Vitest runs the
`*.test.ts` files, Playwright the `*.spec.ts` files.

Both run on GitHub on every push (`.github/workflows/`). More in
[testing on the web](../docs/developer/testing/web.md).
