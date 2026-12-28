# How the app works

Every part of the game, one by one. Back to [the documentation](../index.md).

- **Sounds** (`src/sound.ts`). Made on the spot with the browser's Web Audio API, so there are no
  sound files: each sound is a few short tones (an *oscillator*, a sine or triangle wave) or a
  burst of noise, with a volume that rises in a few milliseconds and then fades (an *envelope*;
  without the quick rise a sound starts with a click). A tile flip is a light tock, a force a
  deeper thunk, a solve four soft bells up a major chord (a pure tone plus two fainter overtones
  that fade faster, like a marimba), each star a ding as it lands, three stars or a completed
  stage a fanfare, a coin landing in the pouch a ting; in ranked a hint gives a blip, the last 10
  seconds tick, and a loss falls. Every button gives a soft tap (one listener on the whole page).
  Settings (the gear on the home screen) turns the sound off; that is saved apart from the
  progress (Reset progress keeps it), as is Dark mode, the other setting there (`theme.ts`: off by
  default; off puts `light-mode` on `<html>`, and the dark looks of the Ranked screens (lobby, game, leaderboards) and a level are written
  for `html:not(.light-mode)`). The tiles don't know about sounds: the board tells the page
  that a tile was pressed (the event `flip-tiles-press`) and `main.ts` plays the sound. On an
  iPhone the sounds follow the silent switch (`audioSession.type = "ambient"`).
- **Ranked mode** (`src/ranked/`, screens in `src/screens/ranked/`, `#/ranked`). The player
  picks a mode (*Flips only*, the default, or *Fewest moves*) and a difficulty (the number of
  moves of the solution: 4 to 12 flips, or 4 to 8 moves), and gets a random puzzle made on the spot
  (`puzzles.ts`: random moves on a solved board, kept only when the solvers confirm it can't be
  done in fewer, and for Fewest moves that it needs at least one force). Ranked itself opens with stage Delta: until then its card on the home screen
  is locked ("Unlock stage Delta to open", `isRankedOpen` in `progress.ts`), and once Delta opens
  the ranked lesson starts, once: a popup says so and the Ranked card must be opened
  (`announceRanked` in `home.ts`). Then tips explain the lobby (*Play Ranked*) one part at a
  time: your time, the game modes, the leaderboard of the mode chosen (which must be opened),
  Across the Board and its score, and last the question marks that explain the time and the
  points (`lobbyLesson` and `boardLesson` in `screens/ranked/lesson.ts`).
  Each difficulty opens with a stage, as soon as that stage is open: its stars don't matter
  (`unlock.ts`):
  - *Flips only* n: stage n (4 Delta, 5 Epsilon, ..., 12 Mu);
  - *Fewest moves* n: stage 2n − 4, every other stage (4 Delta, 5 Zeta, 6 Theta, 7 Kappa, 8 Mu).

  A locked difficulty shows a lock and the Greek letter of its stage; tapping it opens a popup
  with the stage's name and how many more stars it needs.

  The lobby shows both modes with all their difficulties on one card; one tap chooses both.
  The *?* (top right) opens *How ranked works*, the rules, in a popup. The trophy (on the card
  with the modes) opens Across the Board, the high-scores list (in Your
  record) the leaderboard of the mode and difficulty chosen. *Reset progress*, under Play, deletes
  every ranked game, here and on the server (`resetRanked` in `online.ts`), after typing "reset".

  The rules, in `rules.ts`, are shared with the server:
  - a stopwatch runs from the moment the puzzle appears; 5 minutes, or it's a loss;
  - only a solve in exactly the difficulty counts, never a longer one; the forces are limited as
    on the levels;
  - no hints to buy, but from 3:00 the board shows one move of a solution, and one more every 30
    seconds (`HINT_AFTER`, `HINT_EVERY` and `hintsAt` in `rules.ts`; the solution is
    `hintSolution` in `puzzles.ts`, its moves in a random order), marked like the hints on the levels;
  - the time up at 5:00: the board stays as it was left, then what was left to do plays on it, a
    move every 0.45 s in reading order (left to right, top to bottom): the player's wrong moves
    undone, the missing ones made (`solutionFrom` in `puzzles.ts`: the hints' solution with the
    player's moves taken out); it ends one color, without Solved!, and then the result. To see it
    without waiting 5 minutes: `ft.timeUp()` in the dev console, or the e2e test "time's up";
  - the Codex stays open (the clock keeps running), at the top right, as on a level; the back
    arrow gives up, after asking ("Leave? It counts as a loss.");
  - a ruler against your own speed: a thin green bar under the clock ("time to beat") empties when
    the clock reaches your score (the time on your record). The
    hints go first: the bar takes the next hint's color (gold for a flip, red for a force), with
    "hint" and that hint's diamond in front of it, and empties by each next hint (3:00, then every
    30 seconds) while the board has hints left, from 2:30 at the latest, and earlier when there's
    no score bar (past your score: from then; the first game of a leaderboard: from the start, 3
    minutes). The moves card next to the clock has an empty check that a win stamps gold;
  - the *score* is a weighted average time that starts at 5:00 and
    moves part of the way to each game's time: 40% for the first game, sliding down to 10% at game 15 and from then on (`scoreRate`), so a new player starts at the bottom, climbing
    takes many good games, and newer games count a little more (`scoreRate` in `rules.ts`).
    The rank on a leaderboard is the player's *best*: the lowest their score has ever been there
    (`best` in `statsOf`; the lobby shows both, and a game that sets a new best says so). Bad games
    after it lower the score, never the place.
    Everyone is on a leaderboard from their first game there;
  - a loss (time's up, giving up, leaving) counts as a *penalty* F, chosen so that 5 *good
    games* (`RECOVER_GAMES`) (each in half your score s) bring you back to where you were. With w the rate (10% after 15 games) and
    r = 1 − w, one loss makes the score r·s + w·F, and n good games after it make it
    rⁿ·(r·s + w·F) + (1 − rⁿ)·s/2. Setting that equal to s gives

        F = (s / w) · ((1 − (1 − rⁿ)/2) / rⁿ − r)      (about 4.5 × s for w = 1/10, n = 5)

    and the penalty is the smaller of F and 5:00 (`lossPenalty` in `rules.ts`). So most players
    lose the full 5:00, but on a leaderboard where people score 0:04 a loss costs about 0:18
    instead of wiping out a long run of fast games. A win slower than the penalty counts as the
    penalty, so finishing is never worse than giving up;
  - the overall leaderboard, *Across the Board*, ranks by points, 0 to 100 (shown as *Avg. points*): on every
    leaderboard a player earns from 1 (1st) to 0 (last) by their place, on a curve that gives the
    top places more (`pointsAt`, `POINTS_CURVE` in `src/ranked/rules.ts`; the lobby shows them, times 100, as your
    *Points*, with a *?* that shows what some places give), and overall is the
    average over all leaderboards that have players, one not played counting 0. The *Bonus stars*
    leaderboard counts as one of them too. Medals: the 1st, 2nd and 3rd places of every
    leaderboard, shown but not deciding the order. A tap on a player's name on any leaderboard (or
    their medals on Across the Board) shows which they are, by kind, in a table (the leaderboard, "10 flips", and the score there, "1m 11s", in columns), with *Report* and *Compare* side by side at the bottom (a blue name's "Master of ..." sits after the name)
    for someone else's (the server's `/player`; your own name too). The last 50 players looked
    at are saved on the device (`savedPlayer` in `online.ts`), so the popup shows them at once
    and updates when the server answers. Someone else's popup has *Compare* at the bottom: you and
    them side by side, You | the leaderboard | them, each one's bonus stars under their name, every leaderboard in the game on a
    royal blue panel with a gold gem (a flipped tile's mark) on the better side, and Back to their medals (`showCompare`; their bests and bonus stars come with their medals from `/player`,
    yours from the device). Times are shown in seconds, or minutes and seconds;
  - *Peter Pathetic*, a made-up player, is on every leaderboard with the worst score (5:00, no
    games), so none is empty; he counts as a player for the points, so every real player earns some; he always comes last overall (`netlify/leaderboard.ts`);
  - a player who mastered a stage (every bonus star of it) has their name in shining sapphire
    blue on the leaderboards that stage opens, only there (Zeta: Flips 6 and Moves 5;
    `unlockDifficulty` in `rules.ts`; the app sends the stages mastered with its games). On
    *Across the Board* and *Bonus stars*, and next to "Welcome" in the lobby, only a player with
    all 5000 bonus stars is blue, and so on every leaderboard (a popup on the home screen tells
    them, once). A blue name's medals popup says why, for the leaderboard it was tapped on:
    "Name · Master of Zeta", or "Name · Flip God" (every bonus star) (`showMedals` in
    `screens/ranked/players.ts`); a tester who entered their promo code (debug screen) gets 500 coins, once, and has a line in the
    same blue under it (and who is both, both);
  - one more leaderboard, *Bonus stars*, isn't ranked games: the stars a player earned on the
    bonus levels, the most first (equal: who got there first, by the server's clock), for every player who joined and has at least one (also without
    ranked games). The app sends its count with the games, and again whenever it changed. It
    counts towards Across the Board as one leaderboard more (so a player with bonus stars and no
    ranked games is there too), has no Peter, and can't be checked by the server (the bonus levels
    are played offline), like the scores the app reports.

  **No cheating by leaving** (`src/ranked/ranked.ts`): the game is saved as *active* before the puzzle is
  shown. Leaving its screen (back arrow, Android's back button) asks first and then counts as a
  loss; an active game found when the app starts (it was closed, crashed or reloaded) is a loss,
  and the lobby says so. The clock is the wall clock, so it runs on in the background, and within
  a run of the app the steady clock (`performance.now`) keeps setting the phone's clock back from
  taking time off.

  **Offline and online**: games are saved on the device, and the lobby's record works offline.
  A player who joins the leaderboards (a name no one else has, capitals not counting: the server
  is asked first, `/name`; joining needs a connection) has their games sent with a
  random device id (`online.ts`), at once or when the connection is back. The server
  (`netlify/leaderboard.ts`) checks every game again: the puzzle has the stated difficulty, a win
  is a real solve by the rules, not faster than a human can tap. It can't check the time itself:
  a tampered app could send made-up times, the limit of a game that plays offline. The score on a
  leaderboard is the one the player's app reports with its games (and at every start), so it is
  always the same as in the game, also for players whose games were scored with an older
  version; it counts only where the server has a real game of theirs. Device ids are
  stored only as a hash and never shown. Once joined, a player can change their name (the pencil
  next to it) for 100 coins (`RENAME_COST` in `monetization.ts`), again only to a name no one else
  has, and leave. Names became unique in this version: the first time the server works out the
  leaderboards, the player with the earliest game keeps a name, the others with it get a number
  ("Sam 2"), which their app takes over when it next sends games.

  **A player is an install.** The id lives in the app's saved data, so it survives updates of
  the app, but not uninstalling it, and every browser and address is a separate player too (the
  dev server, a draft deploy, the website, each phone's app). The old entry stays on the server,
  under the old id. Test deploys (an address with `--`, see `netlify/functions/ranked.mts`) keep
  their games in a separate store (`ranked-test`), apart from the real leaderboards. Their
  leaderboards also show the live site's players, read from its store but never written there
  (`live` in `netlify/functions/ranked.mts`, `LiveView` in `netlify/leaderboard.ts`), ranked by the
  test deploy's own code: a new version of the ranking can be judged on the real leaderboards
  before it goes live.

- **Screens.** Each screen has an address after the `#` in the URL: `#/` (home), `#/how-to-play`,
  `#/tier/4`, `#/level/4/7`. When the address changes, `main.ts` builds that screen. Because
  every screen is a step in the browser history, the browser's back button works for free.
  Android's back button in the app does what the screen's own back arrow (top left) does, so it
  always leads to the same place (`backButton` in `main.ts`): it closes an open popup first, closes
  the app on the home screen, and does nothing on a screen without a back arrow (the tutorial).
- **The board** is the same `<flip-tiles>` widget as on the website. After every move it sends a
  `flip-tiles-change` event with the moves on the board; the level screen counts flips and
  forces from it and hands out the stars.
- **Saving.** Stars, coins, opened difficulties, bought hints and each level's best solution are
  saved with the Capacitor [Preferences](https://capacitorjs.com/docs/apis/preferences) plugin
  (`src/progress.ts`). Everything about a level is stored by its board, so it stays with the level
  when the levels are curated again (as long as the level stays: the curation keeps released
  levels). Reset progress also puts the start's look (Classic, the square) back on.
- **A stage on the home screen.** Its card has a progress bar of the stars earned, blue while
  under way. With every star earned the stage is complete: the bar turns gold, the card gets a
  gold trim and a crown with "Completed", and a sheen of light sweeps over it now and then
  (`.tier-card.complete` in `styles/screens/home.css`). Completing a stage pays 50 coins (`STAGE_REWARD`):
  the solve that earns its last star shows "Stage complete!" with only a *Main menu* button, to the home screen,
  where "+50" rises from the stage's card and its coins burst out and fly into
  the coin pouch, which counts up (`payStageRewards` in `progress.ts`, `flyCoins` in `home.ts`;
  the wallet remembers which stages were paid, so each pays once). A stage's bonus levels, bought
  for 150 coins once it is complete (others by their size: Alpha's 10, Beta's 25, Gamma's to Epsilon's 50, Zeta's 100,
  Mu's 200), pay nothing back when every bonus star is earned: the stars are the reward (see
  [the levels](levels.md#bonus-levels)). After a stage's last level
  otherwise, the button under the stars says *Menu* and leads home.
- **Unlocking.** A stage opens when 80% of all the stars of the stages before it are earned
  (`UNLOCK_SHARE` in `progress.ts`, rounded up: Gamma needs 15 of the 18 of Alpha and Beta, ...),
  so the cost grows with the game. The one exception is Beta, which opens at 5 of Alpha's 6 stars
  (`BETA_STARS`) so new players get going quickly. Or a stage opens right away for 100 coins
  (`UNLOCK_COST`). Within a stage, the levels come in groups (a grade: the levels with the same
  minMoves); the first group is open, and each next one opens when 10 stars are earned in the
  group before it (`UNLOCK_GRADE_STARS`; all its stars when it has fewer). The line above a locked
  group says how many stars are still needed, and the locked group next in line can be
  unlocked for 50 coins (`GRADE_UNLOCK_COST`). Locked or open is not saved: it follows from the
  stars every time (only coin purchases are saved), so only stars on levels that are in the game
  count.
- **First time: the tutorial.** The app opens a new player in level α 1 (a yellow plus on green):
  a hand over the middle tile shows a tap, with "Tap to flip" under it, on the board. Solved, the
  only button is *Continue*, to α 2 (one green tile in yellow), where the hand shows a tap and
  hold ("Tap and hold to force"). In these two steps only that move on that tile works, so each is always
  solved; the presses are caught on their way down to the board (`capture`) and only the right
  one is let through. (So the levels have no "Tap to flip, tap and hold to force" caption.) The
  hand is a white cartoon hand with a dark outline, tilted a little, the way casual games draw
  it (drawn from the "hand-pointer" icon of Font Awesome Free, CC BY 4.0); a hold is shown the common way, as a hollow ring that a growing disc
  fills, like a loading circle. Those two give 5 stars, which open Beta. Then the home
  screen: a popup says what a stage is, only Beta's card can be tapped, and on its screen only β 1
  (`tutorialScreen` in `progress.ts`, `pointAt` in `codex.ts`). Beta's four levels have a safety net
  (`screens/practice.ts`): β 1, two separate plus signs, which turns
  green, and β 2, two flips at the edge, which turns yellow, after a popup that a puzzle can end in
  either color; β 3 and 4 no longer say which color. There a wrong tile flips, a popup says so, and it flips back; after two wrong ones
  the hand shows a right tile. Only the button closes these popups (`onlyButtonsClose`). That completes Beta: home again, its coins
  come in with a popup about them, they are spent in the shop (its lesson, below), and Gamma is opened the same way. On γ 1 a
  popup explains the three stars, and it is solved twice: with 3 forces (the hand shows each), then the
  same board with 3 flips (a wrong one flips back, as in Beta). Then home
  again: a popup leads to α 2, where the player must buy a hint for its flips-only star,
  hide and show it with that star, and flip the tile it marks (`hintLessonDue`), and two popups wrap it up. That ends the tutorial, on Gamma's screen (`tutorialStep` in `progress.ts`, `guided` in `level.ts`). The levels of Alpha and Beta show only the board and what to do (and the forces from
  α 2 on, a count of the flips in Beta): no name, coins, goals or stars, though the stars are earned (17 of 18). Until the end every other
  screen leads back to the step they are at, and there is no back arrow, Retry, hints, or
  stepping back. A player with stars elsewhere never gets it. How to play stays behind the ?.
- **Stages.** In the app the difficulty tiers are stages named after the Greek letters: Alpha
  (difficulty 3), Beta, Gamma, ... (`STAGES` in `src/levels/levels.ts`). Their titles show the
  lower-case letter in gold before the name ("α Alpha", `stageTitle` in `ui.ts`), and a level is
  called by its stage and number ("Alpha 7"). The code and the addresses (`#/tier/3`) still
  use the difficulty.
- **Coins.** A new player starts with none (`STARTING_COINS` = 0). They come from completing stages, from
  watching a short video, and from coin packs bought in the app (see *Monetization: coins, ads
  and prices*; all the numbers are in `src/monetization.ts`).
- **The shop** (`#/shop`: the bag button on the home screen, or tap your coins) sells the look
  of the tiles in two separate parts, which go together in any combination: **colors** (the two
  colors of the tiles, called *skins* in the code: 25 to find besides Classic) and **shapes** (the outline of every tile: a
  heart, a paw, a flower, a strawberry, a kitty, a ghost, ...: 12 to find besides the square).
  Each has its own mystery box of 25 coins (`SKIN_COST`): a random one you don't have yet, each
  equally likely (`buyMysterySkins`, `buyMysteryShapes` in `progress.ts`); it shakes, the lid pops
  off and the new look's board flips in (`openBox` in `shop.ts`). One box at a time (an *Open 10*
  button is gone).
  Some shapes have two colors: a detail drawn in the tile's other color (a daisy's core, a
  strawberry's leaves, a crown's jewels: `detail` in `SHAPES`), set as the tile's background image
  (`--skin-detail-zero`, `--skin-detail-one`), which switches with the color halfway through a
  tile's turn. The shop shows one thing at a
  time: at the top your look as it is now (a small board, with the skin's and shape's names), then
  tabs: **Colors** and **Styles** (skins and shapes in the code) (each with how many you have, its mystery box, and the collection
  below it) and **Extras** (Unlock all). A box is gone once there is nothing left to find, and
  the Extras tab once Unlock all has nothing left to give; the shop remembers the open tab. In a
  collection, one you own can be put on at any time; the others show their look and name too, with
  **Unlock** for 100 coins (`PICK_COST`, `buySkin`, `buyShape`): that one, put on at once (a box is
  cheaper, but random). A
  skin's card shows it in your shape, a shape's card in your skin, so you see the combination.
  The **Digamma** color and pattern (`devil` in `SKINS` and `SHAPES`: the final challenge's red and
  black, and its cobblestones) are not sold: beating the final's Solve it gives them
  (`giveDevilLook` in `progress.ts`); until then their cards say "Beat Digamma".
  Both are listed in `src/skins.ts` (`SKINS` in three sections: light, dark and monochrome (one
  hue, or gray: a dark shade and a light one); `SHAPES`). A shape is a small SVG outline, used as a CSS mask on every tile
  (`--skin-shape`): what is outside it is cut away, and the page's background shows there (the
  board has no white of its own in the app). Every shape covers the middle of the tile, where the
  hint and move marks go. When the board is solved, each tile turns back into a square as the
  wave of light reaches it, so the wave and the wires play on square tiles (a CSS transition of
  `mask-image` with `transition-behavior: allow-discrete`, delayed per tile).
- **Unlock all** (the shop's Extras tab, 10,000 coins: `UNLOCK_ALL_COST`) opens every stage and
  group of levels and gives every skin and shape at once (`buyUnlockAll` in `progress.ts`); bought
  one by one that would cost over 2,000. It is gone once there is nothing left to get.
- **Taking a skin or shape out of the game** is safe: when progress loads, ones that no longer
  exist leave the wallet, and if one was on, Classic (or the square) goes on instead.
- **While building the game**, `DEV_MODE` in `src/buildFlags.ts` shows the skins and shapes you haven't
  found yet in the shop, in their look and with their names. Set it to `false` before handing out a
  version: players see gray cards with a "?".
  A skin sets the CSS variables `--skin-zero` and `--skin-one` on the page; the board, the mini
  boards and the home screen's art take their colors from them (the art mixes lighter and darker
  shades with CSS `color-mix`). The "Solved!" text is in the skin's other color (on a board
  solved to one color, the text is the other), its hue turning very slightly from left to right.
  Stars and the logo keep their gold and green.
- **Your moves on the board.** Every move made shows on its tile: a tiny filled diamond, gold
  for a flip and red for a force (told apart by color: the shapes were too alike at this size);
  a tile both flipped and forced gets a gold and red checkerboard diamond. Making the same move
  again cancels it: its mark goes away and it no longer counts. **Back (<)** takes back the last
  tap, one tap at a time, in the order they were made (and > makes it again): tapping A, B, A shows
  only B's mark and counts 1 move, and Back brings A's mark back. Only the same move twice in a
  row leaves nothing in the history. This is in the widget (`draw`, `record` and `netMoves` in
  `FlipTilesElement.ts`), so the replays show it too. Once solved, these marks and the hints'
  fade out after a moment (so the last move is seen filling its slot), for the celebration.
- **Hints.** On a level, the goals "N moves" and "N flips" are buttons: tap one to show or
  hide its hints on the board (on opening a level, hints bought before for a star not earned yet
  show at once), and buy the next hint for 5 coins (`HINT_COST`) with the Hint button, at
  the top right above the goals (with ▶ Replay next to it once there is a solve to watch; no
  text around them). The hints come in a random order, forces and flips alike, always the same
  for a level (`solutionFor` in `progress.ts`). A hint marks one move of a
  solution for that goal: a hollow diamond (a slot), gold = flip that tile, red = force it, and
  making the move fills the slot with its diamond. A tile that needs both gets the two slots
  side by side, slightly apart. All of these marks are in `flip-tiles.css`. The solutions are
  stored with the levels by the curation script (`solutionFlips`, `solutionMoves`), so the app
  needs no solver. The order of moves doesn't matter, so the marks stay right whatever the
  player has done. A player stuck for 2 minutes on a level they never solved (`HINT_NUDGE_MS` in
  `level.ts`) gets a popup, "Struggling with this level? Buy a hint!", at most once a day
  (the day saved as `hint-nudged-v1`; not in the tutorial); its *Buy a hint* does what the Hint button
  does.
- **Replay.** A solve that earns the flips star or the moves star is recorded as that star's
  solve. *▶ Replay* (only there once one of them is earned) opens a popup
  (`src/screens/replayDialog.ts`) with a tab for each; a tab stays locked until its star is
  earned. Nothing plays by itself: the board's < and >, or a tap on the tile of the next move,
  step through the moves. Each move is marked on its tile with its number, in a gold circle for a
  flip and a red one for a force; the next move is highlighted, the moves made are faded.
- **The level grid.** A level with all three stars has a gold border; others have none.
- **Solving a level**: once the board's own solved animation has played, Solved! included
  (`RESULT_DELAY_MS` in `level.ts`), decorations come over the board, without a box: the level's
  best stars (also the ones from earlier solves) drop into an arc at the top, one after the other;
  a line under Solved! ("in 3 moves"); the buttons Retry and Next level at the bottom, in the
  skin's two tile colors with a cream rim. A soft dark fade at the top and bottom, and white text
  with a thin dark outline (like the logo's letters) for the line and the buttons, keep
  everything readable on every skin; this was checked on all skins, on boards solved to both
  colors. The stars are drawn in
  detail (`bigStarGold` in `ui.ts`); the socket under a star fades out as it lands. The solve that gives a level its third star ends
  with a finale: "Three stars!" and a gold glow behind the stars.

- **Limited forces**: a level gives the player as many forces as its fewest-forces solution in
  *minMoves* moves needs (`maxForces` in `levels.ts`, which is simply the forces of `solutionMoves`:
  0 on Beta to Delta, up to 5 later). Red diamonds above the board show them like the hearts of a game: full, and one empties per force used;
  the widget refuses another force (`maxForces` in `FlipTilesElement.ts`) and the row shakes.
  A moves star earned before the limit, whose recorded solve used too many forces, is taken back
  at the next start (`enforceForceLimits` in `progress.ts`). Solves that earned only *Solve it*
  aren't recorded, so that star can't be checked and stays.
- **Codex** (`#/codex`: the light-bulb button on the home screen, with a red bubble counting the entries earned and not made yet). Every completed stage
  earns one. Its pattern is at most that many forces from a solved board: Alpha 1, the last three stages 3, all others 2
  (`entryForces` in `progress.ts`). The number is fixed: the player places exactly that many forces (red diamonds on top show how many are left; Undo and Reset take them back) and presses Discover;
  the flips-only solution then stays visible, as gold diamonds, on this screen and in the
  *Codex* popup on every level. That popup shows all 12 as a grid of boards with nothing but
  their flips-only solutions (gray until made). (Not the fewest moves: for these patterns that is
  nearly always just forcing their tiles, nothing to learn.) Alpha's entry is the
  first one and opens the Codex: it is earned with Alpha 2's flips-only star (the one the tutorial
  doesn't give), it can only be Alpha
  2's own pattern, and it can't be reset. Until then there is no Codex and no button to it
  (`codexOpen` in `progress.ts`); entries of stages completed earlier wait there. Flips alone solve only one board in four, so tiles that can't
  lead to a solvable pattern are gray, worked out again after every force (`tilesToForce`). The solution is calculated on the phone (`solveFlips` in
  `flipTiles.ts`): the flips of the first row, 32 ways, decide all the others, for both solved
  colors, and the shortest is kept. (Saved under the key `discoveries-v1`, the feature's old name: renaming a saved key would lose what players made.) One entry can be cleared for 25 coins, all of them for 100
  (or 25 each when there are fewer than four; Alpha's stays). Only a completed stage earns a new one.
  **The Codex lesson:** once Alpha's entry is earned, it must be made before anything else: every
  screen leads home, where a popup says what the Codex is and leads there (*Take me there*). The
  Codex is grayed out around Alpha's card, with a tip pointing at it and no back arrow; only its Discover can be tapped. In its editor all tiles look
  available, but only the tile of Alpha 2's pattern works, with the tapping hand on it; only Discover closes it, also after the app is closed
  and opened again (`codexLessonDue` in `progress.ts`: due as long as the entry is earned and not made).
- **One lesson at a time.** More than one can be due at once (the star that earns the Codex may also
  open ranked). `nextLesson` in `progress.ts` picks the one to do, in a fixed order: the tutorial,
  the Codex, the shop, ranked, bonus levels, the final challenge's reveal. The home screen starts
  only that one, and the next when the player is back there.
- **A review, once.** In the apps, after stage Zeta is completed (every star), the home screen asks
  for an honest review (*Write a review* opens the game's page in the store; *Not now*). Asked only
  once, after all lessons, and with no reward: the stores forbid rewarding reviews (`review.ts`,
  saved as `review-asked-v1`).
- **A lesson as stages are cleared.** Alpha, with its flips-only star: the Codex (above). Beta: **the shop**, in the tutorial, before Gamma is opened. Once its 50
  coins have flown into the pouch, a popup spotlights the shop button and leads there; the shop is
  grayed out around one mystery box at a time, with no way back: first a color, which can only be
  put on (*Use it*), then a shape, which can only be kept (*Later*: put on any time, in Shapes),
  then "That's the shop!". Until it is done only the home screen and the shop open, also after the
  app is closed (`shopLessonStep` in `progress.ts`, saved as `shop-lesson-v1`; a player short of
  coins for the box gets what is missing; one who already found a color or shape skips it).
  Kappa: **bonus levels**. Before it is cleared none are offered anywhere (a cleared stage just
  looks Completed: `bonusesShown`; a player who met them earlier, when they came with Epsilon, keeps them). Then, on the home screen (the page held still): Beta's card (every player completes Beta, in the tutorial)
  at the top, its bonus strip spotlit, with a popup that says what bonus levels are; then a tip points at the
  strip, the only thing to tap, which buys Beta's bonus levels (coins made up if short); then the bonus stars' count appears (0), spotlit with a tip under it, and
  only it can be tapped: it opens their leaderboard. Done then, not before, also if the app is
  closed in between (`bonusIntroDue`, saved as `bonus-intro-v1`; `announceBonus` and
  `showBonusStars` in `home.ts`).

**Adding a plugin** (as was done for Preferences): `npm install @capacitor/<name>`, then
`npm run sync` so the native projects get its native half. In the browser, most plugins fall
back to a web version (Preferences uses `localStorage`).

**Testing the levels in the browser:** `npm run dev`, then play. On a computer, right-click
forces a tile. To try a locked difficulty, open it with coins. To start over (stars, coins,
hints, solutions), use *Reset progress* at the bottom of the home screen.
