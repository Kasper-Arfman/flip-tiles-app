// Smoke tests: the main ways through the game, in the built app, in a real browser. They don't
// check every detail (the unit tests in tests/ do that); they check that nothing is broken:
// every screen opens without an error, a level can be played and solved, what is earned is kept,
// the coin pack works (test builds), and the game plays offline.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { tap as press } from "./tap";

const levels = JSON.parse(readFileSync("src/levels/levels.json", "utf8"));
const testBuild = /export const TEST_BUILD = true/.test(readFileSync("src/buildFlags.ts", "utf8"));

// Every error on the page fails the test (checked at the end of each test)
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on("pageerror", (e) => list.push(e.message));
  page.on("console", (m) => m.type() === "error" && list.push(m.text()));
  // The leaderboards' server (the home screen asks it for the world's #1): an empty leaderboard,
  // also offline (these tests are about the game, not the server: see ranked.spec.ts)
  await page.route("**/api/ranked/**", (route) =>
    route.fulfill({ json: { board: "overall", entries: [], me: null, players: 0, accepted: [], rejected: [] } }));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

// A player past the tutorial, with some coins and maybe stages bought (saved as the game saves,
// then the game opened again on the home screen; a new player's first visit is sent to the
// tutorial, so the address is set back)
async function returningPlayer(page: Page, coins = 500, unlocked: number[] = []) {
  await page.goto("./");
  await page.evaluate(([coins, unlocked]) => {
    localStorage.clear();
    localStorage.setItem("CapacitorStorage.tutorial-done-v1", "true");
    localStorage.setItem("CapacitorStorage.wallet-v1", JSON.stringify({ version: 3, coins, unlocked }));
  }, [coins, unlocked] as const);
  await page.goto("about:blank"); // (closed, then opened afresh: the game reads the save)
  await page.goto("./#/");
  await expect(page.locator(".home-screen")).toBeVisible();
}

const tile = (page: Page, k: number) => page.locator(`.level-screen .tile[data-tile="${k}"]`);
const coinTotal = async (page: Page) => Number(await page.locator(".coin-total").textContent());

// Play a level's fewest-moves solution: the forces (right-click), then the flips
async function solve(page: Page, level: { solutionMoves: { flips: number[]; forces: number[] } }) {
  for (const k of level.solutionMoves.forces) await tile(page, k).click({ button: "right" });
  for (const k of level.solutionMoves.flips) await tile(page, k).click();
  await expect(page.locator(".result")).toBeVisible();
}

test("a new player plays the tutorial, and the stars are kept", async ({ page }) => {
  test.setTimeout(90_000); // (seven levels, with their animations)
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page).toHaveURL(/#\/level\/1\/1$/);
  const [tap, hold] = levels.tiers[0].levels;
  // (only the board and what to do: the rest of a level's screen comes after the tutorial)
  const rest = page.locator(".level-screen").locator(".topbar h1, .coin-count, .goals, .result-stars");
  const forces = page.locator(".level-screen .available-forces");
  const bare = async () => { for (const el of await rest.all()) await expect(el).toBeHidden(); };
  await bare();
  await expect(forces).toBeHidden();
  await solve(page, tap);
  await bare();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/#\/level\/1\/2$/);
  await bare();
  await expect(forces).toBeVisible();
  await solve(page, hold);
  await page.getByRole("button", { name: "Continue" }).click();
  // Home: what a stage is, then only Beta's card can be tapped; on its screen only its first level
  const news = page.locator(".lesson-news");
  const openStage = async (id: number) => {
    await expect(news).toContainText("You unlocked the next stage!");
    await news.getByRole("button", { name: "Continue" }).click();
    await page.locator(`.tier-card[data-tier="${id}"]`).click();
    await expect(page.locator(".lesson-tip")).toContainText("Here you can view all puzzles");
    await page.locator(".level-tile").first().click();
  };
  await openStage(2);
  // Beta 1, guided: a wrong tile flips, a popup says so, and it flips back; after the second
  // one the hand shows a right tile
  await expect(page).toHaveURL(/#\/level\/2\/1$/);
  const flipped = page.locator(".level-screen .tile.flipped");
  const hand = page.locator(".level-screen .touch-finger");
  const flips = page.locator(".practice-text .count");
  await expect(page.locator(".practice-text")).toHaveText("Flip the whole board green. Flips 0/2");
  await expect(forces).toContainText("none");
  for (const help of [false, true]) {
    await tile(page, 12).click();
    await expect(flipped).toHaveCount(1);
    await expect(flips).toHaveText("1/2");
    await page.locator(".practice-dialog .got-it").click();
    await expect(flipped).toHaveCount(0);
    await expect(flips).toHaveText("0/2");
    await expect(hand).toBeVisible({ visible: help });
  }
  await tile(page, 6).click();
  await expect(hand).toBeHidden();
  // (a right tile a second time undoes it: wrong too, and put back)
  await tile(page, 6).click();
  await expect(flipped).toHaveCount(0);
  await page.locator(".practice-dialog .got-it").click();
  await expect(flipped).toHaveCount(1);
  await tile(page, 18).click();
  await expect(page.locator(".level-screen .flip-tiles")).toHaveClass(/is-solved/);
  await expect(page.locator(".level-screen .flip-tiles")).not.toHaveClass(/all-one/); // (green)
  await page.getByRole("button", { name: "Continue" }).click();
  // Beta 2 ends yellow, after a popup about the colors
  await expect(page.locator(".practice-dialog")).toContainText("Some are solved yellow");
  // (only its button closes it: no ×, no Escape, no tap next to it)
  await expect(page.locator(".practice-dialog button")).toHaveCount(1);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(page.locator(".practice-dialog")).toBeVisible();
  await page.locator(".practice-dialog .got-it").click();
  await expect(page.locator(".practice-text")).toHaveText("Flip the whole board yellow. Flips 0/2");
  for (const k of [2, 22]) await tile(page, k).click();
  await expect(page.locator(".level-screen .flip-tiles")).toHaveClass(/all-one/);
  await page.getByRole("button", { name: "Continue" }).click();
  // Beta 3 and 4: which color isn't said; a wrong tile is put back here too
  for (const n of [3, 4]) {
    await expect(page).toHaveURL(new RegExp(`#/level/2/${n}$`));
    await bare();
    await expect(page.locator(".practice-text")).toHaveText("Flip the whole board one color. Flips 0/2");
    await tile(page, 20).click();
    await page.locator(".practice-dialog .got-it").click();
    await expect(flips).toHaveText("0/2");
    for (const k of levels.tiers[1].levels[n - 1].solutionFlips) await tile(page, k).click();
    if (n === 3) await page.getByRole("button", { name: "Continue" }).click();
  }
  // Beta complete: to the main menu, its coins, and a popup about them that leads on to Gamma 1
  await page.getByRole("button", { name: "Main menu" }).click();
  await expect(page.locator(".home-screen")).toBeVisible();
  await expect(page.locator(".codex-button")).toHaveCount(0); // (no Codex before the tutorial is done)
  await expect(news).toContainText("Completing a stage awards 50 coins!");
  expect(await coinTotal(page)).toBe(50);
  await news.getByRole("button", { name: "Continue" }).click();
  // The coins are spent in the shop: a color, put on, then a shape, kept
  await news.getByRole("button", { name: "To the shop" }).click();
  for (const button of [".use-now", ".later"]) {
    await press(page, ".lesson-box .open-box");
    await press(page, `.box-dialog.revealed ${button}`);
  }
  await page.locator(".shop-lesson-done .got-it").click();
  await openStage(3);
  // Gamma 1, with its goals and stars, the three of them explained; no way back
  await expect(page).toHaveURL(/#\/level\/3\/1$/);
  await expect(page.locator(".star-ways li")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await news.locator(".got-it").click();
  await expect(page.locator(".level-screen .goals")).toBeVisible();
  await expect(page.locator(".level-screen [data-up]")).toHaveCount(0);
  await expect(page.locator(".open-codex")).toBeHidden();
  await page.goto("./#/");
  await expect(page).toHaveURL(/#\/level\/3\/1$/);
  await news.locator(".got-it").click();
  // First with 3 forces, then the same board with 3 flips
  await solve(page, levels.tiers[2].levels[0]);
  await expect(page.locator(".result-title")).toHaveText("in 3 moves");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled(); // (Retry is the way on)
  await press(page, ".level-screen .again");
  for (const k of levels.tiers[2].levels[0].solutionFlips) await tile(page, k).click();
  await expect(page.locator(".result-title")).toHaveText("Three stars!");
  await page.getByRole("button", { name: "Continue" }).click();
  // Home, then Alpha 2 again: a hint to buy, and the tutorial is done (no Codex yet)
  await news.getByRole("button", { name: "Show me" }).click();
  await page.locator('.tier-card[data-tier="1"]').click();
  await expect(page.locator(".lesson-tip")).toContainText("A tough one");
  await page.locator(".level-tile").nth(1).click();
  await expect(page).toHaveURL(/#\/level\/1\/2$/);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator(".buy-hint").click();
  // The hint shows; its star hides it, and shows it again
  const hintStar = page.locator('.goal[data-goal="flips"]');
  await expect(hintStar).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lesson-tip")).toContainText("Hide hints");
  await hintStar.click();
  await expect(hintStar).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".lesson-tip")).toContainText("Hidden!");
  await expect(page.locator(".lesson-tip")).toContainText("Reveal hints"); // (by itself, after a moment)
  await hintStar.click();
  await expect(hintStar).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lesson-tip")).toContainText("Hints visible!");
  const marked = await page.locator(".level-screen .board .touch-guide").evaluate((hand: HTMLElement) => {
    const at = (name: string) => Math.floor(parseFloat(hand.style.getPropertyValue(name)) / 20);
    return 5 * at("--y") + at("--x");
  });
  expect(levels.tiers[0].levels[1].solutionFlips).toContain(marked);
  await tile(page, marked).click(); // (the tile it marks, with the hand on it)
  await page.getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "Let's play!" }).click();
  // Home for a moment, on to Gamma's puzzles by itself, and from there home
  await expect(page).toHaveURL(/#\/tier\/3$/);
  await page.locator(".topbar [data-up]").click();
  await expect(page.locator(".home-screen")).toBeVisible();
  await expect(page.locator(".codex-button")).toHaveCount(0);
  const stars = await page.locator(".wealth .pill").first().textContent();
  expect(Number(stars!.trim().split(" ")[0])).toBe(20); // (all but Alpha 2's flips-only star)
  await page.reload();
  await expect(page.locator(".home-screen")).toBeVisible(); // (no tutorial again)
  expect(await page.locator(".wealth .pill").first().textContent()).toBe(stars);
});

// The Codex opens with Alpha 2's flips-only star ; then its entry must be made
test("the Codex opens with Alpha 2 solved with flips only", async ({ page }) => {
  await returningPlayer(page);
  await expect(page.locator(".codex-button")).toHaveCount(0);
  await page.goto("./#/level/1/2");
  await expect(page.locator(".open-codex")).toBeHidden();
  for (const k of levels.tiers[0].levels[1].solutionFlips) await tile(page, k).click();
  await page.locator(".next-level").click();
  await page.locator(".lesson-news .got-it").click(); // (at home: "Take me there")
  await press(page, ".lesson-card .new-entry");
  // (every tile looks available, only the one with the hand works)
  const pattern = levels.tiers[0].levels[1].solutionMoves.forces[0];
  await expect(page.locator(".entry-tile:enabled")).toHaveCount(25);
  await page.locator(`.entry-tile[data-tile="${(pattern + 1) % 25}"]`).click();
  await expect(page.locator(".entry-tile.one")).toHaveCount(0);
  await expect(page.locator(".entry-editor .touch-finger")).toBeVisible();
  await page.locator(`.entry-tile[data-tile="${pattern}"]`).click();
  await expect(page.locator(".entry-editor .touch-finger")).toBeHidden();
  await press(page, ".discover");
  await page.locator(".entry-new-dialog .got-it").click();
  await page.goto("./#/");
  await expect(page.locator(".codex-button")).toBeVisible();
});

test("every screen opens", async ({ page }) => {
  await returningPlayer(page);
  for (const [hash, selector] of [
    ["#/", ".home-screen"], ["#/how-to-play", ".how-to-play-screen"], ["#/shop", ".shop-screen"],
    ["#/tier/1", ".tier-screen"], ["#/level/1/2", ".level-screen .tile"],
    ["#/debug", ".debug-screen"],
  ]) {
    await page.goto(`./${hash}`);
    await expect(page.locator(selector).first(), hash).toBeVisible();
  }
});

test("a level with no forces refuses a force, one with forces takes them until they run out", async ({ page }) => {
  // The first level of the first stage after Alpha that starts flips-only (bought, so it's open)
  const tier = levels.tiers.find((t: typeof levels.tiers[0], i: number) => i > 0 && !t.levels[0].solutionMoves.forces.length);
  await returningPlayer(page, 500, [tier.difficulty]);
  await page.goto(`./#/level/${tier.difficulty}/1`);
  await expect(page.locator(".available-forces")).toContainText("none");
  const board = () => page.locator(".level-screen .tile.one").evaluateAll((tiles) => tiles.map((t) => t.dataset.tile).join());
  const before = await board();
  await tile(page, 0).click({ button: "right" });
  expect(await board()).toBe(before);
  // Alpha 2 (the tutorial's force): one force, then no more 
  await page.goto("./#/level/1/2");
  await expect(page.locator(".available-forces .force-slot.filled")).toHaveCount(1);
  await tile(page, 0).click({ button: "right" });
  await expect(page.locator(".available-forces .force-slot.filled")).toHaveCount(0);
  const after = await board();
  await tile(page, 1).click({ button: "right" });
  expect(await board()).toBe(after);
});

test("Back (<) takes back the last tap; a tile tapped again still cancels out in the count", async ({ page }) => {
  await returningPlayer(page);
  await page.goto("./#/level/1/1");
  // Two tiles off the solution (so the board isn't solved on the way)
  const [a, b] = [...Array(25).keys()].filter((k) => !levels.tiers[0].levels[0].solutionMoves.flips.includes(k));
  const flipped = () => page.locator(".level-screen .tile.flipped").evaluateAll((tiles) => tiles.map((t) => Number(t.dataset.tile)));
  const count = page.locator('.goal[data-goal="moves"] .goal-progress');
  await tile(page, a).click();
  await tile(page, b).click();
  await tile(page, a).click(); // (A again: cancels the first A, so 1 move counts, only B)
  expect(await flipped()).toEqual([b]);
  await expect(count).toContainText("(1/");
  await page.locator(".level-screen .back").click(); // (takes back the last tap: A, B again)
  expect((await flipped()).sort()).toEqual([a, b].sort());
  await expect(count).toContainText("(2/");
  await page.locator(".level-screen .back").click();
  expect(await flipped()).toEqual([a]);
  // The same tile twice in a row: nothing left of it, also not in the history
  await tile(page, b).click();
  await tile(page, b).click();
  expect(await flipped()).toEqual([a]);
  await page.locator(".level-screen .back").click();
  expect(await flipped()).toEqual([]);
});

test("a solved board takes no more presses, until Retry", async ({ page }) => {
  await returningPlayer(page);
  await page.goto("./#/level/1/1");
  await solve(page, levels.tiers[0].levels[0]);
  const made = page.locator(".level-screen .tile.flipped, .level-screen .tile.forced");
  const before = await made.count();
  await tile(page, 0).click();
  await tile(page, 1).click({ button: "right" });
  await expect(page.locator(".result")).toBeVisible();
  expect(await made.count()).toBe(before);
  await page.locator(".result .again").click();
  await tile(page, 0).click();
  await expect(made).toHaveCount(1);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("quick taps and taps with several fingers each flip once, and a hold forces without a flip", async ({ page }) => {
    await returningPlayer(page);
    await page.goto("./#/level/1/2"); // (Alpha 2: one force)
    await expect(tile(page, 0)).toBeVisible();
    // Taps straight after each other: each one a flip (the tile counts the finger lifting, and
    // skips the click that follows, so none counts twice)
    for (const k of [0, 1, 2, 3]) await tile(page, k).tap();
    await expect(page.locator(".level-screen .tile.flipped")).toHaveCount(4);
    // Fingers on the screen at the same time (touch events straight to the browser): two fingers
    // down together, then up together; then one down, a second down, the first up, the second up
    const cdp = await page.context().newCDPSession(page);
    const at = async (k: number, id: number) => {
      const b = (await tile(page, k).boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, id };
    };
    const touch = (type: string, touchPoints: object[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const [a, b, c, d] = [await at(10, 1), await at(14, 2), await at(20, 3), await at(22, 4)];
    await touch("touchStart", [a, b]);
    await touch("touchEnd", []);
    await expect(page.locator(".level-screen .tile.flipped")).toHaveCount(6);
    await touch("touchStart", [c]);
    await touch("touchStart", [c, d]);
    await touch("touchEnd", [d]); // (the points still down: c lifted)
    await touch("touchEnd", []);
    await expect(page.locator(".level-screen .tile.flipped")).toHaveCount(8);
    // A hold: a force when the time is up, and no flip when the finger lifts
    const box = (await tile(page, 24).boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 9 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".level-screen .tile.forced")).toHaveCount(1);
    await expect(page.locator(".level-screen .tile.flipped")).toHaveCount(8);
  });

  test("the tutorial's hold step takes no taps, only the hold", async ({ page }) => {
    await page.goto("./");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await tile(page, 12).tap(); // (1.1: tap the middle)
    await page.locator(".next-level").tap();
    await expect(page).toHaveURL(/#\/level\/1\/2$/);
    const made = page.locator(".level-screen .tile.flipped, .level-screen .tile.forced");
    for (let k = 0; k < 25; k++) await tile(page, k).tap();
    await expect(made).toHaveCount(0);
  });
});

test("Top up: the smallest coin pack gives 100 coins, doubled the first time (test build)", async ({ page }) => {
  test.skip(!testBuild, "a release build: the coin packs are only in the apps, with the store");
  await returningPlayer(page, 10);
  await page.goto("./#/shop");
  await page.locator(".top-up").click();
  await page.locator('.buy-pack[data-pack="coins_pack_1"]').click();
  await page.goto("./#/");
  await expect.poll(() => coinTotal(page)).toBe(210);
  await page.reload();
  await expect.poll(() => coinTotal(page)).toBe(210);
});

test("the debug screen opens from the version, and its checks pass", async ({ page }) => {
  await returningPlayer(page);
  const version = page.locator(".app-version");
  for (let i = 0; i < 5; i++) await version.click();
  await expect(page).toHaveURL(/#\/debug$/);
  await page.locator(".run-checks").click();
  await expect(page.locator(".check-result")).toContainText("All good", { timeout: 20_000 });
});

test("the game plays offline once it has been opened (the web version)", async ({ page, context }) => {
  await returningPlayer(page);
  await page.evaluate(() => navigator.serviceWorker.ready); // (the files are saved on the device)
  await page.reload(); // (the service worker now serves the page)
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.goto("./#/level/1/2");
  await expect(page.locator(".level-screen .tile").first()).toBeVisible();
  await context.setOffline(false);
});
