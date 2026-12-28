# Testing: the test branch

A whole new version tried out on real phones before players get it, with its own leaderboards.
Back to [the developer guide](../../index.md).

## The idea

The branch `test` is for big tests: merge the feature branches you want to try into it, put it
on your phone through Google Play's internal testing (or TestFlight), and play. Nothing reaches
the players:

- **The apps.** Internal testing (Play) and TestFlight builds only go to the testers you added.
- **The server.** A build of `test` talks to a server of its own,
  `https://test--fliptilespuzzle.netlify.app`, not the live site. Every Netlify deploy is a frozen
  copy with its own functions, and the live address only ever runs the deploy you published, so
  this one can't change anything for the players.
- **The leaderboards.** The data (Netlify Blobs) belongs to the whole site, but the server picks
  its store by its address: one with `--` in it uses the store `ranked-test`
  (`netlify/blobStore.ts`). The test leaderboards show the real players too (read from the live
  store, never written there) plus the games played on the test server.

Locked in three more ways, so nothing on a test deploy can reach the live data, also by mistake
(`tests/unit/deploySafety.test.ts`):

- The live store the test server reads is **read-only** (`readOnly` in `netlify/blobStore.ts`):
  a write from test code throws instead of changing the real leaderboards.
- The **backup job** (which can restore, so write everything) runs at the live address only; a
  test deploy's copy of it refuses.
- A test deploy is **marked as one in its own code** (`netlify/deploy.ts`, set by the website
  workflow). Published by mistake, it refuses the leaderboard requests (the apps show offline and
  keep their games on the phone: nothing is lost) and its schedules do nothing. Then publish the
  real deploy again (Netlify → *Deploys* → the last real one → *Publish deploy*). The release
  check makes sure the mark is never committed on.

When you're happy, merge `test` into `main`. The code has no setting to change back: a build is
pointed at the test server only when it is made *from the branch `test`* (the release workflows
set `VITE_SERVER_URL` then, `src/ranked/online.ts`). Built from `main`, the same code talks to the
live site, and your game shows the real leaderboards.

## Once: let the app reach the test server

Netlify can put every deploy but the live site behind a login (*visitor access*, often on by
default). A browser where you're logged in to Netlify gets through; the app can't, and then says
the leaderboards are offline (the server answers 401). On
[app.netlify.com](https://app.netlify.com): the site → *Project configuration → Access & security
→ Visitor access* (site protection): off for the deploys that aren't live. Anyone who knows the
test address can then open it; their games only reach the test store.

## Step by step

1. Bring the branches in (and set the version of the next release: *Version numbers* below):
   ```sh
   git checkout test
   git merge main              # first, so the test starts from the current version
   git merge some-feature      # each branch to try
   git push origin test
   ```
2. The test server: on GitHub, *Actions → Release website → Run workflow*, and pick the branch
   `test`. It puts the site at `https://test--fliptilespuzzle.netlify.app` (the same address every
   time; the run's summary says *test server*). **Never publish this deploy** on Netlify.
3. The app: *Actions → Release Android → Run workflow* from `test` (and *Release iOS* the same
   way). It goes to internal testing / TestFlight; the run's summary says it's a test build.
   (Or make a GitHub release *from the branch `test`*, marked *Set as a pre-release*: then all
   three run at once.)
4. Play it on your phone. Check what changed, and also what didn't: an old game, the shop, offline
   and back online.
5. Happy: merge `test` into `main`, then make the real release from `main`
   ([releasing](../deploy/web.md)).

Server first, then the app: publish the website release (with the new server) before the apps
reach players. Old apps keep working with a new server; a new app with the old server can't
(new names, medals). For a change to how the server stores its data, save a copy of the live
store first (`npm run blobs-copy -- save ranked <folder>`): the old server can't read the new
layout, so that copy is the way back.

## Version numbers

An app has two numbers:

- **The version** (1.1.3): what players see. You choose it, in `package.json` on `test`: the
  version the next release will have. It stays the same through all the tests.
- **The build number**: what the stores compare. Every upload needs a higher one than the last
  (Google Play takes each only once, also on internal testing). It takes care of itself: the
  workflow's run number (*Release Android #15*) plus 20000, so every run is one higher, test or
  release (`scripts/sync-version.mjs`).

For example, with 1.1.2 live (build 10102) and 1.1.3 coming:

| Upload | Version name | Build number |
| --- | --- | --- |
| test 1 (run #15) | 1.1.3-test.15 | 20015 |
| test 2 (run #16) | 1.1.3-test.16 | 20016 |
| the release, from `main` (run #17) | 1.1.3 | 20017 |

So players get 1.1.3, however many tests it took. A test build is *named* `-test` plus its run's
number (`1.1.3-test.16`): on Google Play (the release in internal testing, and the app's page on
your phone) and at the bottom of the game's home screen, so you can see at a glance which test
build you have: the newest is the highest number. Only the name; on iOS App Store Connect shows
1.1.3 (the game itself says -test and the iOS run's number), and its build numbers come from the
run the same way. (The website's test deploy has the number of its own run.) (*Re-run* of a run whose upload went through keeps its number, so Play
refuses it: start a new run instead.)

**Never promote a test build to production** (Play Console: internal testing → *Promote
release*). It talks to the test server: every player's games would go to the test leaderboards.
Players get a build made from `main`.

## A busy test server

To see how the leaderboards look and how fast the server is with many players, fill the test
server with made-up players (`scripts/seed-leaderboard.mjs`). They are sent like any app sends
its games, so the server checks every game as usual. In a terminal in the project folder:

```sh
SEED_SERVER=https://test--fliptilespuzzle.netlify.app npm run seed -- 1000
```

That takes about 3 minutes (1 to 4 games per leaderboard each, when seeding more than 200). Running it again replaces the same players (they are numbered), it
doesn't add more. To take them off again, add `--remove`:

```sh
SEED_SERVER=https://test--fliptilespuzzle.netlify.app npm run seed -- 1000 --remove
```

The script refuses any address without `--` in it, so it can never reach the real leaderboards.
(In PowerShell, set the address first: `$env:SEED_SERVER = "https://test--..."`, then
`npm run seed -- 1000`.)

## Good to know

- After the test, `test` can stay as it is: next time, start again at step 1 (`git merge main`
  first). Or start it fresh from `main`: `git checkout -B test main`.
- The website workflow runs the release check on `test` too: keep `TEST_BUILD` off there (the
  Android build of a pre-release skips that check).
- The browser version needs none of this: on the web the game talks to the site it came from, so
  opening the test address in a browser already plays against the test server.
