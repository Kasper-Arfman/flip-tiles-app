// Makes Digamma's won-level pictures (public/final/<goal>.png): each board as the play screen
// draws it before any move, its tiles only, as public/final/board.png (Solve it's) was made.
// Run: copy it into tests/e2e/ (Playwright tests only there), npx playwright test tests/e2e/final-thumbnails.spec.ts,
// then delete the copy (not one of the tests: it writes the pictures)
import { test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { standardForm } from "./standardForm" // (tests/e2e/standardForm.ts, once copied);

test("thumbnails", async ({ browser }) => {
  const data = JSON.parse(readFileSync("src/levels/levels.json", "utf8"));
  const progress: Record<string, number> = {};
  const goals = ["solve", "flips", "moves", "solve7", "flips7", "moves7"];
  for (const g of goals) progress[`final:${g}`] = 1;
  for (const t of [...data.tiers, ...data.bonus]) for (const l of t.levels) progress[standardForm(l.board)] = 7;
  // (as board.png: 692 px wide)
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2.2 });
  await page.goto("./");
  await page.evaluate((progress) => {
    localStorage.clear();
    const set = (k: string, v: unknown) => localStorage.setItem(`CapacitorStorage.${k}`, JSON.stringify(v));
    set("tutorial-done-v1", true); set("shop-lesson-v1", 2); set("final-revealed-v1", true);
    set("discoveries-v1", { 1: 1 }); set("ranked-announced-v1", true); set("bonus-intro-v1", true);
    set("devil-look-shown-v1", true); set("mastery-shown-v1", true);
    set("progress-v1", progress);
  }, progress);
  await page.goto("about:blank");
  for (const goal of goals.slice(1)) {
    await page.goto("./#/final");
    await page.locator(`a[href="#/final/${goal}"]`).click();
    await page.locator(".skip-minions").click(); // (straight to the board)
    await page.locator(".final-tiles .tile").first().waitFor();
    await page.waitForTimeout(600);
    const box = await page.evaluate(() => {
      const tiles = [...document.querySelectorAll(".final-tiles .tile")].map((t) => t.getBoundingClientRect());
      const a = tiles[0], b = tiles[tiles.length - 1];
      return { x: a.left, y: a.top, width: b.right - a.left, height: b.bottom - a.top };
    });
    await page.screenshot({ path: `public/final/${goal}.png`, clip: box });
  }
});
