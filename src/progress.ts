// What the player has, saved on the device with Capacitor's Preferences plugin: stars, coins,
// the difficulties opened with coins, the skins bought, the hints bought, and the recorded
// solves of each level (to replay them). In the app it is stored natively (Android SharedPreferences, iOS UserDefaults),
// which the system doesn't clear like a web page's storage; in the browser the plugin falls
// back to localStorage.
//
// A level's stars and hints are kept by its board's standard form (level.key, see levels.ts),
// not its id or number, so they stay with the level when the curation script is run again: when
// the levels move around, or are shown turned, mirrored or with swapped colors. Its recorded
// solves are moves on the board as shown, so they are kept by the board itself.
import { Preferences } from "@capacitor/preferences";
import { solveFlips, type Move } from "./game/flipTiles";
import { ALL_TIERS, BONUS_TIERS, TIERS, bonusOf, findTier, standardForm, type Level, type Tier } from "./levels/levels";
import { log } from "./log";
import { HINT_COST } from "./monetization";
import { seeded, shuffle } from "./random";
import { ALL_BONUS_STARS } from "./ranked/rules";
import { DEFAULT_SKIN, SHAPES, SKINS, SQUARE, findShape, findSkin, type Look, type Shape, type Skin, type Special } from "./skins";

export const STAR_SOLVED = 1; // solved, in any number of moves
export const STAR_FLIPS = 2; // flips only, in the fewest flips
export const STAR_MOVES = 4; // the fewest moves
export const STARS = [STAR_SOLVED, STAR_FLIPS, STAR_MOVES];
export const ALL_STARS = STAR_SOLVED | STAR_FLIPS | STAR_MOVES;

// A tier opens when the player has earned UNLOCK_SHARE of all the stars of the tiers before it
// (rounded up), or when it is bought with coins. Alpha is always open. So the cost grows with the
// game: Gamma needs 15 of the 18 stars of Alpha and Beta, and so on. The exception is Beta, which
// opens sooner (BETA_STARS of Alpha's 6: what the tutorial's two steps there give) to get new players going.
export const UNLOCK_SHARE = 0.8;
export const BETA_STARS = 5;

// The stars a tier needs, earned in the tiers before it (by its place in the list: 0 = Alpha)
export const unlockStars = (i: number) =>
  i === 1
    ? BETA_STARS
    : Math.ceil(UNLOCK_SHARE * TIERS.slice(0, Math.max(0, i)).reduce((n, t) => n + maxStars(t), 0) - 1e-9);

// Whether a tier is open is worked out anew every time, from the stars on the levels in the game
// now: only the stars of the tiers before it count (not stars further on, nor stars on levels
// since taken out of the game). Nothing is remembered, except what was bought with coins.

// Within a tier, a group of levels (a grade) opens when this many stars are earned in the group
// before it (or all of them, for a group with fewer stars than this)
export const UNLOCK_GRADE_STARS = 10;

// Coins
// The coins of the whole game: none to start + 50 for each of the 12 stages = 600, nearly enough
// for the 25 skins to find (25 each), when nothing else is bought; not for the 12 shapes as well
// (another 300). The bonus levels pay back most of what they cost (below). The rest comes from
// videos and coin packs: hints are what the harder levels make players want.
export const STARTING_COINS = 0; // what a new player gets
export const UNLOCK_COST = 100; // to open a difficulty early
export const GRADE_UNLOCK_COST = 50; // to open the next group of levels in a difficulty early
// (what a hint costs, and everything else about money: monetization.ts)
export { HINT_COST };
export const SKIN_COST = 25; // a mystery box in the shop: a random new skin, or a new shape
export const PICK_COST = 100; // a skin or shape of the player's choosing (the shop's Unlock)
export const BOX_BUNDLE = 10; // at most this many boxes opened at once (Open 2 to Open 10: as many as the coins pay for)
// Everything at once, in the shop: every stage, group of levels, skin and shape. Bought one by
// one that is 11 stages x 100 + 25 skins and 12 shapes x 25 = 2,025 coins, plus the groups of
// levels (50 each).
export const UNLOCK_ALL_COST = 10_000;
export const STAGE_REWARD = 50; // for completing a stage: every star in it
// A stage's bonus levels: bought with coins once the stage is complete. Completing them pays
// nothing back: their stars, and the stage's card turning Mastered, are the reward. 150 (200
// levels); others by their size (BONUS_PRICES): Alpha's (1 level) 10, Beta's (33) 25, Gamma's,
// Delta's and Epsilon's (66) 50, Zeta's (100) 100, Mu's (333) 200: 1,235 in all, against the
// stages' rewards, 12 x 50 = 600. So a player who never needs a hint watches videos (or buys
// coins) to play every bonus level; the stages alone stay free.
export const BONUS_UNLOCK_COST = 150;
const BONUS_PRICES: Record<string, number> = {
  Alpha: 10, Beta: 25, Gamma: 50, Delta: 50, Epsilon: 50, Zeta: 100, Mu: 200,
};
// What a stage's bonus levels cost
export const bonusCostOf = (tier: Tier) => BONUS_PRICES[tier.stage] ?? BONUS_UNLOCK_COST;

// The two solutions a level's hints show: "flips" (only flips, the second star) and "moves"
// (the fewest moves, the third star)
export type HintGoal = "flips" | "moves";

// What is saved, each under its own key
let stars: Record<string, number> = {}; // level key -> star bits
// level key -> when its last new star was earned (ms since 1970). For the leaderboard to come:
// players with the same stars rank by who got there first, also for stars earned offline.
let starTimes: Record<string, number> = {};
let entries: Record<number, number> = {}; // a stage's difficulty -> the board it discovered
// The wallet: coins, the tiers and groups of levels opened with coins (by Tier.id: a stage's
// difficulty; a group as "id/minMoves", see gradeKey), the skins and shapes owned and the ones in use, the
// stages whose completion reward was paid (by difficulty), and the version of this format (see
// migrate)
const WALLET_VERSION = 3;
const NEW_WALLET = () => ({
  coins: STARTING_COINS, unlocked: [] as number[], grades: [] as string[], skins: [DEFAULT_SKIN], skin: DEFAULT_SKIN,
  shapes: [SQUARE], shape: SQUARE, rewarded: [] as number[], version: WALLET_VERSION,
  purchases: [] as string[], // the store transactions whose coins were added (see creditPurchase)
  boughtCoins: 0, // all coins ever bought with real money (Reset progress gives them back)
  gifts: {} as Record<string, number>, // reward of a promo code -> the coins that came with it (see creditGift)
  refunded: [] as string[], // removed styles whose coins were given back (see refundRemoved)
});

// Released styles taken out of the game: an owner gets a mystery box's price back, once. Their ids
// stay in the saved wallet (an older version, put back in the stores, still finds them)
const REMOVED_SHAPES = ["daisy", "strawberry", "crown"];
function refundRemoved() {
  const due = REMOVED_SHAPES.filter((id) => wallet.shapes.includes(id) && !wallet.refunded.includes(id));
  if (due.length === 0) return;
  wallet.coins += SKIN_COST * due.length;
  wallet.refunded.push(...due);
  log("info", `Refunded removed styles: ${due.join(", ")}`);
  write(KEYS.wallet, wallet);
}
let wallet = NEW_WALLET();
// level key -> hints bought per goal (also the final challenge's, whose goals include "solve")
let hints: Record<string, Partial<Record<string, number>>> = {};
// board -> solves to replay, as moves (tile, + 32 for a force): the last ones that earned the
// flips star and the moves star
type Recorded = Partial<Record<ReplayKind, number[]>>;
let replays: Record<string, Recorded> = {};

// The player finished the tutorial (see tutorialStep)
let tutorialDone = false;
// In the tutorial: the stage whose card the player opened, and the one whose first level they picked
// (by id; see tutorialScreen). Not saved: closed halfway, the stage is introduced again
let tutorialOpened = 0;
let tutorialPicked = 0;
// The ranked lesson was done (see rankedLessonDue)
let rankedAnnounced = false;
// The final challenge's reveal was shown (see finalRevealDue)
let finalRevealed = false;
// The day the popup suggesting a hint, to a player stuck on a level, was last shown, as
// "2026-11-29" (see hintNudgeDue); null: never (an older save's true: as never too)
let hintNudged: string | boolean | null = null;
// The shop lesson (see shopLessonStep): 0 not done, 1 the color opened, 2 done
let shopLesson = 0;
// The popup introducing bonus levels was shown (see bonusIntroDue)
let bonusIntroduced = false;
// The stages whose turning Mastered was shown (by id; see newlyMastered); null: never saved yet
let masteredShown: number[] | null = null;
// The popup for a player with every bonus star was shown (see masteryDue)
let masteryShown = false;
// The popup saying the devil's color and pattern are the player's was shown (see devilLookDue)
let devilLookShown = false;
// The shop's sections the player folded shut (shop.ts: "skin-bright", "shape-special", ...)
let shopFolded: string[] = [];

const KEYS = {
  stars: "progress-v1", wallet: "wallet-v1", hints: "hints-v1", replays: "replays-v1", tutorial: "tutorial-done-v1",
  starTimes: "star-times-v1", entries: "discoveries-v1" /* (the Codex; the old name stays, so saved entries are kept) */,
  rankedAnnounced: "ranked-announced-v1", finalRevealed: "final-revealed-v1",
  masteredShown: "mastered-shown-v1", hintNudged: "hint-nudged-v1", shopLesson: "shop-lesson-v1",
  bonusIntroduced: "bonus-intro-v1", masteryShown: "mastery-shown-v1", devilLookShown: "devil-look-shown-v1",
  shopFolded: "shop-folded-v1",
};

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const { value } = await Preferences.get({ key });
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback; // unreadable: start afresh rather than not starting at all
  }
}

const write = (key: string, value: unknown) => void Preferences.set({ key, value: JSON.stringify(value) });

export async function loadProgress() {
  let saved: Partial<ReturnType<typeof NEW_WALLET>>;
  let shopSaved: number | null; // (null: that lesson never began)
  let bonusSaved: boolean | null;
  [stars, saved, hints, replays, tutorialDone, starTimes, entries, rankedAnnounced, finalRevealed, masteredShown, hintNudged, shopSaved, bonusSaved, masteryShown, devilLookShown, shopFolded] = await Promise.all([
    read(KEYS.stars, {}),
    read(KEYS.wallet, {}),
    read(KEYS.hints, {}),
    read(KEYS.replays, {}),
    read(KEYS.tutorial, false),
    read(KEYS.starTimes, {}),
    read(KEYS.entries, {}),
    read(KEYS.rankedAnnounced, false),
    read(KEYS.finalRevealed, false),
    read<number[] | null>(KEYS.masteredShown, null),
    read<string | boolean | null>(KEYS.hintNudged, null),
    read<number | null>(KEYS.shopLesson, null),
    read<boolean | null>(KEYS.bonusIntroduced, null),
    read(KEYS.masteryShown, false),
    read(KEYS.devilLookShown, false),
    read<string[]>(KEYS.shopFolded, []),
  ]);
  // (a wallet saved before skins existed has none; one saved before versions is version 1; a new
  // player has none saved: the newest version)
  const isNew = Object.keys(saved).length === 0;
  wallet = { ...NEW_WALLET(), ...saved, version: saved.version ?? (isNew ? WALLET_VERSION : 1) };
  // (a player who already found a color or shape knows the shop; one who already bought bonus
  // levels knows them. After the wallet is read: before, these saw a new player's. Only if that
  // lesson never began: a player who closed the app halfway through it bought them in the lesson,
  // and goes on where they were)
  shopLesson = shopSaved ?? (wallet.skins.length > 1 || wallet.shapes.length > 1 ? 2 : 0);
  // (stopped halfway in an older version, which then skipped the rest, and found a shape since: done)
  if (shopLesson === 1 && wallet.shapes.length > 1) shopLesson = 2;
  bonusIntroduced = bonusSaved ?? wallet.unlocked.some((id) => BONUS_TIERS.some((b) => b.id === id));
  // Skins and shapes taken out of the game since: their ids stay saved (an older version, put back
  // in the stores, still finds them) but count for nothing here (never in SKINS or SHAPES); one
  // that was on is swapped for the start's (Classic, the square)
  refundRemoved();
  // (prizes won before they existed: given now)
  if (isFinalOpen()) giveSpecials("complete");
  if (hasFinalStar("solve")) giveSpecials("digamma");
  if (hasMastered()) giveSpecials("master");
  if (!wallet.skins.includes(wallet.skin) || !SKINS.some((s) => s.id === wallet.skin)) wallet.skin = DEFAULT_SKIN;
  if (!wallet.shapes.includes(wallet.shape) || !SHAPES.some((s) => s.id === wallet.shape)) wallet.shape = SQUARE;
  migrate();
  copyStars();
  enforceForceLimits();
}

// --- updates of the game: what the player has stays theirs ----------------------------------
//
// Rules for changing the game without players losing anything (see docs/developer/deploy/web.md, "Updating the game"):
//   - a level is saved by its board, so a released level must stay in levels.json (the curation
//     script keeps them); stars on a level that leaves stay saved, but don't count. A level that
//     another one replaces: its stars are copied to that one (REPLACED, below)
//   - saved data in an older format is converted once, here (migrate)

// Version 1 saved a bought group of levels by its place in the tier ("difficulty:index"). These
// were the groups of that version, by place: their minMoves.
const V1_GRADES: Record<number, number[]> = {
  1: [1], 2: [2], 3: [3], 4: [4], 5: [3, 4], 6: [3, 4, 5], 7: [2, 3, 4, 5, 6], 8: [3, 4, 5, 6, 7],
  9: [2, 3, 4, 5, 6, 7, 8], 10: [2, 3, 4, 5, 6, 7, 8, 9], 11: [2, 3, 4, 5, 6, 7, 8, 9], 12: [4, 5, 6, 7, 8],
};

function migrate() {
  if (wallet.version >= WALLET_VERSION) return;
  log("info", `Saved wallet converted from version ${wallet.version} to ${WALLET_VERSION}`);
  if (wallet.version === 1) {
    // Bought groups: by place -> by minMoves
    wallet.grades = wallet.grades.map((g) => {
      const [difficulty, index] = g.split(":").map(Number);
      const minMoves = V1_GRADES[difficulty]?.[index];
      return minMoves === undefined ? g : `${difficulty}/${minMoves}`;
    });
  } else if (wallet.version === 2) {
    // Version 2 also wrote every stage and group that was open into these lists, to keep them
    // open (and opened stages by all the stars saved, also on levels no longer in the game). That
    // can't be told apart from what was bought, so both lists start over: what is open now follows
    // from the stars alone.
    wallet.unlocked = [];
    wallet.grades = [];
  }
  wallet.version = WALLET_VERSION;
  write(KEYS.wallet, wallet);
}

// Levels swapped for others: the stars earned on the old one are the new one's, so a stage that was
// complete stays complete (and with it the final challenge, which needs every stage). Safe to run
// at every start. The old ones stay saved (they count for nothing here): an older version, put back
// in the stores if this one fails, still finds them.
const REPLACED: [string, Level][] = [
  // (after 1.0.9: Beta's fourth, for the tutorial's two plus signs, now its first)
  ["11111 01111 00111 00111 00011", TIERS[1].levels[0]],
  // (after 1.0.9: Gamma's first, for one that takes 3 forces or 3 flips)
  ["10000 01100 11000 11000 10000", TIERS[2].levels[0]],
];
function copyStars() {
  const copied: string[] = [];
  for (const [board, level] of REPLACED) {
    const old = standardForm(board);
    if ((starsOf(level) | (stars[old] ?? 0)) === starsOf(level)) continue; // (none, or nothing new)
    stars[level.key] = starsOf(level) | stars[old];
    starTimes[level.key] ??= starTimes[old] ?? Date.now();
    copied.push(level.id);
  }
  if (!copied.length) return;
  log("info", `Stars copied to the levels that replace theirs: ${copied.join(", ")}`);
  write(KEYS.stars, stars);
  write(KEYS.starTimes, starTimes);
}

// Levels got a limit on forces after players had already solved them. A moves star whose recorded
// solve used more forces than the level now gives is taken back, with that recording, so the level
// can be earned again within the limit. Only the moves star can be checked: it and the flips star
// are the only solves recorded, and a flips-only solve has no forces. Safe to run at every start:
// a solve made since the limit can't break it.
function enforceForceLimits() {
  const taken: string[] = [];
  for (const level of ALL_TIERS.flatMap((tier) => tier.levels)) {
    const solve = recorded(level.board).moves;
    if (!Array.isArray(solve) || !(starsOf(level) & STAR_MOVES)) continue;
    if (solve.filter((move) => move & 32).length <= level.maxForces) continue;
    stars[level.key] &= ~STAR_MOVES;
    delete replays[level.board].moves;
    taken.push(level.id);
  }
  if (!taken.length) return;
  log("info", `Moves star taken back (too many forces): ${taken.join(", ")}`);
  write(KEYS.stars, stars);
  write(KEYS.replays, replays);
}

export async function resetProgress() {
  stars = {};
  // Coins bought with real money are the player's: they come back, and the purchases stay
  // known (so none is ever credited twice). The same for the coins of promo codes.
  const { purchases, boughtCoins, gifts } = wallet;
  const given = Object.values(gifts).reduce((n, c) => n + c, 0);
  wallet = { ...NEW_WALLET(), purchases, boughtCoins, gifts, coins: STARTING_COINS + boughtCoins + given };
  hints = {};
  replays = {};
  starTimes = {};
  entries = {};
  tutorialDone = false;
  rankedAnnounced = false;
  finalRevealed = false;
  masteredShown = [];
  hintNudged = null;
  shopLesson = 0;
  bonusIntroduced = false;
  masteryShown = false;
  devilLookShown = false;
  tutorialOpened = tutorialPicked = 0;
  await Promise.all(Object.values(KEYS).map((key) => Preferences.remove({ key })));
  write(KEYS.wallet, wallet);
}

// --- the debug screen (see screens/debug.ts) -------------------------------------------------

// Everything saved, as one piece of text (to copy off a phone, or to load on another one)
export async function exportSave(): Promise<string> {
  const saved: Record<string, unknown> = {};
  for (const key of Object.values(KEYS)) {
    const { value } = await Preferences.get({ key });
    if (value !== null) saved[key] = JSON.parse(value);
  }
  return JSON.stringify({ game: "flip-tiles", exported: new Date().toISOString(), saved });
}

// Load what exportSave gave (replacing everything saved now), then start from it as the app does
export async function importSave(text: string) {
  const parsed = JSON.parse(text);
  if (parsed?.game !== "flip-tiles" || typeof parsed.saved !== "object") throw new Error("This isn't a Flip Tiles save");
  await Promise.all(Object.values(KEYS).map((key) => Preferences.remove({ key })));
  await Promise.all(Object.entries(parsed.saved as Record<string, unknown>)
    .filter(([key]) => (Object.values(KEYS) as string[]).includes(key))
    .map(([key, value]) => Preferences.set({ key, value: JSON.stringify(value) })));
  await loadProgress();
}

// Test builds only (the debug screen): coins for nothing, not counted as bought
export function giveTestCoins(amount: number) {
  wallet.coins += amount;
  write(KEYS.wallet, wallet);
}

// Test builds and developing only: every star of every level, and the tutorial done (every stage
// and ranked difficulty opens; stage rewards are paid on the home screen as usual)
export function giveAllStars() {
  for (const level of ALL_TIERS.flatMap((t) => t.levels)) stars[level.key] = ALL_STARS;
  tutorialDone = true;
  write(KEYS.stars, stars);
  write(KEYS.tutorial, true);
}

// --- developing only: the console commands (devConsole.ts) -------------------------------------

// The stars of these tiers' levels set to `bits` (ALL_STARS: every star; 0: none), and the
// tutorial done
export function devSetStars(tiers: Tier[], bits: number) {
  for (const level of tiers.flatMap((t) => t.levels)) {
    if (bits) stars[level.key] = bits;
    else delete stars[level.key];
  }
  tutorialDone = true;
  write(KEYS.stars, stars);
  write(KEYS.tutorial, true);
}

// These tiers opened for free, every group of them too: stages as if bought, bonus levels as
// bought (they still need their stage complete: see isTierOpen)
export function devOpen(tiers: Tier[]) {
  wallet.unlocked = [...new Set([...wallet.unlocked, ...tiers.map((t) => t.id)])];
  wallet.grades = [...new Set([...wallet.grades, ...tiers.flatMap((t) => t.grades.map((_, g) => gradeKey(t, g)).slice(1))])];
  write(KEYS.wallet, wallet);
}

// The coins set (not below 0; not counted as bought)
export function devSetCoins(amount: number) {
  wallet.coins = Math.max(0, Math.round(amount));
  write(KEYS.wallet, wallet);
}

// (dev console, ft.clearPurchases: as if no coins were ever bought: the bought coins taken off,
// and the purchases forgotten, so the first purchase counts as first again)
export function devClearPurchases(): number {
  const bought = wallet.boughtCoins;
  wallet.coins = Math.max(0, wallet.coins - bought);
  wallet.boughtCoins = 0;
  wallet.purchases = [];
  write(KEYS.wallet, wallet);
  return bought;
}

// A short account of what is saved
export const saveSummary = () => ({
  coins: wallet.coins,
  boughtCoins: wallet.boughtCoins,
  purchases: wallet.purchases.length,
  stars: `${totalStars()} of ${ALL_TIERS.reduce((n, t) => n + maxStars(t), 0)}`,
  levelsWithStars: Object.keys(stars).length,
  replays: Object.keys(replays).length,
  codexEntries: Object.keys(entries).length,
  walletVersion: wallet.version,
  tutorialDone,
});

// --- the tutorial ---------------------------------------------------------------------------

// A new player starts with the tutorial, one level after the other: Alpha's two (a tap, then a tap
// and hold), Beta's four (the first real puzzles, with a safety net: screens/practice.ts), which
// completes Beta (its coins, on the home screen), then Gamma's first, where the three
// stars are explained, then Alpha 2 again, to buy a hint (hintLessonDue). Beta and Gamma are opened by the player: see tutorialScreen. This is the level they are at, or null once it is done (also for a
// player who already has stars elsewhere: they have played before).
export function tutorialStep(): Level | null {
  if (tutorialDone) return null;
  const steps = [...TIERS[0].levels, ...TIERS[1].levels, TIERS[2].levels[0]];
  if (totalStars() > steps.reduce((n, l) => n + countStars(starsOf(l)), 0)) return null;
  // (Gamma's first is solved twice, with forces and with flips: until it has every star)
  // (all done: back to Alpha 2, whose flips-only star is left, for a hint)
  const [, hard] = TIERS[0].levels;
  const step = steps.find((l) => (l === TIERS[2].levels[0] ? starsOf(l) !== ALL_STARS : !(starsOf(l) & STAR_SOLVED)))
    ?? (starsOf(hard) & STAR_FLIPS ? undefined : hard);
  // (Beta and Gamma open with the stars the guided levels before them give; a save with fewer, from before the
  // tutorial existed, isn't led to a stage that is closed)
  return step && isTierOpen(findTier(step.tier)!) ? step : null;
}

// The tutorial's last step: on Alpha 2, the player buys a hint (home.ts leads there, level.ts does it)
export const hintLessonDue = () =>
  tutorialStep() === TIERS[0].levels[1] && starsOf(TIERS[2].levels[0]) === ALL_STARS;

export function finishTutorial() {
  tutorialDone = true;
  write(KEYS.tutorial, true);
}

// The screen the tutorial is on, the only one open (main.ts); null once it is done. A step is a
// level, but a new stage (Beta, Gamma) is opened by the player first: home, where popups introduce
// it and its card is the only thing to tap (home.ts; before Gamma also the shop, shopLessonStep), then the stage's screen, where its first level
// is (tier.ts).
export function tutorialScreen(): "home" | "tier" | "level" | null {
  const step = tutorialStep();
  if (!step) return null;
  // (Alpha 2 the second time, for a hint: opened from home too)
  if ((step.tier === TIERS[0].id && !hintLessonDue()) || (step.tier !== TIERS[0].id && step.number > 1) || tutorialPicked === step.tier) return "level";
  return tutorialOpened === step.tier ? "tier" : "home";
}
export const openTutorialStage = () => void (tutorialOpened = tutorialStep()!.tier);
export const pickTutorialLevel = () => void (tutorialPicked = tutorialStep()!.tier);

// --- stars --------------------------------------------------------------------------------

export const starsOf = (level: Level) => stars[level.key] ?? 0;

export const countStars = (bits: number) => STARS.filter((s) => bits & s).length;

// Add the stars of one solve to the level's best; returns the ones that are new
export function award(level: Level, earned: number): number {
  const before = starsOf(level);
  const fresh = earned & ~before;
  if (fresh) {
    stars[level.key] = before | earned;
    starTimes[level.key] = Date.now();
    write(KEYS.stars, stars);
    write(KEYS.starTimes, starTimes);
    // (every star of every stage: the Completed shape)
    if (isFinalOpen()) giveSpecials("complete");
  }
  return fresh;
}

export const tierStars = (tier: Tier) => tier.levels.reduce((n, l) => n + countStars(starsOf(l)), 0);
export const tierSolved = (tier: Tier) => tier.levels.filter((l) => starsOf(l) & STAR_SOLVED).length;
// (the bonus stages' stars too: they count only here, not towards opening the stages)
export const totalStars = () => ALL_TIERS.reduce((n, t) => n + tierStars(t), 0);
// The stars of the stages, and of the bonus levels: kept apart on the home screen. The stages'
// with the final challenge's Solve it run: FINAL_RUN_STARS, all or none (666 from the stages, the
// number at which it opens, and 34 from it, 700 in all).
export const FINAL_RUN_STARS = 34; // (11 warm-ups x 3, and the board's 1)
export const stageStars = () => TIERS.reduce((n, t) => n + tierStars(t), 0) + (hasFinalStar("solve") ? FINAL_RUN_STARS : 0);
// (with the final challenge's five blue ones: 4995 from the bonus levels and 5 from it, 5000 in all)
export const bonusStars = () =>
  BONUS_TIERS.reduce((n, t) => n + tierStars(t), 0) + BLUE_GOALS.filter((g) => hasFinalStar(g)).length;

// The most stars a tier can give
export const maxStars = (tier: Tier) => 3 * tier.levels.length;

// Every star of the tier earned
export const isTierComplete = (tier: Tier) => tierStars(tier) === maxStars(tier);

// --- the reward for completing a stage ------------------------------------------------------

// What completing a stage pays (bonus levels: nothing)
export const rewardOf = (_tier: Tier) => STAGE_REWARD;

// Pay the reward of each completed tier not paid for yet (once per tier, also for a stage
// completed before this reward existed; by Tier.id, so a stage's is its difficulty, as before);
// returns those tiers. The home screen calls it, and shows the coins flying from the stage's card
// to the coin pouch.
export function payStageRewards(): Tier[] {
  const due = TIERS.filter((t) => isTierOpen(t) && isTierComplete(t) && !wallet.rewarded.includes(t.id));
  if (!due.length) return [];
  wallet.coins += due.reduce((n, t) => n + rewardOf(t), 0);
  wallet.rewarded.push(...due.map((t) => t.id));
  write(KEYS.wallet, wallet);
  return due;
}

// --- coins and opening tiers ----------------------------------------------------------------

export const coins = () => wallet.coins;

// (also for things outside this file: a new name on the leaderboards, screens/ranked/dialogs.ts)
export function spend(amount: number): boolean {
  if (wallet.coins < amount) return false;
  wallet.coins -= amount;
  write(KEYS.wallet, wallet);
  return true;
}

// How many more stars must be earned in the tiers before to open this tier (0 = open). A stage's
// bonus levels: the stars still missing in the stage (once it is complete, they can be bought:
// see isTierOpen).
export function starsToUnlock(tier: Tier): number {
  if (tier.main) return maxStars(tier.main) - tierStars(tier.main);
  const i = TIERS.indexOf(tier);
  if (i <= 0 || wallet.unlocked.includes(tier.id)) return 0;
  const earned = TIERS.slice(0, i).reduce((n, t) => n + tierStars(t), 0);
  return Math.max(0, unlockStars(i) - earned);
}

// A group of levels as saved in the wallet: by its minMoves, which stays the same when the
// levels are curated again (its place in the tier may not)
const gradeKey = (tier: Tier, grade: number) => `${tier.id}/${tier.grades[grade][0].minMoves}`;

// How many more stars must be earned in the group before to open this group of a tier (0 = open).
// (Bonus levels: every group is open, they have a tab each.)
export function starsToUnlockGrade(tier: Tier, grade: number): number {
  if (tier.main || grade <= 0 || wallet.grades.includes(gradeKey(tier, grade))) return 0;
  const before = tier.grades[grade - 1];
  const earned = before.reduce((n, l) => n + countStars(starsOf(l)), 0);
  return Math.max(0, Math.min(UNLOCK_GRADE_STARS, 3 * before.length) - earned);
}

// A locked group that is next in line (the group before it is open) can be bought with coins
export const canBuyGrade = (tier: Tier, grade: number) =>
  grade > 0 && starsToUnlockGrade(tier, grade) > 0 && starsToUnlockGrade(tier, grade - 1) === 0;

// Open the next group of levels with coins; false when it isn't next in line or coins are short
export function buyGrade(tier: Tier, grade: number): boolean {
  if (!canBuyGrade(tier, grade) || !spend(GRADE_UNLOCK_COST)) return false;
  wallet.grades.push(gradeKey(tier, grade));
  write(KEYS.wallet, wallet);
  return true;
}

// A tier can be played: a stage once enough stars are earned before it (or it is bought); a
// stage's bonus levels once the stage is complete and they are bought (bonusCostOf)
export const isTierOpen = (tier: Tier) =>
  starsToUnlock(tier) === 0 && (!tier.main || wallet.unlocked.includes(tier.id));

// A stage's bonus levels can be bought: bonus levels are in the game (bonusesShown), the stage is
// complete, and they aren't bought yet
export const canBuyBonus = (tier: Tier) =>
  tier.main !== undefined && bonusesShown() && starsToUnlock(tier) === 0 && !wallet.unlocked.includes(tier.id);

// --- the lessons, one as a stage is cleared ---------------------------------------------------
// (Alpha, its flips-only star: the Codex, codexLessonDue; Beta: the shop; Kappa: bonus levels)

// Bonus levels are in the game from stage Kappa's clearing on: before that none is offered,
// and a cleared stage just looks Completed. Then a popup introduces them, once (home.ts).
// (or for a player who knows them already: they used to come with Epsilon)
const BONUS_STAGE = () => TIERS[9];
export const bonusesShown = () => bonusIntroduced || isTierComplete(BONUS_STAGE());
// (done once the player has bought Beta's bonus levels, as the popup makes them: until then it
// comes back, also after the app is closed)
export const bonusIntroDue = () => bonusesShown() && !bonusIntroduced;
// (Beta's: the tutorial has every player complete it. One from before that tutorial may not have:
// then Kappa's, just completed)
export const bonusLessonTier = () => bonusOf(isTierComplete(TIERS[1]) ? TIERS[1] : BONUS_STAGE())!;
export function markBonusIntroduced() {
  bonusIntroduced = true;
  write(KEYS.bonusIntroduced, true);
}

// The shop lesson, once stage Beta is cleared and its coins are paid (in the tutorial, before Gamma is
// opened: those coins pay for exactly its two boxes): the player opens a mystery
// color and puts it on, then a mystery shape and keeps it for later (home.ts leads to the shop,
// main.ts keeps the player there, shop.ts guides). Its step: "skin", then "shape"; null when it
// isn't due (not yet, or done).
const SHOP_STAGE = () => TIERS[1];
export function shopLessonStep(): "skin" | "shape" | null {
  if (shopLesson >= 2 || !isTierComplete(SHOP_STAGE()) || !wallet.rewarded.includes(SHOP_STAGE().id)) return null;
  // (the Codex lesson first: both due at once, for a player from before the lessons, would send
  // the player between the Codex and home forever, main.ts)
  if (codexLessonDue()) return null;
  // (nothing left to find of that kind: that step is skipped)
  if (shopLesson === 0 && skinsLeft().length) return "skin";
  if (shapesLeft().length) return "shape";
  return null;
}
// (at the purchase, not when its popup closes: the app may be closed in between)
export function advanceShopLesson() {
  shopLesson = shopLessonStep() === "skin" ? 1 : 2;
  write(KEYS.shopLesson, shopLesson);
}
// (what a lesson makes the player buy always affordable: a player short of coins for it gets
// what is missing)
export function coverLessonCost(cost: number) {
  if (wallet.coins >= cost) return;
  wallet.coins = cost;
  write(KEYS.wallet, wallet);
}
export const coverLessonBox = () => coverLessonCost(SKIN_COST);

// Buy a stage's bonus levels; false when they can't be bought (yet) or coins are short
export function buyBonus(tier: Tier): boolean {
  if (!canBuyBonus(tier) || !spend(bonusCostOf(tier))) return false;
  // (bought in the lesson, which isn't done yet: saved as begun, see loadProgress)
  if (!bonusIntroduced) write(KEYS.bonusIntroduced, false);
  wallet.unlocked.push(tier.id);
  write(KEYS.wallet, wallet);
  return true;
}

// A level can be played: its tier and its group are open
export const isLevelOpen = (tier: Tier, level: Level) =>
  isTierOpen(tier) && starsToUnlockGrade(tier, level.grade) === 0;

// Open a stage with coins; false when there aren't enough (bonus levels: buyBonus)
export function buyTier(tier: Tier): boolean {
  if (tier.main || !spend(UNLOCK_COST)) return false;
  wallet.unlocked.push(tier.id);
  write(KEYS.wallet, wallet);
  return true;
}

// Coins bought with real money (see purchases.ts): add them once per store transaction. False
// when this transaction was credited before (the store can hand a purchase over again).
export function creditPurchase(transactionId: string, amount: number): boolean {
  if (wallet.purchases.includes(transactionId)) return false;
  wallet.purchases.push(transactionId);
  wallet.coins += amount;
  wallet.boughtCoins += amount;
  write(KEYS.wallet, wallet);
  return true;
}

// The coins that come with a promo code's reward: once per reward, however often a code is entered.
// False when they were given before.
export function creditGift(reward: string, amount: number): boolean {
  if (reward in wallet.gifts) return false;
  wallet.gifts = { ...wallet.gifts, [reward]: amount };
  wallet.coins += amount;
  write(KEYS.wallet, wallet);
  return true;
}
// For testing (the reward removed): the next code gives its coins again
export function forgetGifts() {
  wallet.gifts = {};
  write(KEYS.wallet, wallet);
}

// Whether the player ever bought coins (the first purchase gets a bonus: monetization.ts)
export const hasPurchased = () => wallet.purchases.length > 0;

// Coins earned by watching an ad (see ads.ts): not bought, so Reset progress doesn't give them back
export function earnCoins(amount: number) {
  wallet.coins += amount;
  write(KEYS.wallet, wallet);
}

// Everything is open and owned: every stage, every group of levels, every skin and shape. (Not the
// bonus levels: each is bought on its own, once its stage is complete.)
export const ownsAll = () =>
  TIERS.every((t) => starsToUnlock(t) === 0 && t.grades.every((_, g) => starsToUnlockGrade(t, g) === 0)) &&
  skinsLeft().length === 0 && shapesLeft().length === 0;

// Buy everything at once (in the shop): every stage, every group of levels, every skin and
// shape. False when there aren't enough coins or nothing is left to get.
export function buyUnlockAll(): boolean {
  if (ownsAll() || !spend(UNLOCK_ALL_COST)) return false;
  wallet.unlocked = TIERS.map((t) => t.id);
  wallet.grades = TIERS.flatMap((t) => t.grades.map((_, g) => gradeKey(t, g)).slice(1));
  // (all for sale; the special ones only if already won; removed ones kept, see refundRemoved)
  wallet.skins = [...new Set([...wallet.skins, ...SKINS.filter((s) => !s.special || ownsSkin(s.id)).map((s) => s.id)])];
  wallet.shapes = [...new Set([...wallet.shapes, ...SHAPES.filter((s) => !s.special || ownsShape(s.id)).map((s) => s.id)])];
  write(KEYS.wallet, wallet);
  return true;
}

// --- skins and shapes -----------------------------------------------------------------------

// The curse: from Digamma's reveal (finalRevealDue) until it is beaten (its Solve it star), the
// player's look is Cursed, color and style, whatever they chose (kept for after): Cursed theirs
// meanwhile, and nothing else can be put on (shop.ts). The home screen in its red and black too.
// The special colors and styles to be seen in the shop: from Digamma's rise on (before, only the
// ones the player has)
export const specialsShown = () => isFinalOpen() && !finalRevealDue();
export const curseActive = () => isFinalOpen() && !hasFinalStar("solve") && !finalRevealDue();
const CURSED = "cursed";

export const ownsSkin = (id: string) => wallet.skins.includes(id) || (id === CURSED && curseActive());
export const activeSkin = () => curseActive() ? CURSED : wallet.skin;
export const ownsShape = (id: string) => wallet.shapes.includes(id) || (id === CURSED && curseActive());
export const activeShape = () => curseActive() ? CURSED : wallet.shape;

// The look the player has on
export const activeLook = (): Look => ({ skin: activeSkin(), shape: activeShape() });

// What the player doesn't have yet: what a mystery box can give
// (the special ones are not in boxes: see giveSpecials)
// A section of the shop folded shut, or open (remembered)
export const isShopFolded = (section: string) => shopFolded.includes(section);
export function setShopFolded(section: string, folded: boolean) {
  shopFolded = shopFolded.filter((s) => s !== section).concat(folded ? [section] : []);
  write(KEYS.shopFolded, shopFolded);
}

export const skinsLeft = () => SKINS.filter((s) => !s.special && !ownsSkin(s.id));
export const shapesLeft = () => SHAPES.filter((s) => !s.special && !ownsShape(s.id));

// `count` random different ones of `left`, every one as likely, for SKIN_COST each; none when
// there aren't that many left or not enough coins
function buyMystery<T extends { id: string }>(left: T[], owned: string[], count: number): T[] {
  if (left.length < count || !spend(SKIN_COST * count)) return [];
  const pool = [...left];
  const found: T[] = [];
  for (let i = 0; i < count; i++) found.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
  owned.push(...found.map((f) => f.id));
  write(KEYS.wallet, wallet);
  return found;
}

// Open mystery boxes: random skins, or random shapes, the player doesn't have yet (1, or up to
// BOX_BUNDLE at once, all different)
export const buyMysterySkins = (count = 1): Skin[] => buyMystery(skinsLeft(), wallet.skins, count);
export const buyMysteryShapes = (count = 1): Shape[] => buyMystery(shapesLeft(), wallet.shapes, count);

// A Flip Hero: Digamma beaten (its Solve it star), so every star of the game's stages and of
// Digamma: the name glows gold on the leaderboards (the server: netlify/leaderboard.ts, hero),
// unless it is a master's blue; and the Completed color is for sale
export const isHero = () => hasFinalStar("solve");
// What the shop's Unlock can buy: every one not special, the Completed color for a Flip Hero, and
// the Mastered color for a Flip God (every bonus star)
export const isSkinForSale = (id: string) => {
  const s = findSkin(id);
  return !s.special || (s.special === "complete" && isHero()) || (s.special === "master" && hasMastered());
};
export const isShapeForSale = (id: string) => !findShape(id).special;

// A chosen one (the shop's Unlock), for PICK_COST: false without the coins
function buyChosen(all: { id: string; special?: Special }[], owned: string[], id: string, forSale: (id: string) => boolean): boolean {
  const item = all.find((x) => x.id === id);
  if (!item) throw new Error(`No such skin or shape: ${id}`);
  if (!forSale(id)) throw new Error(`Not for sale: ${id}`);
  if (owned.includes(id)) throw new Error(`Already owned: ${id}`);
  if (!spend(PICK_COST)) return false;
  owned.push(id);
  write(KEYS.wallet, wallet);
  return true;
}
export const buySkin = (id: string) => buyChosen(SKINS, wallet.skins, id, isSkinForSale);
export const buyShape = (id: string) => buyChosen(SHAPES, wallet.shapes, id, isShapeForSale);

export function useSkin(id: string) {
  if (!ownsSkin(id) || curseActive()) return;
  wallet.skin = id;
  write(KEYS.wallet, wallet);
}

export function useShape(id: string) {
  if (!ownsShape(id) || curseActive()) return;
  wallet.shape = id;
  write(KEYS.wallet, wallet);
}

// --- the Codex (see screens/codex.ts) -------------------------------------------------

export const ENTRY_RESET_COST = 25; // to clear one entry
export const ENTRY_RESET_ALL_COST = 100; // to clear them all (or 25 each, when there are fewer than 4)

// How many forces from solved a stage's entry can be, at most: Alpha 1, the last three stages 3,
// every other stage 2. (An entry made earlier with more stays as it is.)
export function entryForces(tier: Tier): number {
  const i = TIERS.indexOf(tier);
  if (i === 0) return 1;
  return i >= TIERS.length - 3 ? 3 : 2;
}
export const entryOf = (tier: Tier): number | undefined => entries[tier.difficulty];

// Alpha's entry is the player's first, and opens the Codex: earned with Alpha 2's flips-only star
// (the one the tutorial doesn't give), it can only be the board they just solved (the solved board
// with one tile forced), made in the Codex lesson (codexLessonDue). It can't be reset.
export const isFixedEntry = (tier: Tier) => tier === TIERS[0];
export const fixedEntryLevel = () => TIERS[0].levels[1];
export const fixedEntryPattern = () => patternOf(fixedEntryLevel());
// (a level's board as a pattern: the tiles not of its main color, tile k = bit k)
function patternOf(level: Level): number {
  const bits = level.board.replace(/\s/g, "");
  const ones = [...bits].filter((b) => b === "1").length;
  const odd = ones * 2 > bits.length ? "0" : "1";
  return [...bits].reduce((board, b, k) => (b === odd ? board | (1 << k) : board), 0);
}
// A completed stage earns an entry; one already made stays, also if the stage gets new levels
// (Alpha: its flips-only star, see above)
export const hasEntrySlot = (tier: Tier) => entryOf(tier) !== undefined ||
  (isFixedEntry(tier) ? (starsOf(fixedEntryLevel()) & STAR_FLIPS) !== 0 : isTierComplete(tier));

// The player has the Codex: from Alpha's entry on (a player from before that rule: from any entry
// made). Until then there is no Codex button and no Codex; entries earned meanwhile wait there.
export const codexOpen = () =>
  tutorialStep() === null && (hasEntrySlot(TIERS[0]) || discoveredPatterns().length > 0);

// How many entries are earned and not made yet (the home screen's red bubble)
export const entriesToClaim = () => TIERS.filter((tier) => hasEntrySlot(tier) && entryOf(tier) === undefined).length;

export const discoveredPatterns = () =>
  TIERS.flatMap((tier) => (entryOf(tier) === undefined ? [] : [{ tier, board: entryOf(tier)! }]));

// Discover a pattern; false unless the stage has earned it, it is still free, the pattern is
// at least 1 and at most the stage's number of forces from solved, and flips alone can solve it
export function discover(tier: Tier, board: number): boolean {
  const forces = Array.from({ length: 25 }, (_, k) => (board >>> k) & 1).reduce((n, bit) => n + bit, 0);
  if (!hasEntrySlot(tier) || entryOf(tier) !== undefined || forces < 1 || forces > entryForces(tier)) return false;
  if (!solveFlips(board)) return false;
  if (isFixedEntry(tier) && board !== fixedEntryPattern()) return false;
  entries[tier.difficulty] = board;
  write(KEYS.entries, entries);
  return true;
}

// Ranked opens with stage Delta (its first difficulty, 4, opens with Delta too: ranked/unlock.ts);
// until then its card on the home screen is locked. Once open, the ranked lesson, once: a popup says so
// (home.ts), then the lobby and the leaderboards are explained (screens/ranked/lesson.ts, lobbyLesson). Closed
// halfway, it starts again. (The saved name is older: a player who saw the popup alone is done too.)
export const rankedStage = () => TIERS[3];
export const isRankedOpen = () => isTierOpen(rankedStage());
export const rankedLessonDue = () => isRankedOpen() && !rankedAnnounced;
export function finishRankedLesson() {
  rankedAnnounced = true;
  write(KEYS.rankedAnnounced, true);
}

// A player stuck on a level (level.ts: HINT_NUDGE_MS without solving it) is told that hints can
// help: at most once a day (by the phone's own date)
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const hintNudgeDue = () => hintNudged !== today();
export function markHintNudged() {
  hintNudged = today();
  write(KEYS.hintNudged, hintNudged);
}

// The Codex lesson: once Alpha's entry is earned, the player must make it before anything else. Until
// they press Discover, every screen leads home (main.ts), whose popup leads to the Codex (home.ts), where only Alpha's Discover can
// be pressed, and its editor only closes by Discover; also after closing the app.
export const codexLessonDue = () =>
  tutorialStep() === null && hasEntrySlot(TIERS[0]) && entryOf(TIERS[0]) === undefined;

export function resetEntry(tier: Tier): boolean {
  if (isFixedEntry(tier) || entryOf(tier) === undefined || !spend(ENTRY_RESET_COST)) return false;
  delete entries[tier.difficulty];
  write(KEYS.entries, entries);
  return true;
}

// The price of clearing them all: 25 for each one that can be cleared (not Alpha's, which stays),
// at most 100 (0 = there are none to clear)
export const entryResetAllCost = () =>
  Math.min(ENTRY_RESET_ALL_COST, ENTRY_RESET_COST * discoveredPatterns().filter((p) => !isFixedEntry(p.tier)).length);

export function resetAllEntries(): boolean {
  const cost = entryResetAllCost();
  if (cost === 0 || !spend(cost)) return false;
  const alpha = TIERS[0].difficulty;
  entries = entries[alpha] === undefined ? {} : { [alpha]: entries[alpha] };
  write(KEYS.entries, entries);
  return true;
}

// --- hints ----------------------------------------------------------------------------------

// The moves of a goal's solution, in the order the hints show them: a random one, wherever on the
// board and flips and forces alike, but always the same for the same level (hints bought stay)
export function solutionFor(level: Level, goal: HintGoal): Move[] {
  const random = seeded(parseInt(level.key.replace(/\s/g, ""), 2));
  const flips = (tiles: number[]) => tiles.map((tile): Move => ({ kind: "flip", tile }));
  if (goal === "flips") return shuffle(flips(level.solutionFlips), random);
  return shuffle([
    ...level.solutionMoves.forces.map((tile): Move => ({ kind: "force", tile })),
    ...flips(level.solutionMoves.flips),
  ], random);
}

export const hintsBought = (level: Level, goal: HintGoal) => hints[level.key]?.[goal] ?? 0;

// Buy the next hint of a goal; false when there aren't enough coins or no hints left
// (`free`: the tutorial's, on the house)
export function buyHint(level: Level, goal: HintGoal, free = false): boolean {
  if (hintsBought(level, goal) >= solutionFor(level, goal).length || (!free && !spend(HINT_COST))) return false;
  hints[level.key] = { ...hints[level.key], [goal]: hintsBought(level, goal) + 1 };
  write(KEYS.hints, hints);
  return true;
}

// The final challenge's hints (screens/final.ts): FINAL_HINT_COST each, kept like a level's (under
// "final"), at most `total` per goal (its solution's moves). Its goals: on the 6x6 board Solve it
// (within 12 moves, a gold star, counted with the stages'), flips only and fewest moves; on the
// second board, 7x7, the same three ("solve7", ...). All but the first Solve it: blue, bonus stars.
export type FinalGoal = "solve" | "flips" | "moves" | "solve7" | "flips7" | "moves7";
export const FINAL_GOALS: FinalGoal[] = ["solve", "flips", "moves", "solve7", "flips7", "moves7"];
// (the blue ones: counted with the bonus stars)
const BLUE_GOALS = FINAL_GOALS.filter((g) => g !== "solve");
export const FINAL_HINT_COST = 100;
// The final challenge itself: not there at all (no card, no screen) until every stage is complete
export const isFinalOpen = () => TIERS.every(isTierComplete);

// A stage is mastered: complete, its bonus levels bought, and every bonus star earned
export function isMastered(tier: Tier) {
  const bonus = BONUS_TIERS.find((b) => b.main === tier);
  return bonus !== undefined && isTierComplete(tier) && isTierOpen(bonus) && isTierComplete(bonus);
}
// The stages mastered, by difficulty (sent to the leaderboards: a master's look on the leaderboards
// those stages open, rules.ts unlockDifficulty)
export const masteredStages = () => TIERS.filter(isMastered).map((t) => t.difficulty);
// The stages mastered since the home screen last showed them: there, each card turns from
// Complete to Mastered with an animation (home.ts), once. (A player from before this was saved:
// the stages already mastered count as shown.)
export function newlyMastered(): Tier[] {
  if (masteredShown === null) {
    masteredShown = TIERS.filter(isMastered).map((t) => t.id);
    write(KEYS.masteredShown, masteredShown);
  }
  return TIERS.filter((t) => isMastered(t) && !masteredShown!.includes(t.id));
}
// (dev console, ft.mastered: show a stage's turning Mastered again)
export function devForgetMasteredShown(tier: Tier) {
  masteredShown = (masteredShown ?? []).filter((id) => id !== tier.id);
  write(KEYS.masteredShown, masteredShown);
}
export function markMasteredShown(tier: Tier) {
  masteredShown = [...(masteredShown ?? []), tier.id];
  write(KEYS.masteredShown, masteredShown);
}
// The first time the home screen shows after the final challenge opens (666 stars): its reveal
// (finalReveal.ts), once. Not for a player who already won its Solve it run.
export const finalRevealDue = () => isFinalOpen() && !finalRevealed && !hasFinalStar("solve");
export function markFinalRevealed() {
  finalRevealed = true;
  write(KEYS.finalRevealed, true);
}
// What to teach next: the one lesson the home screen may start (home.ts), and that main.ts keeps the
// player at. Several can be due at once (Alpha 2's flips-only star can also be the star that opens
// ranked): they come one by one, in this order, each once the one before it is done.
export type Lesson = "tutorial" | "codex" | "shop" | "ranked" | "bonus" | "final";
export function nextLesson(): Lesson | null {
  if (tutorialStep()) return "tutorial";
  if (codexLessonDue()) return "codex";
  if (shopLessonStep()) return "shop";
  if (rankedLessonDue()) return "ranked";
  if (bonusIntroDue()) return "bonus";
  return finalRevealDue() ? "final" : null;
}
// The goals open to play: Solve it with the final; each other one from this many bonus stars
export const FINAL_GOAL_OPENS: Record<FinalGoal, number> = {
  solve: 0, flips: 1000, moves: 2000, solve7: 3000, flips7: 4000, moves7: 4999,
};
export const isFinalGoalOpen = (goal: FinalGoal) => isFinalOpen() && bonusStars() >= FINAL_GOAL_OPENS[goal];
// Its stars, kept with the levels' stars (under "final:solve", "final:flips", ...)
export const hasFinalStar = (goal: FinalGoal) => (stars[`final:${goal}`] ?? 0) !== 0;
// The special colors and shapes won by `by` (skins.ts): beating Digamma (given with the final's
// Solve it star), every bonus star (given as the home screen says so: home.ts, announceMastery).
// Both also on loading, to a player who won them before they existed. (Not the Completed and
// Mastered colors: those are bought, once won: isSkinForSale)
export function giveSpecials(by: Special) {
  let changed = false;
  for (const [all, owned] of [[SKINS, wallet.skins], [SHAPES, wallet.shapes]] as const) {
    for (const item of all) {
      if (item.special === by && !owned.includes(item.id) && !(all === SKINS && (by === "complete" || by === "master"))) {
        owned.push(item.id);
        changed = true;
      }
    }
  }
  if (changed) write(KEYS.wallet, wallet);
}
export function awardFinalStar(goal: FinalGoal) {
  if (goal === "solve") giveSpecials("digamma");
  if (hasFinalStar(goal)) return;
  stars[`final:${goal}`] = STAR_SOLVED;
  starTimes[`final:${goal}`] = Date.now();
  write(KEYS.stars, stars);
  write(KEYS.starTimes, starTimes);
}
// Every bonus star there is, the final challenge's two included: the game is mastered. The home screen
// says so once (home.ts, announceMastery), and the name has a look of its own on the leaderboards
export const hasMastered = () => bonusStars() >= ALL_BONUS_STARS;
// Digamma's prizes won (giveSpecials): a popup on the home screen, once
export const devilLookDue = () => hasFinalStar("solve") && !devilLookShown;
export function markDevilLookShown() {
  devilLookShown = true;
  write(KEYS.devilLookShown, true);
}
export const masteryDue = () => hasMastered() && !masteryShown;
export function markMasteryShown() {
  masteryShown = true;
  write(KEYS.masteryShown, true);
}

// Test builds and developing only (the debug screen): the game mastered, with everything that comes
// before it done, so the home screen shows only the popup for it (again, every time)
export function giveMastery() {
  giveAllStars();
  for (const goal of ["solve", "flips", "moves"] as const) awardFinalStar(goal);
  payStageRewards();
  finishRankedLesson();
  markBonusIntroduced();
  shopLesson = 2;
  write(KEYS.shopLesson, shopLesson);
  masteredShown = TIERS.map((t) => t.id);
  write(KEYS.masteredShown, masteredShown);
  masteryShown = false;
  write(KEYS.masteryShown, false);
}

// The order its hints come in, per goal: a random number made once on this device, and kept (under
// "final-order"). So each player gets the solution's moves in an order of their own, the same on
// every try: friends who share their hints together see more of it than each alone.
export function finalHintSeed(goal: FinalGoal): number {
  const seeds = hints["final-order"] ?? {};
  if (seeds[goal] === undefined) {
    hints["final-order"] = { ...seeds, [goal]: Math.floor(Math.random() * 2 ** 31) };
    write(KEYS.hints, hints);
  }
  return hints["final-order"]![goal]!;
}
export const finalHintsBought = (goal: FinalGoal) => hints.final?.[goal] ?? 0;
export function buyFinalHint(goal: FinalGoal, total: number): boolean {
  if (finalHintsBought(goal) >= total || !spend(FINAL_HINT_COST)) return false;
  hints.final = { ...hints.final, [goal]: finalHintsBought(goal) + 1 };
  write(KEYS.hints, hints);
  return true;
}
// The solve that earned a goal's star, to watch back (Replay): kept with the replays, under
// "final:<goal>", as moves (tile, + 64 for a force: its tiles go up to 35, past a level's 32)
export function recordFinalSolve(goal: FinalGoal, moves: Move[]) {
  replays[`final:${goal}`] = { moves: moves.map((m) => m.tile + (m.kind === "force" ? 64 : 0)) };
  write(KEYS.replays, replays);
}
export function finalSolve(goal: FinalGoal): Move[] | undefined {
  return replays[`final:${goal}`]?.moves?.map((n) => ({ kind: n & 64 ? "force" : "flip", tile: n & 63 }));
}

// --- replays --------------------------------------------------------------------------------

const encode = (m: Move) => m.tile + (m.kind === "force" ? 32 : 0);
const decode = (n: number): Move => ({ kind: n & 32 ? "force" : "flip", tile: n & 31 });

// The solves kept per level to watch back: the last ones that earned the flips star and the
// moves star. Other solves aren't kept.
export type ReplayKind = "flips" | "moves";
export const REPLAY_KINDS: ReplayKind[] = ["moves", "flips"]; // (easy to hard, as the goals)

// What is kept for a board. Earlier versions also kept other solves: the first one kept one as
// { moves, stars } (recognisable by its stars), a later one a "last" solve. Those are left out.
function recorded(board: string): Recorded {
  const saved = replays[board] ?? {};
  return "stars" in saved ? {} : { flips: saved.flips, moves: saved.moves };
}

// A level's recorded solves (none before it got the flips or the moves star)
export function recordedSolves(level: Level): Partial<Record<ReplayKind, Move[]>> {
  const saved = recorded(level.board);
  const solves: Partial<Record<ReplayKind, Move[]>> = {};
  for (const kind of REPLAY_KINDS) if (Array.isArray(saved[kind])) solves[kind] = saved[kind]!.map(decode);
  return solves;
}

export const hasRecordedSolves = (level: Level) => Object.keys(recordedSolves(level)).length > 0;

// Keep a solve that earned the flips or the moves star, as that star's solve
export function recordSolve(level: Level, moves: Move[], earned: number) {
  if (!(earned & (STAR_FLIPS | STAR_MOVES))) return;
  const encoded = moves.map(encode);
  const kept: Recorded = recorded(level.board);
  if (earned & STAR_FLIPS) kept.flips = encoded;
  if (earned & STAR_MOVES) kept.moves = encoded;
  replays[level.board] = kept;
  write(KEYS.replays, replays);
}
