# The project, file by file

What each file is for, and how they relate. Read the source in roughly this order: the game
(`src/game/`), the levels and progress, the screens, then ranked mode and money. Back to
[the documentation](index.md).

## How it fits together

```
index.html ─► src/main.ts ─► a screen (src/screens/*) ─► the board (src/game/*)
                 │                 │
                 │                 ├─► what the player has: src/progress.ts (+ skins.ts, levels/)
                 │                 ├─► ranked mode: src/ranked/*  ─► the server: netlify/
                 │                 └─► money: monetization.ts, purchases.ts, ads.ts, adRewards.ts
                 └─► start-up: log.ts, sound.ts, the store and the ads
```

The game is a web app (Vite + TypeScript, no framework): each screen is a function that returns
an HTML element. Capacitor wraps the built web app (`dist/`) in the Android and iOS apps.

## The game itself: `src/game/`

| File | What |
| --- | --- |
| `flipTiles.ts` | the puzzle: board encoding (a 25-bit number), flips and forces, solving, reading the solution tables |
| `createFlipTiles.ts` | builds a `<flip-tiles>` board widget (its markup), with options |
| `FlipTilesElement.ts` | the widget's behaviour: taps and holds, moves, undo/redo, hint marks, animations |
| `flip-tiles.css` | the widget's look |

## Start-up and app-wide: `src/`

| File | What |
| --- | --- |
| `main.ts` | starts the app: loads what is saved, shows the screen the address asks for, starts the store and the ads |
| `nav.ts` | the screens' addresses (`#/tier/4`, `#/level/4/7`, ...) and going back |
| `progress.ts` | what the player has, saved on the device: stars, coins, hints, skins, which stages are open, the tutorial |
| `random.ts` | random orders that stay the same every time (the hints) |
| `levels/levels.ts`, `levels/levels.json` | the levels (made by `scripts/curate-levels.mjs`: don't edit the JSON by hand), grouped in stages, and each stage's bonus levels |
| `skins.ts` | the colors (skins) and tile shapes sold in the shop, and putting a look on |
| `sound.ts` | the sounds, made in code (Web Audio), and the sound on/off setting |
| `log.ts` | a small log on the device (errors, purchases), shown on the debug screen |
| `selfCheck.ts` | checks every level against its stored solutions (unit tests, and the debug screen on a phone) |
| `buildFlags.ts` | the two build switches: `DEV_MODE` and `TEST_BUILD` (both `false` for a release) |
| `sw.js` | the service worker: the web version plays offline |
| `styles/` | the look of every screen. `index.css` says what is where: `tokens.css` (the colors, shadows and fonts used everywhere), `base.css`, `skin.css`, `components/` (buttons, icons, top bar, popups, forces, the result) and `screens/` (one file per screen, named as in `src/screens/`). A color used by one screen only is at the top of that screen's file |
| `globals.d.ts` | types for the build's constants (`__APP_VERSION__`, `__BUILD__`) |

## Developer tools: `src/dev/`

Pages for designing, only on the dev server (the build leaves them out; see
[setup](developer/setup.md) and `src/dev/README.md`). Each folder holds a page and the script
behind it.

| Folder | What |
| --- | --- |
| `animations/` | the animation pages (`npm run animations`): one per kind (`solved.html`, ...), the game's animations on their own, again and again; `harness.ts` is what they share |
| `colors/` | the color lab (`npm run colors`): two color pickers, a skin's colors shown where players see them |

## Money: `src/`

| File | What |
| --- | --- |
| `monetization.ts` | **every number about money**: hint cost, coin packs, bonuses, how ads pay, the AdMob ids |
| `purchases.ts` | buying coin packs through the App Store and Google Play (native apps only) |
| `ads.ts` | rewarded video ads (Google AdMob), consent, and a pretend ad in test builds |
| `adRewards.ts` | the rules of ads: welcome and daily bonus, the stack of 3, the daily limit |

## The screens: `src/screens/`

| File | What |
| --- | --- |
| `ui.ts` | shared pieces: the top bar, stars, coins, locks, notices |
| `home.ts`, `homeArt.ts` | the home screen (stages, Ranked, coins, round buttons) and its background art |
| `tier.ts` | a stage's levels, in groups |
| `level.ts` | a level: goals, hints, the board, the result |
| `practice.ts` | the tutorial's help on Beta 1 and 2 (the popups, the hand) |
| `replayDialog.ts` | the popup that replays your best solves |
| `flipsWarning.ts` | the warning before a very hard flips-only level |
| `codex.ts` | the Codex (draw a pattern, see its solution), and the shared `popup()` |
| `shop.ts` | the shop: your look, colors and shapes, mystery boxes |
| `topUp.ts` | getting coins: the Top up popup (video, packs) and *Watch an ad?* |
| `howToPlay.ts` | the rules |
| `ranked/` | ranked mode's screens, a file each: `lobby.ts`, `play.ts` (a game), `leaderboard.ts`; and `players.ts` (medals, Compare, reporting), `dialogs.ts` (name, leave, reset), `lesson.ts` (the first visit), `shared.ts`; `index.ts` lists what the rest of the app uses |
| `debug.ts` | the debug screen (tap the version 5 times): build info, store, ads, log, test tools |

## Ranked mode: `src/ranked/` and `netlify/`

| File | What |
| --- | --- |
| `ranked/puzzles.ts` | makes random puzzles of an exact difficulty |
| `ranked/rules.ts` | the rules, shared by the app and the server: time limit, scores, checking a game |
| `ranked/ranked.ts` | the player's ranked games on the device |
| `ranked/unlock.ts` | which difficulties are open (each with a stage) |
| `ranked/online.ts` | sending games to the server and fetching the leaderboards |
| `netlify/leaderboard.ts` | the server's logic: storing games, working out the leaderboards |
| `netlify/functions/ranked.mts`, `netlify.toml` | the Netlify Function that serves it at `/api/ranked/*` |
| `netlify/functions/ranked-rebuild.mts` | the workhorse, every minute: the queue into the leaderboards |
| `netlify/backup.ts`, `netlify/backupJob.ts` | the daily backups and restoring one; `functions/ranked-backup.mts` (the schedule) starts `functions/ranked-backup-background.mts` (the work) |

## Scripts: `scripts/` (run with `npm run ...`)

| File | Command | What |
| --- | --- | --- |
| `solve/5x5.py` | `python scripts/solve/5x5.py` (needs numpy) | the two solution tables, `5x5_moves` and `5x5_flips`, in `scripts/solve/out/` (not in git: run it once after cloning): for every board, the first move of an optimal solution; `--check` confirms they are byte for byte the tables the levels were made with |
| `solve/6x6.py` | `python scripts/solve/6x6.py` (needs numpy and numba) | `6x6_moves.bin` (32 GiB) in `scripts/solve/out/`: the first move of a fewest-moves solution for every 6x6 board, for finding 6x6 puzzles; an hour or more, and it can be stopped and continued at any moment. `--board` looks up one board, `--test` checks the code on 4x4 and 5x5 |
| `curate-levels.mjs` | `curate` | picks the levels from all boards (reads the tables above) |
| `make-icons.mjs` | `icons` | the app icons and splash screens from `public/icon.svg` |
| `sync-version.mjs` | (in `sync`) | the version from `package.json` into both native projects |
| `release-check.mjs` | `release-check` | refuses a release with test settings or placeholders left |
| `android-live.mjs` | `android:live`, `android:tunnel` | the app on your phone with live reload |
| `seed-leaderboard.mjs` | `seed` | made-up players on the local test leaderboards |
| `promo-codes.mjs` | `promo-codes` | makes and lists promo codes (such as the testers') |

## Tests

| Folder | What |
| --- | --- |
| `tests/unit/` | unit tests (Vitest): the game, levels, progress, purchases, ads, ranked, the leaderboard server; `helpers.ts` and `setup.ts` start a fresh app for each |
| `tests/e2e/` | end-to-end tests (Playwright): the built game played in a browser, as a player would; `saves/` holds the levels of old releases, to test that their saves still load |

## Everything else

| Path | What |
| --- | --- |
| `public/` | Vite's folder of files the website serves as they are, at a fixed address (not "public" as in not secret: all of git is as visible): the web icons and manifest, `privacy.html` and `support.html` (the stores link to them), `app-ads.txt` (the ad network looks for it there), the final challenge's pictures. Pictures the code imports instead live in `src/`, where the build gives them new names so phones always get the latest |
| `store-assets/` | not part of the game: what goes to the app stores and into the native apps (see its README): the icon and splash sources (`icons/`), screenshots and graphics (`android/`, `ios/`), the coin pack pictures (`coin-packs/`), the store texts (`listing/`) |
| `android/`, `ios/` | the native projects (made by Capacitor, kept in git: permissions, ad ids, signing) |
| `capacitor.config.ts` | the app id and name |
| `vite.config.ts`, `tsconfig.json`, `playwright.config.ts` | build, TypeScript and smoke test settings |
| `.github/workflows/` | GitHub Actions: the checks on every push, and on a release the store builds and the website |
| `docs/` | this documentation (GitHub Pages) |
| `CLAUDE.md` | notes on the puzzle and the project's origin, for AI assistants |
| `TODO.md` | the current to-do list |
