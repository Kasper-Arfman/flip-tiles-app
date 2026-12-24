# What's new

Every change goes in here while it's made, under the next release. Two parts each:

- **For players**: the store text ("What's new" in Google Play and the App Store). Short, plain,
  no technical words. Google Play allows 500 characters per language.
- **To test**: what to check on a phone before releasing, one line per change.

On release day, copy *For players* into both stores, tick off *To test*, and start a new section
at the top.

---

## Next release: 1.1.4 (on `test`, not released yet)

### For players

- Hints now cost 5 coins instead of 10. An ad still pays 10 coins, so a free hint leaves you 5
  coins to spare.

### To test

- [ ] A level: Hint · 5; buying one takes 5 coins
- [ ] Under 5 coins: ▶ Free hint; after the ad (a goal picked) the hint shows and the notice says
      "A hint, and 5 coins!" (the first ad of the day: 15, the very first ever: 25); with no goal
      picked: "+10 coins!" and the popup asks which hint
- [ ] The shop's ad and other coin rewards unchanged (10, 20 the first of the day)

---

## 1.1.3 (released)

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
- The shop shows every color and style, so you can see what's out there. Want a particular one?
  Unlock it for 100 coins, or try your luck with a mystery box.
- The Flip Tiles title on the home screen comes in your tile colors.
- Beat Digamma and win its look: the Digamma color and the Digamma pattern, and the Cursed color
  and Cursed style: a different one at random on every screen. Until you beat it, Digamma colors
  your home screen.
- Beat Digamma and become a Flip Hero: your name glows gold on the leaderboards, and you can buy
  the Completed color (black and shiny gold, the old Gold Rush) for 100 coins.
- Testers' names have a silver underline, gold for a Flip Hero and blue for a Flip God.
- Collect every bonus star and become a Flip God: the logo spells WELL DONE!, your home screen
  turns to ice, your name turns blue, and you can buy the Mastered color (blue-black, and flowing
  blue) for 100 coins.
- A flipped tile now really turns over: its back is the mirror image of its front, pattern and
  style included.
- In the shop, the Shapes tab is now called Styles; Your look and the Colors / Styles switch stay at the top while you
  scroll; fold any section shut with its little triangle, and it stays that way.
- The shop has a secret Special section for the colors and styles you can only win. It shows up
  once Digamma has risen.
- Digamma has five more levels, opened by bonus stars: each its own board, the last three bigger.
- Every Digamma level starts with warm-ups, harder level by level (the big board's on a bigger
  board), and gives you 5 minutes.
  Beaten a level? Play it again without warm-ups or a clock.
- Undo now takes back your taps one by one, in order.
- The phone's back button does what the back arrow on the screen does.
- Stage pages with many finished levels scroll smoothly again.
- Small fixes and a faster leaderboard.
- Bonus levels now come after you clear Kappa.
- Every leaderboard has its own title.
- Once Digamma has risen, you are cursed: its red and black creep over your home screen, and
  your tiles turn Cursed, a different color and style on every screen, until you beat it.

### To test

New in this round
- [ ] Bonus levels: none offered until Kappa is cleared, then the bonus popup (Beta's strip)
- [ ] Every leaderboard shows a title: "Top Ranked Players", "Bonus Stars", "Flips only · 4 flips";
      in the ranked lesson the lit box includes the title and the column names
- [ ] Ranked lesson: "Increasing difficulty" and its arrow in navy, like the text around them
- [ ] Reaching 666 stars: the home screen keeps your colors until the reveal; after "Not yet" the
      red and black fade in (about 2 s); after "Face it", back home they fade in. Later visits in
      the same run: there at once; after restarting the app: fades in once again
- [ ] The cursed title tiles show Digamma's cobblestones, a bit stronger than on its board, with
      "Defeat Digamma to end the curse!" in gold under them (fading in after the colors)
- [ ] Cursed: the tiles change look on every screen; in the shop Special comes first, Cursed color
      and style owned and "In use", no mystery boxes, every other card under a black splash saying
      "You are cursed" and nothing on it can be tapped
- [ ] Beating Digamma's Solve it ends the curse: your own color and style come back
- [ ] Then on the home screen the popup "The end of Digamma!?": the Digamma and Cursed looks, every
      star, "golden glow" shining gold, the Completed color for 100 coins; To the shop / Later
- [ ] Shop: the Completed color is a "?" saying "Beat Digamma" until then; after, Unlock · 100
      buys it. The Mastered color a "?" saying "All bonus stars" until then; after, Unlock · 100
- [ ] Every popup: its buttons side by side, as wide as each other (one alone: centered, half the
      width); e.g. "The end of Digamma!?", the bonus levels' popups, Practice first / Yes, play
- [ ] A tester's name tapped: "Tester of Flip Tiles" under the name in the popup, the name
      underlined there too, and in Compare (theirs, and "You" for a tester)
- [ ] A tester's underline: silver; gold for a Flip Hero, blue for a master (Flip God, Master of a stage)
- [ ] Leaderboards (app and server together): a player who beat Digamma has a gold shining name on
      every leaderboard and in Welcome; tapping it says "· Flip Hero" in gold. A master's blue wins
      over gold (Master of a stage, Flip God)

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
- [ ] Colors and Styles: every one you don't own shows its look, softly washed out, a lock before its
      name (dashed edge) and "Unlock · 100", as a locked stage; tap it, confirm: 100 coins off, it's yours and put on at once; Cancel spends nothing
- [ ] With fewer than 100 coins the Unlock buttons look the same (not faded) but do nothing; mystery
      boxes work as before

Title
- [ ] The home screen's Flip Tiles title is in your skin's two colors (change skin in the shop: it
      follows), each tile with a darker edge under it; tapping a letter flips it to the other color;
      the letters readable on light and dark skins (Graphite, Ice, Bumblebee, Gold Rush)

Digamma look
- [ ] Shop: scroll down a long list: the bar, Your look and the tabs stay put, the cards scroll
      under them
- [ ] Shop: a Special section at the top of the colors and of the styles (under the mystery box),
      in this order: Cursed, Digamma, Completed (the color: the old Gold Rush), Mastered. Before
      Digamma's reveal: not there at all (only the specials you already have), and not in the tab
      counts; after: every one, those not won yet a gray dashed card with "?" for name and look
      with what wins it (the Completed color, once Digamma is beaten: Unlock · 100), no Unlock, never from a box; who bought Gold
      Rush before keeps it (now Completed); the names Completed and Mastered in a slow shine, gold and blue
- [ ] Completed color: black tiles, and gold tiles in polished gold, as the gold rim of a finished
      level (light at the top left, deep further on), its shades of gold slowly flowing, with two soft lights drifting across them (each its own way,
      never in step).
      Flipping stays smooth (try fast taps on an older phone, against Classic)
- [ ] Every style and color: a flipped tile's other side is its mirror image (a Leaf points the other
      way, Digamma's cobbles mirrored),
      changing halfway through the turn, never before or after; a solved board still turns square
- [ ] Mastered color: the same as Completed's, in blue: blue-black tiles, and blue tiles whose
      blues (the mastered name's) slowly flow, with two cool lights drifting across them
- [ ] No Completed or Mastered style anywhere (shop, prizes); a save wearing one shows square tiles
- [ ] Beat Digamma's Solve it: Digamma color and pattern, Cursed color and style are yours (the popup
      says so); a save that beat it already gets Cursed on start
- [ ] Cursed color / style: its shop card shows nine different colors / nine different styles (no
      pattern of the style you wear on them); put
      on, every screen you open (a level, the next level, home, the shop) has another color / style
      at random, never a special one; Cursed color with a chosen style keeps that style, and the
      other way round
- [ ] Digamma open, not beaten: the home screen's logo and background in red and black, whatever
      color is on (the boards keep it); beaten: back to your own color
- [ ] Every bonus star: on the home screen the logo's letters turn over one by one into WELL DONE!
      in blue glass, the Ranked card, the trophy and Digamma's card pop
      into ice blue (Digamma's card: "ϝ · Digamma · The final challenge", a crown and Mastered, six
      stars), then the popup ("Flip God" in the blue shine, the Mastered look for sale; Later / To the shop); it stays so after
- [ ] Mastered home screen, Digamma's card: as a mastered stage's (ice, sparkles), "ϝ · Digamma",
      THE FINAL CHALLENGE on the right, a crown and Mastered, and six ice stars, centered, glowing
- [ ] Mastered home screen: the title's tiles in faceted blues (not a color in the shop), dark and light in
      turn; the leaderboard button faceted dark blue in an ice rim, its trophy white; the Ranked
      card's stopwatch blue, as a mastered stage's Greek letter; the #1 player shining as a Flip God's name
- [ ] Leaderboards: "Flip God" (not Flip Master) behind the name of a player with every bonus star
- [ ] Digamma's page: every won level shows its board as Solve it's does (a picture of the board,
      cobblestones and all), in a rim with glimmers and a sheen: gold for Solve it, ice blue for the
      bonus stars
- [ ] Compare: no gold line between the Flips and Moves leaderboards
- [ ] Before beating the final's Solve it: the shop lists Digamma last under Dark colors and last
      under Styles, locked, saying "Beat Digamma" (no Unlock); mystery boxes never give them
- [ ] Beat it, then back on the home screen: a popup "Digamma's look is yours!" (once; Later
      closes it, To the shop opens the shop); both are yours there; Digamma color = blood red and black, Digamma pattern = square tiles
      with the final's faint cobblestones
- [ ] Beaten (any Digamma level): tap its board on the final's page: a popup "Play again", "Do you want to include the warm-up stage?",
      Full run and Skip side by side (Skip: straight to the board, with no clock and no time limit); Try again keeps the choice
- [ ] A player who beat it before this version has both as soon as the app opens (and the popup)
- [ ] Continue after a solve: 6x6 Solve it and 7x7 Fewest moves (the last bonus star) go to the home
      screen, the other four back to the final's page
- [ ] After a solve on the final's Solve it, Continue goes to the home screen; the final's page then has no
      "Are you ready? One last board..." and its first level has no "Solve it" above it, but a row of three: on the left the board, a third of the screen wide, in a gold rim with glimmers,
      "Solved ★" under it; beside it two gray question marks, each with the blue bonus star and
      "1000" / "2000" at its foot, and a lock and "Locked" under it (Flips-only and Fewest moves open at 1000 and 2000 bonus stars); under that
      row a second one, the 7x7 levels, at 3000, 4000 and "All"; the names under the squares one short
      word each, fitting a narrow phone: Solved (or Solve), Flips, Moves; above each row a line with "6×6" or "7×7" in it,
      as above a stage's groups
- [ ] Mu's bonus levels: 333 (one fewer); every bonus star together, the final's five included, is
      still 5000 (Flip Master, the leaderboard's look, the mastery popup only then)
- [ ] Each of the six levels has its own board: 6x6 Solve it as before (12 moves, 2 forces), 6x6
      Flips-only (18 flips) and Fewest moves new boards, then the three 7x7 ones; the hints work on
      each; a won one (but Solve it) shows its board drawn small; the blue ones count as bonus stars
      (the home card shows them too)
- [ ] The home screen's final card ("Are you ready?") always shows six stars, one gold and five
      blue, however many bonus stars you have; each fills in when won
- [ ] The clock starts at 5:00 on every level (no clock after Skip)
- [ ] Every level starts with warm-ups (the line of circles above, Digamma's letter at its end):
      the 6x6 levels' on 5x5 boards: Solve it 11 of 3 flips (stars fly into the counter, as before),
      Flips-only 10 of 4, Fewest moves 10 of 5; the 7x7 levels' on 6x6 boards, new every time: Solve
      it 10 of 5 flips, Flips-only 10 of 5, Fewest moves 10 of 6 (tap flips, hold forces, Undo and
      Reset under it); the 5x5 warm-ups each in a random color and style (never Digamma's), the 6x6 ones looking like
      Digamma's board (red and black, faint cobblestones, the black tiles' red rims, the glow round it)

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
