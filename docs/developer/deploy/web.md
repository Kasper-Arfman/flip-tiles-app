# Deploying: the web version and the leaderboards (Netlify)

Back to [the developer guide](../../index.md).

## Ranked mode: putting the leaderboards online

Ranked mode plays fully offline; only the online leaderboards need the server, a **Netlify
Function** (`netlify/functions/ranked.mts`, logic in `netlify/leaderboard.ts`) that keeps its data
in **Netlify Blobs**, Netlify's own storage. No database or other account is needed.

A function can't go online by dragging `dist/` onto Netlify Drop: the site must be deployed with
the Netlify command line (or from git). Once:

1. `npx netlify login` (opens the browser), then `npx netlify link` and pick your existing site.
2. `npx netlify deploy --prod`: builds the game (`netlify.toml` says how) and puts the site and the
   function online. Use this for every update from now on, instead of Drop.
3. In `src/ranked/online.ts`, set `SERVER_URL` to the site's address
   (`https://<your site>.netlify.app`): the apps send their games there (the web version uses its
   own address). `npm run release-check` refuses a release until this is set.
4. Check it: open `https://<your site>.netlify.app/api/ranked/leaderboard?board=overall` in a
   browser. It should answer `{"board":"overall","entries":[],...}`.

### Promo codes

Anyone can enter a promo code at the top of the debug screen (the version on the home screen,
tapped 5 times), once they have joined the leaderboards. Each code gives a *reward*; so far there
is one, `tester`: the player's name is underlined in blue on every leaderboard, and they get 500 coins
(`REWARD_COINS` in `src/monetization.ts`), once per phone, however many codes they enter. Taking the
reward away doesn't take the coins back. (A new kind of
reward: `REWARDS` in `netlify/leaderboard.ts` says what to add.)

Only you can make codes, with a password that only you and the server know. Once:

1. `npm run promo-codes -- setup` makes a long random password, keeps it in the file `.env` (on this
   computer only: git ignores it) and shows it.
2. On Netlify: the site → *Project configuration → Environment variables → Add a variable*, key
   `RANKED_ADMIN_TOKEN`, value that password, for *Production* and for *Deploy Previews*: a release
   starts as a draft, which keeps the settings it was made with when you publish it. It works from
   the next deploy on.

Never share the password or `.env`: with it, anyone can make codes and hide names. Leaked? Delete its
line from `.env` and do both steps again.

Then:

| Command (after `npm run promo-codes --`) | What |
| --- | --- |
| `tester Anna` | a code for Anna, in a message ready to send (`tester Anna Bob "Jan P"`: one each) |
| `tester 20` | 20 codes without names |
| `tester 1 --uses 50` | one code for everyone, for up to 50 devices |
| `list` | all codes (for whom, used by which players), and every player with a look |
| `find "Player Name"` | everyone called that, each with their player id |
| `remove <player id>` | that player's looks gone, also the one for mastering the game |
| `restore <player id>` | and back again |
| `remove FLIP-XXXX-XXXX` | the code gone, and its reward from everyone who used it |
| `backups` | the days there is a backup of (see *Backups* below) |
| `restore-backup 2026-12-18` | everything back as it was that day |

The names after `tester` are only a note for you; `remove` and
`restore` need the player id (made from their device's own id; `list` and `find` show it), so a
typo in a name can never change the wrong player. A removal shows on the leaderboards within a minute or two.

A code can be entered for half a year (`--days 30` for another time) and works on 3 devices
(`--uses`). The reward itself doesn't end. A player who resets their ranked progress keeps it: the
app enters the code again.

What can't be prevented: the app reports its own bonus stars, so a cheater can claim all 5000. `remove`
takes the look away, but someone who then starts over as a new player can claim it again.

With `--local` at the end, all of this works on your own computer's test server (`npm run serve`).
To try it on your computer (`npm run serve`) or on a draft deploy: the codes `test1` to `test100` always
work there, as often as you like, and *Remove reward (test)* under the box takes the reward away
again. The live server refuses both, so they don't work in the phone apps, which always use it.

### On every release, by itself

The site is not connected to git: pushing to `main` changes nothing online. Instead, publishing a
GitHub release (tag `v1.2.3`, not a *pre-release*) runs `.github/workflows/release-web.yml`, which
builds and uploads the site on a GitHub computer, at the same moment the apps are built, but as a
**draft deploy**: it gets an address of its own (`https://<id>--<your site>.netlify.app`), and the
live site doesn't change yet. Then:

1. Open the run (*Actions → Release website*): its summary has the draft's address.
2. Inspect the game there. Its ranked games go to a separate test store (see *Ranked mode* in
   [how it works](../../game/how-it-works.md)), so testing doesn't touch the real leaderboards.
3. When it is good: on [app.netlify.com](https://app.netlify.com), the site → *Deploys* → that
   deploy (named *Release v1.2.3*) → **Publish deploy**. Now it is live.

So the site, its support and privacy pages and the leaderboards' server match the apps of that
release once you publish it. (*Actions → Release website → Run workflow* makes a draft by hand, from
a branch you pick.)

Once, two GitHub secrets (*Settings → Secrets and variables → Actions → Secrets*):

| Secret | What |
| --- | --- |
| `NETLIFY_AUTH_TOKEN` | a token that lets GitHub deploy: [app.netlify.com](https://app.netlify.com) → your avatar → *User settings → Applications → Personal access tokens → New access token* (name it *GitHub releases*; pick an expiry, and make a new one when it runs out) |
| `NETLIFY_SITE_ID` | the site's id: on Netlify, the site → *Project configuration → General → Project information → Project ID* (also in `.netlify/state.json` after `npx netlify link`) |

`npx netlify deploy --prod` on your own computer still works, e.g. for a fix to a page between
releases.

### How the server keeps its data

Netlify's free plan includes functions and Blobs; a small game stays far inside its limits. The
work is split in two (all in `netlify/leaderboard.ts`, which lists every file it keeps):

- **The requests only collect and serve.** Sending games writes the player's small file (name,
  scores), their games as a new file of their own (written once, never changed), and their new
  summary in a *queue*. Reading a leaderboard reads one file that is ready to send: a small *view*
  of the top 100, or, to find "you", the full leaderboard. The big files are gzipped JSON.
- **The workhorse** (`ranked-rebuild`, every minute) works through the queue: each player's
  latest summary goes into the summary of all players, every leaderboard is worked out and stored,
  and only then is the handled part of the queue deleted. It stops after 20 seconds and leaves the
  rest for the next minute: with a sudden crowd there is a backlog, never a loss. With an empty
  queue it reads one tiny file and stops.

The first time this version runs, it converts the data of the version before (players with all
their games in one file), a part each minute, and then gives every name to the player who had it
first (the others become "Sam 2"). With few players that takes one run.

### Backups

Every day at 03:00 UTC, `ranked-backup` starts `ranked-backup-background` (a background function:
it may run 15 minutes), which saves a backup in a store of its own, `ranked-backups`
(`netlify/backup.ts`): everything but the games in one small file per day, and each game file
copied once (they never change). It also deletes old backups:

- the last 7 days: all kept;
- older: only Mondays;
- older than a month: only the first Monday of its month;
- older than a year: only the first Monday of January.

`npm run promo-codes -- backups` lists them, `restore-backup <day>` puts everything back as it was
that day (players who came later are gone; the leaderboards follow within a few minutes). Both
need `RANKED_ADMIN_TOKEN` on Netlify, which the backups use too: without it none are made.

Note: a player who leaves is deleted from the leaderboards at once, but stays in the backups made
before, and the yearly ones are never deleted. The privacy policy should say so (for example: "removed
from backups within a year, except yearly archives"), or the yearly backups should leave out players
who left.

## Updating the game without players losing progress

A player's progress lives on their phone (see *Saving* below), and an update only replaces the
app's files, so the progress itself survives every update. What can still make it *look* lost is
the new version no longer recognising it. Rules to keep:

1. **Never replace released levels.** Stars, hints and replays are saved by the level's board.
   A level that disappears takes them along. `npm run curate` now keeps every level that is in
   `levels.json` and prints any it had to leave out; read that line before you release.
   (`--fresh` throws them all away: only before a first release.)
2. **Locked or open is never saved.** It is worked out every time from the stars on the levels
   in the game now, in the stages above (or the group before); only coin purchases are saved.
   So stars on levels that left the game, or stars further on, never open anything.
3. **Old saved data is converted.** The wallet has a `version`; when the format changes, raise
   `WALLET_VERSION` in `progress.ts` and convert the old data in `migrate`.
4. **Keep the address.** Storage belongs to the site's address: friends must keep using the same
   `something.netlify.app` (update it from the site's *Deploys* page, never with a new drop).
5. Test an update the way a friend gets it: play the *old* build, then load the new one in the
   same browser, and check the stars are still there.

**Release check.** Before handing out a new version, the whole game was played through on the
built app (`npm run preview`), as a phone with touch (taps, and holds to force), in Chrome's
engine and in WebKit (Safari's engine), and the browser was closed and opened again to check
that stars, coins, skin, hints, replays and the first-time rules were all still there.
