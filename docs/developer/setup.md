# Setting up

What to install, the first run, and the commands. Back to [the developer guide](../index.md).

## How the pieces fit together

```
src/  (TypeScript, HTML, CSS)
  │  Vite: type check, bundle
  ▼
dist/  (a plain static website)
  │  Capacitor: "cap sync" copies it in
  ▼
android/  and  ios/  (real native projects)
  │  Android Studio / Xcode: compile
  ▼
an app on a phone, showing dist/ in a full-screen web view
```

- **TypeScript** is JavaScript with types. The `tsc` compiler checks the types; it doesn't run
  anything.
- **Vite** is the dev server and bundler. `npm run dev` serves `src/` with instant reload, and
  `npm run build` writes the finished site to `dist/`.
- **Capacitor** turns the site into an app. The app is a native shell with a full-screen
  browser (a *web view*) that loads `dist/` from inside the app, not from the internet. It also
  gives JavaScript access to phone features (vibration, storage, sharing...) through plugins.
- **Android Studio** (Windows, Mac, Linux) and **Xcode** (Mac only) compile the native projects
  and install them on emulators and phones.

So most of the work is web work, tested in a desktop browser. The native tools are only needed
to check the app on a phone and to publish it.

## What to install

| Tool | Needed for | Status / notes |
|---|---|---|
| [Node.js](https://nodejs.org) (LTS) | everything: runs Vite, TypeScript, Capacitor | includes `npm` |
| [Git](https://git-scm.com) | version control | |
| [VS Code](https://code.visualstudio.com) | editing | TypeScript support is built in |
| [Android Studio](https://developer.android.com/studio) | building and running the Android app | brings its own Java (JDK), Android SDK and emulator, so don't install Java separately |
| Google Chrome | debugging the app on Android (`chrome://inspect`) | Edge works too (`edge://inspect`) |
| Mac + [Xcode](https://developer.apple.com/xcode/) | building the iOS app | not possible on Windows; a cloud build service (Codemagic, Ionic Appflow) can do it |

Check what you have from a terminal:

```sh
node --version    # v20 or newer
npm --version
git --version
```

**Setting up Android Studio:** install it with the default options, then open it once and let
the setup wizard download the Android SDK. To get an emulator: *More Actions → Virtual Device
Manager → Create device*, pick a phone (e.g. Pixel), and download a recent system image.

Optional VS Code extensions: *ESLint* and *Prettier* (code style), and the *Ionic* extension,
which can run Capacitor commands from a sidebar.

## First run

```sh
npm install       # once, and after package.json changes: downloads into node_modules/
npm run dev       # start the dev server
```

`npm run dev` prints two URLs:

- `Local: http://localhost:5173/`: open it in your browser.
- `Network: http://192.168.x.x:5173/`: the same app for other devices on your Wi-Fi.

Leave it running while you work. Saving a file updates the page right away. Stop it with
`Ctrl+C`.

### The animation pages

`npm run animations` (or `/src/dev/animations/` on the running dev server) lists a page per kind of
animation (Solved, ...). Each plays its animations on their own, again and again, so you can work
on them without playing a level. Save a CSS file and the next loop shows the change. Pick a scene,
slow motion (½× to ⅒×) and a skin; the choice stays in the address, so a refresh plays the same.
**Frames** counts the frames that came late while it played: 0 is smooth, red means it stuttered.
Open the Network address on your phone to measure there, where it matters. Developers call this a
*sandbox* or *component playground* (Storybook is the big tool for it); for our few animations,
pages of our own are enough. They are left out of the build, so players never see them.

A new page: `src/dev/animations/<kind>.html` (a copy of `solved.html`), its script beside it,
`src/dev/animations/<kind>.ts` with its scenes, given to `animationPage` (`harness.ts`: the bar,
slow motion, the frame count), and a link in that folder's `index.html`.

### The color lab

`npm run colors` (or `/src/dev/colors/` on the running dev server) is for designing a skin's colors.
Pick a skin to start from, then change its two colors with the pickers (or type a hex value): a
5x5 board in light mode, one in dark mode, the shop's 3x3 preview and the home screen all follow at
once. The numbers next to the pickers are the contrast rules of `tests/unit/skins.test.ts` (red: below the
rule). When you like it, copy the two hex values into `src/skins.ts`. Also left out of the build.

## Commands

| Command | What it does |
|---|---|
| `npm install` | download the dependencies into `node_modules/` |
| `npm run dev` | dev server with live reload, also reachable from your phone |
| `npm run animations` | the dev server, opened on the animation pages (below) |
| `npm run colors` | the dev server, opened on the color lab (below) |
| `npm run build` | type check, then build into `dist/` |
| `npm run preview` | serve the built `dist/` |
| `npm test` | the unit tests (`tests/unit/`), once; `npm run test:watch` keeps rerunning them |
| `npm run test:e2e` | the smoke tests (`tests/e2e/`): the built game in Edge |
| `npm run check` | type check, unit tests and smoke tests: run before handing out a version |
| `npm run sync` | write the version into the native projects, build, then copy `dist/` and plugins into `android/` and `ios/` |
| `npm run android` | sync, then open Android Studio |
| `npm run ios` | sync, then open Xcode (Mac only) |
| `npm run release` | the release check, `check`, then `sync`: refuses a test build or uncommitted changes |
| `npm run icons` | make the app icons and splash screens from `public/icon.svg` |
| `npm version patch` | raise the version (1.0.0 → 1.0.1) before an upload to the stores |
| `npm run curate` | pick the levels and write `src/levels/levels.json`, keeping the levels already released (`npm run curate -- --fresh` picks all anew: only before a first release) |

The scripts are defined in `package.json`. `cap` is the Capacitor command line; run it directly
with `npx cap ...` (e.g. `npx cap doctor` checks your Capacitor setup).

### Console commands for testing

While developing (`npm run dev`, `npm run serve`) and in test builds, the game has commands in the
browser's console (F12, the *Console* tab), to get to what you want to test without playing for it
(`src/devConsole.ts`). A release build doesn't have them.

| Command | What it does |
|---|---|
| `ft.help()` | the list of commands |
| `ft.unlockAll()` | every stage and every group of levels open (no stars given) |
| `ft.complete("epsilon")` | every star of a stage, by name or difficulty (`ft.complete(5)`); `ft.complete()`: every stage |
| `ft.unlockBonus("epsilon")` | the stage complete and its bonus levels bought; `ft.unlockBonus()`: every stage's |
| `ft.completeBonus(5)` | every bonus star of a stage (bought too); `ft.completeBonus()`: every stage's |
| `ft.coins(500)` | 500 more coins; `ft.coins(-100)`: 100 fewer |
| `ft.setCoins(0)` | exactly this many coins |
| `ft.clear("epsilon")` | a stage's stars gone, its bonus levels' too; `ft.clear()`: every star |
| `ft.status()` | a table of what is saved |
| `ft.clearPurchases()` | takes off the coins bought with real money and forgets the purchases (the next one counts as the first again) |
| `ft.reveal()` | replays the final challenge's reveal on the home screen, whatever the progress |
| `ft.mastered("gamma")` | replays a stage's turning Mastered (gives it and its bonus levels every star if needed) |

The screen is drawn again after each command. A stage completed this way pays its coin reward
on the home screen, as in the game. (In a phone app, the same commands work from Chrome's or
Safari's remote debugging of the web view, in a test build.)

## Glossary

- **npm**: Node's package manager. `package.json` lists the packages; `npm install` fetches them.
- **Web view**: a browser without an address bar, inside a native app.
- **Emulator**: a virtual phone running on your computer.
- **Gradle**: Android's build tool; Android Studio runs it for you.
- **App id** (`com.kasperarfman.fliptiles`): the app's unique name in the stores. It can't be
  changed after the first release.
