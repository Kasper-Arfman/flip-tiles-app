# What's new

Every change goes in here while it's made, under the next release. Two parts each:

- **For players**: the store text ("What's new" in Google Play and the App Store). Short, plain,
  no technical words. Google Play allows 500 characters per language.
- **To test**: what to check on a phone before releasing, one line per change.

On release day, copy *For players* into both stores, tick off *To test*, and start a new section
at the top.

---

## Next release: 1.1.3 (on `test`, not released yet)

### For players

- Ranked: the leaderboards now rank your best score, and your record card shows your best time.
- A "time to beat" bar under the clock shows how long you have to beat your score, and a hint
  bar shows when the next hint comes and what kind it is.
- Names on the leaderboards are unique, and a new name costs 100 coins.
- Tap any name, your own too, to see their medals, and compare yourself with other players on
  every leaderboard.
- Master a stage (all its bonus stars) and your name turns blue on the leaderboards that stage
  unlocks. Tap a blue name to see what they mastered.
- The leaderboards have a new look: a royal blue panel in a gold frame.
- The ranked lobby's game mode card shows the home screen's tile pattern in your tile colors.
- Your record card shows your average points over all leaderboards.
- The shop shows every color and shape, so you can see what's out there. Want a particular one?
  Unlock it for 100 coins, or try your luck with a mystery box.
- The Flip Tiles title on the home screen comes in your tile colors.
- Undo now takes back your taps one by one, in order.
- The phone's back button does what the back arrow on the screen does.
- Stage pages with many finished levels scroll smoothly again.
- Small fixes and a faster leaderboard.

### To test

Ranked mode
- [ ] The record card in the lobby reads "Time 3m 02 (Your best: 22s)", and the leaderboards
      rank by best score
- [ ] In a game: the green "time to beat" bar drains up to your score; the hint bar takes over
      at 2:30 at the latest (from the start on your first game), gold for a flip hint, red for a
      force hint
- [ ] The moves card to the right of the clock lines up with the board's right edge; its check
      turns gold with a stamp when solved
- [ ] The Codex button is in the title row (top right) and fits on your phone
- [ ] Tap names on every leaderboard, including your own: the medals popup opens, with
      the medals in a table (leaderboard on the left, time lined up on the right); Report and Compare side by side at the bottom, only on other players
- [ ] Every leaderboard (also your own row under it) is a royal blue panel in a gold frame, rows in two
      blues: your row lighter blue (your own row under the page, further down: the darker blue), the #1 a deep navy row
      with gold: a soft glow behind the gold crown, the name (gold shine; a master keeps blue), place and points in gold,
      one gold line under it as wide as the frame, soft light-yellow glimmers running clockwise round its rim at one
      speed, a faint glint now and then (no motion with reduced motion); the frame's corners clean (no dark pixels,
      the glimmers following the curve); blue names (masters) light blue and readable, testers' underline visible,
      medal counts bold in gold / silver / bronze, points and your row not bold; light and dark theme
- [ ] Bonus stars: the #1's name and star count are ice blue, as a master's; its place and crown gold
      (as the frame, the line under it and the glimmers)
- [ ] On a mode's leaderboard and Bonus stars, the top three's medals line up in one column, just before the
      score (a long name is cut short before the medal)
- [ ] The lobby's "Select game mode" card has the home screen's plus pattern behind it, softly, in your skin's
      two colors (change skin: it follows), green and gold both showing, on a phone and on a tablet; text
      and buttons easy to read
- [ ] Across the Board: Peter Pathetic's points read 0.000
- [ ] The lobby's record card: Solved shows only how many you solved ("Solved 399", no "of 400")
- [ ] The record card's Points line ends with your average over all leaderboards, "(Average: 42.1)",
      the same as your points Across the Board, lined up with "(Your best: …)" above it (joined players only)
- [ ] Compare against a server without the compare data: it says "The server can't compare
      players yet" instead of Loading forever
- [ ] Solve a ranked board with too many moves: no Solved! animation (no light wires either), the
      count shows e.g. (13/12); take moves back and solve within the limit: the full animation
- [ ] A very fast game (about 0.1 s a move or slower) is accepted by the server
- [ ] "Around me" opens the page your place is on, as paging would show it (place 103: 101–110)
- [ ] Open the same player's medals a second time: it shows at once
- [ ] Someone else's popup has Compare at the bottom (yours doesn't): "Compare players", You | leaderboard | them,
      every game mode listed (also ones neither of you played: "–"),
      the names with each player's bonus stars under them ("You" in the blue master shine with all 5000), then every leaderboard on a royal blue panel (headed TIME | GAME MODE | TIME) with a gold gem (a flipped tile's mark) on the better side; the table scrolls (no scroll bar), Back stays in view and returns to their medals; your times match your record in the lobby (best)
- [ ] Master a stage (for real, or in the browser's console: `ft.mastered("zeta")`, then reload so
      the app sends it): your name is blue on Flips 6 and Moves 5 only, not on the others, Across the Board or
      Bonus stars. (Stage → leaderboards: flips d is stage d, moves m is stage 2m − 4)
- [ ] Tap that blue name: the popup says "Master of Zeta" next to the name; a player with all
      5000 bonus stars reads "Max Diamond · Flip Master" on Across the Board

Shop
- [ ] Colors and Shapes: every one you don't own shows its look, softly washed out, a lock before its
      name (dashed edge) and "Unlock · 100", as a locked stage; tap it, confirm: 100 coins off, it's yours and put on at once; Cancel spends nothing
- [ ] With fewer than 100 coins the Unlock buttons look the same (not faded) but do nothing; mystery
      boxes work as before

Title
- [ ] The home screen's Flip Tiles title is in your skin's two colors (change skin in the shop: it
      follows), each tile with a darker edge under it; tapping a letter flips it to the other color;
      the letters readable on light and dark skins (Graphite, Ice, Bumblebee, Gold Rush)

Names
- [ ] Joining with a name someone already has is refused (capitals don't count)
- [ ] Changing your name costs 100 coins (and what happens with fewer than 100)

Undo and back
- [ ] On a level, tap A, B, A: only B has a diamond and the count is 1; < brings A's diamond
      back (count 2); > redoes it
- [ ] Tap the same tile twice in a row: it's gone, and < skips over it
- [ ] Phone back button: closes a popup first; on other screens does what the top-left arrow
      does (in a ranked game it asks first); on the home screen it closes the app; does nothing
      in the tutorial

Stage pages
- [ ] A bonus page with many finished levels (Delta's): scrolling is smooth, the back arrow
      answers at once, and finished tiles still have their two glimmers circling the rim and a
      sheen now and then

Review prompt
- [ ] After completing stage Zeta, the app asks once for a review (never again after that)

Leaderboard server (new storage)
- [ ] The test leaderboards load, games you play show up, and the live players appear next to
      the test players
- [ ] Release day: save a copy of the live data first, and publish the server before the app

---

## 1.1.2 (released)

Released before this file existed.
