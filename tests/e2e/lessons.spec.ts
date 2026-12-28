// Lessons due at once: completing something can make more than one due (the star that earns the
// Codex may also open ranked). They must come one by one, in the order of
// nextLesson (progress.ts), each once, and never block each other. Here the real screens are played
// through in the hardest cases; every combination is in tests/progress.test.ts (no browser: fast).
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { standardForm } from "./standardForm";
import { tap } from "./tap";

type JsonLevel = { board: string; solutionFlips: number[]; solutionMoves: { forces: number[] } };
type JsonTier = { difficulty: number; levels: JsonLevel[] };
const levels: { tiers: JsonTier[]; bonus: JsonTier[] } = JSON.parse(readFileSync("src/levels/levels.json", "utf8"));
const ALPHA_2 = levels.tiers[0].levels[1];
const PATTERN = ALPHA_2.solutionMoves.forces[0]; // (its one tile)

const LESSONS = ["codex", "shop", "ranked", "bonus", "final"] as const;
type Lesson = (typeof LESSONS)[number];
// What is saved once a lesson is done
const DONE: Record<Lesson, [string, unknown]> = {
  codex: ["discoveries-v1", { 1: 1 << PATTERN }], shop: ["shop-lesson-v1", 2], ranked: ["ranked-announced-v1", true],
  bonus: ["bonus-intro-v1", true], final: ["final-revealed-v1", true],
};
const starsOf = (tiers: JsonTier[]) =>
  Object.fromEntries(tiers.flatMap((t) => t.levels).map((l) => [standardForm(l.board), 7]));
const PAID = { version: 3, coins: 400, unlocked: [] as number[], rewarded: levels.tiers.map((t) => t.difficulty) };

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

// Open the app on a save
async function open(page: Page, save: Record<string, unknown>, hash = "#/") {
  await page.route("**/api/ranked/**", (route) =>
    route.fulfill({ json: { board: "overall", entries: [], me: null, players: 0, accepted: [], rejected: [] } }));
  await page.goto("./");
  await expect(page.locator(".level-screen")).toBeVisible(); // (started up, so it doesn't read this save yet)
  await page.evaluate((save) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(save)) localStorage.setItem(`CapacitorStorage.${key}`, JSON.stringify(value));
  }, { "tutorial-done-v1": true, ...save });
  await page.goto("about:blank");
  await page.goto(`./${hash}`);
}

// Each lesson, from its popup on the home screen to its end, and back home
const back = (page: Page) => tap(page, ".topbar .up");
const PLAY: Record<Lesson, (page: Page) => Promise<void>> = {
  async codex(page) {
    await tap(page, ".lesson-news .got-it");
    await tap(page, ".lesson-card .new-entry");
    await tap(page, `.entry-tile[data-tile="${PATTERN}"]`);
    await tap(page, ".discover");
    await tap(page, ".entry-new-dialog .got-it");
    await back(page);
  },
  async shop(page) {
    await tap(page, ".lesson-news .got-it");
    await tap(page, ".lesson-box .open-box");
    await tap(page, ".box-dialog.revealed .use-now");
    await tap(page, ".lesson-box .open-box");
    await tap(page, ".box-dialog.revealed .later");
    await tap(page, ".shop-lesson-done .got-it");
    await back(page);
  },
  async ranked(page) {
    const tip = page.locator(".lesson-tip");
    await tap(page, ".lesson-news .got-it");
    await tap(page, ".ranked-entry");
    for (const text of ["Beat the clock", "Select a game"]) {
      await expect(tip).toContainText(text);
      await tap(page, ".lesson-tip button");
    }
    await tap(page, ".leaderboards-link");
    for (const text of ["lowest time score", "Join the leaderboards"]) {
      await expect(tip).toContainText(text);
      await tap(page, ".lesson-tip button");
    }
    await expect(tip).toContainText("One global leaderboard");
    await tap(page, ".global-link");
    for (const text of ["Across the Board", "Become famous", "These question marks"]) {
      await expect(tip).toContainText(text);
      await tap(page, ".lesson-tip button");
    }
    await expect(page).toHaveURL(/#\/ranked$/);
    await back(page);
  },
  async bonus(page) {
    await tap(page, ".lesson-news .got-it");
    await expect(page.locator(".lesson-tip")).toContainText("Unlock Beta's bonus levels now.");
    await tap(page, '.bonus-strip[data-bonus="102"]');
    await expect(page.locator(".lesson-tip")).toContainText("Your bonus stars");
    await tap(page, ".bonus-pill");
    await expect(page).toHaveURL(/leaderboard/);
    await back(page);
  },
  async final(page) {
    await tap(page, ".final-reveal-dialog .not-yet");
  },
};
const START: Record<Lesson, string> = {
  codex: "You unlocked the Codex!", shop: "Time to go shopping!", ranked: "Ranked is open!", bonus: "Bonus levels!",
  final: "has risen",
};

// Play these lessons, from the home screen: each starts in turn, alone; after the last, nothing more
async function playAll(page: Page, lessons: readonly Lesson[]) {
  const popups = page.locator("dialog[open]");
  for (const lesson of lessons) {
    await expect(popups, lesson).toContainText(START[lesson], { timeout: 15_000 });
    await page.waitForTimeout(700); // (longer than the timers of the lessons were apart: no second one over it)
    await expect(popups, lesson).toHaveCount(1);
    await expect(page.locator(".lesson-tip"), lesson).toHaveCount(0);
    await PLAY[lesson](page);
    await expect(page.locator(".home-screen")).toBeVisible();
  }
  await page.waitForTimeout(2500);
  await expect(popups).toHaveCount(0);
  await expect(page.locator(".lesson-tip")).toHaveCount(0);
  // (the game goes on: a stage opens)
  await page.locator('.tier-card[data-tier="2"]').click();
  await expect(page.locator(".tier-screen")).toBeVisible();
}

// Solve Alpha 2 with flips only, its star that was left, and go on
async function solveAlpha2(page: Page) {
  for (const k of ALPHA_2.solutionFlips) await page.locator(`.level-screen .tile[data-tile="${k}"]`).click();
  await page.locator(".next-level").click();
}

test("one solve earns the Codex, and opens ranked, with Beta's coins still to come", async ({ page }) => {
  // One star short of Delta (34 of the 42 before it), that star being Alpha 2's flips-only one
  const stars: Record<string, number> = starsOf(levels.tiers.slice(0, 2));
  stars[standardForm(ALPHA_2.board)] = 5;
  levels.tiers[2].levels.slice(0, 6).forEach((l, i) => (stars[standardForm(l.board)] = i < 5 ? 7 : 1));
  await open(page, { "progress-v1": stars }, "#/level/1/2");
  await solveAlpha2(page);
  await playAll(page, ["codex", "shop", "ranked"]);
});

test.describe("with less motion (the final reveal's short form)", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("one solve, the game's last star, makes every lesson due", async ({ page }) => {
    test.setTimeout(75_000); // (all five played through: 25 to 45 s)
    await open(page, { "progress-v1": { ...starsOf(levels.tiers), [standardForm(ALPHA_2.board)]: 5 } }, "#/level/1/2");
    await solveAlpha2(page);
    await playAll(page, LESSONS);
  });
});

test("a stage turning Mastered: the lesson due waits for it", async ({ page }) => {
  const gamma = levels.bonus.find((t) => t.difficulty === 3)!;
  await open(page, {
    "progress-v1": { ...starsOf(levels.tiers), ...starsOf([gamma]) }, "wallet-v1": { ...PAID, unlocked: [103] },
    "mastered-shown-v1": [], ...Object.fromEntries((["codex", "shop", "final"] as const).map((l) => DONE[l])),
  });
  await expect(page.locator('.tier-card.mastered[data-tier="3"]')).toBeVisible({ timeout: 15_000 });
  await playAll(page, ["ranked"]);
});

test("leaving in the middle of a lesson: it starts again, and the others still follow", async ({ page }) => {
  const save = { "progress-v1": starsOf(levels.tiers), "wallet-v1": PAID, ...Object.fromEntries([DONE.bonus, DONE.final]) };
  await open(page, save);
  await page.locator(".lesson-news .got-it").click();
  await expect(page.locator(".lesson-card")).toBeVisible();
  for (const hash of ["#/shop", "#/ranked", "#/tier/3", "#/level/1/1"]) { // (all lead home until it is done)
    await page.goto(`./${hash}`);
    await expect(page.locator(".home-screen")).toBeVisible();
  }
  await page.reload();
  await playAll(page, ["codex", "shop", "ranked"]);
});

test("a popup the player opened first: the lesson comes once it is closed", async ({ page }) => {
  // (the strip tapped as soon as it is there, so always before the lesson starts, 1.2 s)
  await page.addInitScript(() => {
    const early = new MutationObserver(() => {
      const strip = document.querySelector<HTMLElement>('.bonus-strip[data-bonus="102"]');
      if (!strip) return;
      early.disconnect();
      strip.click();
    });
    early.observe(document, { childList: true, subtree: true });
  });
  await open(page, {
    "progress-v1": starsOf(levels.tiers), "wallet-v1": PAID,
    ...Object.fromEntries((["codex", "shop", "bonus", "final"] as const).map((l) => DONE[l])),
  });
  await expect(page.locator(".bonus-offer-dialog")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await page.locator(".bonus-offer-dialog .close").click();
  await playAll(page, ["ranked"]);
});

test("the app closed right after buying the color: the shop lesson goes on with the shape", async ({ page }) => {
  await open(page, {
    "progress-v1": starsOf(levels.tiers.slice(0, 2)), "wallet-v1": { ...PAID, rewarded: [1, 2] },
    ...Object.fromEntries(LESSONS.filter((l) => l !== "shop").map((l) => DONE[l])),
  });
  await tap(page, ".lesson-news .got-it");
  await tap(page, ".lesson-box .open-box");
  await expect(page.locator(".box-dialog")).toBeVisible();
  await page.goto("about:blank"); // (closed, with what was in the box still on show)
  await page.goto("./");
  await tap(page, ".lesson-news .got-it");
  await expect(page.locator('.shop-tab[aria-selected="true"]')).toHaveAttribute("data-tab", "shape");
  await tap(page, ".lesson-box .open-box");
  await tap(page, ".box-dialog.revealed .later");
  await tap(page, ".shop-lesson-done .got-it");
});
