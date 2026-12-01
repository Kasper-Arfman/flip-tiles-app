// Updates: a player of any progress, from an older version, opens the new one. The lessons and
// redirects were written for players who go through the game in order; a save from before they
// existed can be anywhere (1.0.8: a 1.0.5 player past Delta was sent between the Codex and home
// forever, a frozen gray screen). So: saves of many kinds, each opened, and every main screen
// visited; the page must keep responding, settle on one screen, and show no error.
//
// Saves are made from the levels of an old release (e2e/saves/levels-<version>.json: when the
// levels change, add the released file of the version before) and from today's levels. Stars are
// saved by the board's standard form (as levels.ts does), so a level that moved (to bonus levels,
// or out of the game) keeps its stars where it went, as on a real phone.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

type LevelFile = { tiers: { difficulty: number; levels: { board: string }[] }[]; bonus?: { difficulty: number; levels: { board: string }[] }[] };
const read = (path: string): LevelFile => JSON.parse(readFileSync(path, "utf8"));
const LEVEL_SETS: [string, LevelFile][] = [
  ["1.0.5", read("e2e/saves/levels-1.0.5.json")],
  ["now", read("src/levels/levels.json")],
];

// (the same as standardForm in levels.ts)
const SYMMETRIES = [
  (r: number, c: number) => [r, c], (r: number, c: number) => [c, 4 - r],
  (r: number, c: number) => [4 - r, 4 - c], (r: number, c: number) => [4 - c, r],
  (r: number, c: number) => [r, 4 - c], (r: number, c: number) => [4 - r, c],
  (r: number, c: number) => [c, r], (r: number, c: number) => [4 - c, 4 - r],
].map((f) => Array.from({ length: 25 }, (_, k) => {
  const [r, c] = f(Math.floor(k / 5), k % 5);
  return r * 5 + c;
}));
function standardForm(board: string) {
  const bits = board.replace(/\s/g, "");
  const all = 2 ** 25 - 1;
  let best = all;
  for (const perm of SYMMETRIES) {
    let t = 0;
    for (let k = 0; k < 25; k++) if (bits[k] === "1") t |= 1 << perm[k];
    best = Math.min(best, t, all ^ t);
  }
  return Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 5 }, (_, c) => (best >>> (r * 5 + c)) & 1).join("")).join(" ");
}

interface Save {
  name: string;
  stages: number; // stages with every star (then half of the next one)
  bonus: boolean; // every bonus level too, and bought (today's levels only)
  paid: boolean; // the stage rewards paid already
  shopped: boolean; // owns a color and a shape
  broke: boolean; // no coins
}

function storage(levels: LevelFile, save: Save): Record<string, unknown> {
  const stars: Record<string, number> = {};
  const done = levels.tiers.slice(0, save.stages);
  for (const tier of done) for (const level of tier.levels) stars[standardForm(level.board)] = 7;
  const next = levels.tiers[save.stages];
  if (next) for (const level of next.levels.slice(0, next.levels.length / 2)) stars[standardForm(level.board)] = 1;
  const bonusIds: number[] = [];
  if (save.bonus) for (const tier of levels.bonus ?? []) {
    bonusIds.push(100 + tier.difficulty);
    for (const level of tier.levels) stars[standardForm(level.board)] = 7;
  }
  return {
    "tutorial-done-v1": true,
    "progress-v1": stars,
    "wallet-v1": {
      version: 3, coins: save.broke ? 0 : 400, unlocked: bonusIds,
      rewarded: save.paid ? done.map((t) => t.difficulty) : [],
      ...(save.shopped ? { skins: ["classic", "lagoon"], shapes: ["square", "circle"] } : {}),
    },
  };
}

const SAVES: Save[] = [];
for (const stages of [1, 2, 3, 4, 5, 6, 9, 12]) {
  SAVES.push({ name: `${stages} stages`, stages, bonus: false, paid: true, shopped: false, broke: false });
  SAVES.push({ name: `${stages} stages, rewards unpaid, no coins`, stages, bonus: false, paid: false, shopped: false, broke: true });
}
SAVES.push({ name: "5 stages, shopped", stages: 5, bonus: false, paid: true, shopped: true, broke: false });
SAVES.push({ name: "finished, every bonus level", stages: 12, bonus: true, paid: true, shopped: true, broke: false });

// The page still answers (a redirect loop freezes it: this then fails instead of hanging)
async function responds(page: Page) {
  const answer = page.evaluate(() => location.hash);
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the page froze")), 5000));
  return Promise.race([answer, timeout]);
}

// Open a screen; it must settle (the same address a moment later) and have drawn something
async function visit(page: Page, hash: string) {
  await page.goto(`./${hash}`);
  await page.waitForTimeout(600);
  const first = await responds(page);
  await page.waitForTimeout(400);
  expect(await responds(page), `${hash} kept moving`).toBe(first);
  await expect(page.locator("#app > *").first()).toBeVisible();
}

for (const [version, levels] of LEVEL_SETS) {
  for (const save of SAVES) {
    if (save.bonus && !levels.bonus) continue;
    test(`levels of ${version}: ${save.name}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await page.route("**/api/ranked/**", (route) =>
        route.fulfill({ json: { board: "overall", entries: [], me: null, players: 0, accepted: [], rejected: [] } }));
      await page.goto("./");
      await page.evaluate((values) => {
        localStorage.clear();
        for (const [key, value] of Object.entries(values)) localStorage.setItem(`CapacitorStorage.${key}`, JSON.stringify(value));
      }, storage(levels, save));
      await page.goto("about:blank"); // (closed, then opened afresh: the game reads the save)
      for (const hash of ["#/", "#/codex", "#/shop", "#/ranked", "#/ranked/leaderboard", "#/tier/1", "#/tier/3", "#/final", "#/"]) {
        await visit(page, hash);
      }
      expect(errors).toEqual([]);
    });
  }
}
