# The levels

How the levels are chosen. Back to [the documentation](../index.md).

Each level can earn three stars:

1. solve it, in any number of moves
2. solve it with flips only, in the fewest flips possible (*minFlips*)
3. solve it in the fewest moves possible, flips and forces (*minMoves*)

`npm run curate` goes through all 2^25 (33.5 million) boards. It keeps a board when:

- **minMoves < min(yellow, green)**: forcing every tile of one color doesn't earn the third star
- **it can be solved with flips only**: otherwise the second star can't be earned (only 1 in 4
  boards can)
- **minMoves ≤ minFlips**: always so (flips are moves too). When equal, the flips-only solution
  is also the fewest moves and earns both the second and third star (so in the easiest stages,
  where forces never help, a perfect flips-only solve earns all three stars)
- **minFlips ≥ 2** (`MIN_DIFFICULTY` in the script); the 1-flip stage is the hand-made tutorial
- **after δ Delta (more than 4 flips): minMoves < minFlips** (`STRICT_AFTER` in the script), so
  the third star always needs a force and a different solution than the second. (Not in Delta
  itself: no 4-flip board can be solved in fewer than 4 moves, so it would be empty.)

The difficulty (the tier, or stage) is minFlips: the flips-only star is the hard one, so a
level whose flips-only solution is longer is harder. Within a stage, levels are graded by
minMoves (fewer moves first); in the app a line between them says their number of moves. From γ
Gamma on, every stage has 16 to 32 levels: a stage with 1 grade has 16, with 2 or 3 grades 8 per
grade, with 4 or more grades 4 per grade (`perGrade` in the script). The exceptions: Gamma and
Delta are easy, so they have only 8 and 12 (`STAGE_COUNT`), Zeta only 4 of its easiest
grade, 3 moves, and Kappa none of its 2 moves (left out of its bonus levels too); the 20 levels
they gave up went to harder grades, 8 instead of 4: Eta's 6 moves, Theta's 7 moves, and Mu's 6, 7
and 8 moves (`GRADE_COUNT`). A grade with fewer boards
than its share is left out (it happens twice: one 2-move board at 11 flips, one 4-move board at
12 flips). The first stage, α Alpha, is a tutorial made by hand (`TUTORIAL`): the
two guided steps (a plus in the middle, 1 flip; a single odd tile diagonally next to the middle,
1 force). The one other single-tile board that flips alone can also clear (the middle tile) is
Alpha's bonus level (`ALPHA_LEVELS`): so the stages have 666 stars, the number at which the final
challenge opens. β Beta (2 flips) is made by hand too (`BETA`): the random 2-flip boards
were too trivial, so it has 4 chosen ones, each given by its two flips as (row, column). The
first two are the tutorial's last steps, one ending green and one yellow. The first (two plus signs)
replaced a level after 1.0.9; the stars on that one are copied to it (`REPLACED` in `progress.ts`). Then
γ Gamma (3 flips) up to μ Mu (12 flips). Rotations, mirror images and color swaps of a board
are the same puzzle, so each is kept only once; it is shown turned or mirrored at random, and in
each grade half the levels end on each color, so the color to aim for can't be guessed.

Alpha 2 and Bonus Alpha 1 (single tiles) take 8 and 11 flips for the flips-only star, far more than their
stage: the level screen marks that goal **Expert** with a red tag (`expertFlips` in
`levels.ts`: any level whose minFlips is above its stage's difficulty).

**Released levels stay.** The script first reads the current `levels.json` and keeps every level
in it, exactly as it is shown, as long as its grade still has room; new boards only fill up the
rest. At the end it lists any released level it had to leave out: players lose the stars they
earned there (see [Updating the game](#updating-the-game-without-players-losing-progress)).

The script picks the levels at random within each grade. Most boards have a middling minFlips, so a plain random pick per tier would
hardly include the easiest and hardest grades; picking per grade gives every grade the same
share. The levels are sorted by minFlips. In the app, a head stays at the top of a stage's
screen, under the top bar: the number of moves of the grade in view, its stars, arrows to the
grades before and after, and a dot per grade. The levels scroll up behind it, with a line
between the grades saying their number of moves (and for a locked grade, what opens it). An
arrow or a dot scrolls to a grade, its first row right under the head. The random picks use a fixed seed per tier, so every run picks the same levels, and
adding or removing a tier doesn't change the others. The script prints how many levels each
grade has and how many were picked.

Result of the current run:

| Stage (minFlips) | Unique levels available | Grades (minMoves) | Levels |
|---|---|---|---|
| α Alpha (1) | made by hand | 1 | 2 |
| β Beta (2) | made by hand | 2 | 4 |
| γ Gamma (3) | 318 | 3 | 8 (γ 1 made by hand: 3 forces or 3 flips) |
| δ Delta (4) | 1,660 | 4 | 12 |
| ε Epsilon (5) | 87 | 3–4 | 16 (8 + 8) |
| ζ Zeta (6) | 2,176 | 3–5 | 20 (4 + 8 + 8) |
| η Eta (7) | 25,454 | 2–6 | 24 (4 + 4 + 4 + 4 + 8) |
| θ Theta (8) | 108,323 | 3–7 | 24 (4 + 4 + 4 + 4 + 8) |
| ι Iota (9) | 166,473 | 2–8 | 28 |
| κ Kappa (10) | 121,222 | 3–9 | 28 |
| λ Lambda (11) | 24,458 | 3–9 | 28 |
| μ Mu (12) | 1,625 | 5–8 | 28 (4 + 8 + 8 + 8) |

No board needs more than 9 moves when forces are allowed. The script reads its numbers from the
solution tables; a sample of the levels was also checked with a separate brute-force solver.

## Bonus levels

Every stage also has **bonus levels**: boards of the same difficulty, by the same rules, that
aren't in the game anywhere else. The script picks 200 per stage, 600 stars (`BONUS_PER_STAGE`),
in whole rows of 4, shared out over the grades a row at a time, in turn: as evenly as can be, and
a grade that runs out of boards leaves its share to the others. Some have another number
(`BONUS_COUNT`; where that isn't whole rows, the last row is short): Alpha's is its third
tutorial board, Beta's come from the 2-flip boards the rules find (not its hand-made levels),
Gamma, Delta and Epsilon have 66 each (Epsilon has just 68 new boards), Zeta 100, and Mu, the
last stage, 333 (334 until one made room for Digamma's 7x7 board). So the bonus levels give 4995
stars in all, 1665 levels; with the final challenge's five blue stars, 5000:

| Stage | Bonus levels | Per grade (moves: levels) |
|---|---|---|
| α Alpha | 1 | 1: 1 (the middle tile) |
| β Beta | 33 | 2: 33 |
| γ Gamma | 66 | 3: 66 |
| δ Delta | 66 | 4: 66 |
| ε Epsilon | 66 | 3: 16, 4: 50 |
| ζ Zeta | 100 | 3: 12, 4: 44, 5: 44 |
| η Eta | 200 | 3: 36, 4: 56, 5: 56, 6: 52 |
| θ Theta | 200 | 40 each (3–7) |
| ι Iota | 200 | 2: 4, 3: 36, then 32 each (4–8) |
| κ Kappa | 200 | 32 each (3–7), 8: 28, 9: 12 |
| λ Lambda | 200 | 3: 4, 40 each (4–7), 8: 36 |
| μ Mu | 333 | 5: 68, 6: 88, 7: 88, 8: 89 |

The **final challenge** (Digamma, ϝ: `src/screens/final.ts`) opens once every stage is complete,
at 666 stars. The first time the home screen shows after that, a short scene plays that can't be
tapped or scrolled (`finalReveal.ts`, `final-reveal.css`; once, saved as `final-revealed-v1`): the
star count glitches (the rest of the screen dimmed; a popup, "Something is happening...", waits
for Continue), lightning strikes, and the count, a seal, cracks and bursts open, its halves
falling away; Digamma comes out of it as a shape of white light, flies to the middle and ignites;
then a dark popup leads to the challenge (*Face it*) or shows its card at the bottom of the home
screen (*Not yet*). Its *Solve it* run, 11 warm-ups and the board, adds 34 stars: 700 in all.

The script also picks the final challenge's **warm-ups** (`src/levels/warmups.json`), not as
levels: 200 more Gamma boards (3 flips, not in the game), and boards of 4 and 5 flips from those
tiers (any of them, levels too: there are only 87 of 5 flips). Each of Digamma's six levels is a
run of warm-ups, then its board (`WARMUPS` in `src/screens/final.ts`): the 6x6 levels' on 5x5
boards, Solve it 11 of 3 flips (their stars count), Flips-only 10 of 4, Fewest moves 10 of 5; the
7x7 levels' on 6x6 boards, made in the app (a few random tiles flipped: on 6x6 that many flips is
the only way), 10 each of 5, 5 and 6 flips. The 5x5 ones are drawn at random, each turned,
mirrored and maybe color-swapped, each in a random look (never Digamma's); the 6x6 ones in the
board's own look; nothing is saved about them.

In the game:
- **They are bought with coins, once their stage is complete** (every star), and Theta too (that introduces them): 150 coins; the
  others by their size, Alpha's 10, Beta's 25, Gamma's to Epsilon's 50, Zeta's 100, Mu's 200
  (`bonusCostOf` in `progress.ts`). They are offered on the home screen, on a blue strip
  joined to the bottom of the stage's card ("Bonus levels, 56 new puzzles", and *Unlock for
  150*), and on the stage's screen (the swap button in its top bar, with a small lock).
  Completing them pays nothing back: their stars, and the stage's card turning *Mastered*, are
  the reward. The stages' own rewards (50 each, `STAGE_REWARD`: 600 in all) pay for about half of
  them (1,235 in all), so a perfect player (no hints, nothing from the shop) watches 64 videos to
  play every bonus level (a test checks this: `tests/unit/progress.test.ts`, "the whole game takes 64
  videos without hints"); the stages themselves stay free. As soon as a player wants hints, or
  the shop, it takes more videos, or coin packs. *Unlock all* in the shop doesn't include them.
  The purchase is saved per stage (by the bonus levels' id), not per level: bonus levels added in
  an update are open to whoever bought them.
- **On the home screen**, once they are bought, the stage's card gets a second bar right under
  its first, for the bonus stars, and the card then opens on the bonus levels (on the normal levels again once the stage is mastered).
- **In the stage**, a small round button in the top bar, like a phone's camera switch (two
  arrows round a small grid), goes to the stage's own levels and, from there, back to the bonus
  levels. Both sides keep the levels in the same place and size: the stage's side has an empty
  band at the top where the bonus side shows its grade, and the bonus pages leave the room of
  the stage's grade labels as margins. The bonus levels have a **page
  per grade**, like the pages of a phone's home screen: swipe left or right between them (on a
  computer, drag them with the mouse). Above the levels: the grade's number of moves and stars,
  an arrow on each side to the page before and after, and a dot per page showing which one
  you're on (a complete grade's dot is gold, and a dot can be tapped). Every grade is open at
  once.
- **Every bonus star of a stage** (a big achievement) makes its card **Mastered**: deep blue
  with a fine diamond pattern and twinkling sparkles, an ice-blue glowing rim, a blue Greek letter and
  difficulty stars, and both bars turned into rods of energy (a white-hot core, pulses flowing
  along, flashes racing through, in step); no star count. The first time the home screen shows
  it, the card turns from *Completed* to *Mastered* before the player's eyes (`masterAnim.ts`;
  once per stage, saved as `mastered-shown-v1`): the bars' laser pulse runs through them and
  turns them into rods, the blue diamond lattice crawls in tile by tile in a random-looking
  order, the gold letter, difficulty stars and rim fade into blue, and a brief flash adds the
  last details: Mastered and the sparkles, with a chime of bells.
- **Their stars are blue**, everywhere: on their screen, during and after a bonus level, and in
  their counts. They are counted apart: at the top of the home screen, next to the stages'
  stars, a second count (once any bonus levels are open), and on a complete stage's card, in
  place of the stage's own count. They don't count towards opening the
  next stages, the Codex, ranked mode or the stage's coin reward.

In the code, a stage's bonus levels are a tier of their own (`BONUS_TIERS` in `levels.ts`), with
`main` set to their stage. A tier's `id` is what addresses and the wallet use: a stage's id is
its difficulty (as before, so old saves still fit), its bonus levels' id is 100 + the difficulty.
So `#/tier/105` is Epsilon's bonus levels, and `#/level/105/12` is *Bonus Epsilon 12*. Released
bonus levels stay too, like the stages' levels.
