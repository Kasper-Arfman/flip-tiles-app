// Ranked mode in the built game: a game won, leaving and reloading count as losses, and the
// leaderboards (with the server answered by the test, so no real server is needed).
import { expect, test, type Page } from "@playwright/test";
import { MASKS, solveFlips } from "../../src/game/flipTiles";
import { readFileSync } from "node:fs";
import { fewestForcesSolution } from "../../src/ranked/puzzles";

// The levels, as the game saves their stars: by the board's standard form (as levels.ts works it
// out: the lowest of its turns, mirror images and color swaps)
const SYM = [(r: number, c: number) => [r, c], (r: number, c: number) => [c, 4 - r], (r: number, c: number) => [4 - r, 4 - c],
  (r: number, c: number) => [4 - c, r], (r: number, c: number) => [r, 4 - c], (r: number, c: number) => [4 - r, c],
  (r: number, c: number) => [c, r], (r: number, c: number) => [4 - c, 4 - r]]
  .map((f) => Array.from({ length: 25 }, (_, k) => { const [r, c] = f(Math.floor(k / 5), k % 5); return r * 5 + c; }));
const keyOf = (board: string) => {
  const bits = board.replace(/\s/g, "");
  let best = 2 ** 25 - 1;
  for (const p of SYM) {
    let t = 0;
    for (let k = 0; k < 25; k++) if (bits[k] === "1") t |= 1 << p[k];
    best = Math.min(best, t, (2 ** 25 - 1) ^ t);
  }
  return Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => (best >>> (r * 5 + c)) & 1).join("")).join(" ");
};
type JsonLevel = { board: string; minMoves: number };
const TIERS: { difficulty: number; levels: (JsonLevel & { key: string })[] }[] =
  JSON.parse(readFileSync("src/levels/levels.json", "utf8")).tiers.map((t: { difficulty: number; levels: JsonLevel[] }) =>
    ({ difficulty: t.difficulty, levels: t.levels.map((l) => ({ ...l, key: keyOf(l.board) })) }));

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on("pageerror", (e) => list.push(e.message));
  // (the leaderboard calls fail in this test server unless a test answers them: not an error here)
  page.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to load resource") && list.push(m.text()));
  await page.goto("./");
  // A player with every stage complete (every star), so every ranked difficulty is open
  const stars = Object.fromEntries(TIERS.flatMap((t) => t.levels).map((l) => [l.key, 7]));
  await page.evaluate((stars) => {
    localStorage.clear();
    localStorage.setItem("CapacitorStorage.tutorial-done-v1", "true");
    // (past the Codex lesson and the popup that ranked is open, which would come first)
    localStorage.setItem("CapacitorStorage.discoveries-v1", JSON.stringify({ 1: 1 << 18 }));
    localStorage.setItem("CapacitorStorage.ranked-announced-v1", "true");
    localStorage.setItem("CapacitorStorage.final-revealed-v1", "true");
    localStorage.setItem("CapacitorStorage.shop-lesson-v1", "2");
    localStorage.setItem("CapacitorStorage.bonus-intro-v1", "true");
    localStorage.setItem("CapacitorStorage.progress-v1", JSON.stringify(stars));
  }, stars);
  await page.goto("about:blank");
  await page.goto("./#/");
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

// A set of flips that together change nothing on the board (the 5x5 board has a few): the flips
// of the first row decide the rest, so try each first row
const QUIET: number[] = (() => {
  for (let first = 1; first < 32; first++) {
    let state = 0;
    const flips: number[] = [];
    for (let k = 0; k < 25; k++) {
      if (k < 5 ? (first >>> k) & 1 : (state >>> (k - 5)) & 1) {
        state ^= MASKS[k];
        flips.push(k);
      }
    }
    if (state === 0) return flips;
  }
  throw new Error("no quiet set");
})();

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("CapacitorStorage.ranked-v1") ?? "null"));

// Choose a mode and difficulty in the lobby and press Play
async function play(page: Page, mode: "moves" | "flips", difficulty: number) {
  await page.locator(".ranked-entry").click();
  await expect(page).toHaveURL(/#\/ranked$/);
  await page.locator(`[data-mode="${mode}"] [data-difficulty="${difficulty}"]`).click();
  await page.locator(".play-ranked").click();
  await expect(page).toHaveURL(/#\/ranked\/play$/);
  await expect(page.locator(".ranked-play .tile").first()).toBeVisible();
}

test("ranked opens with stage Delta, each difficulty with its stage; a locked one shows and names that stage", async ({ page }) => {
  // A new player: the Ranked card locked, and its address leads home
  await page.evaluate(() => localStorage.removeItem("CapacitorStorage.progress-v1"));
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".ranked-entry")).toContainText("Unlock stage Delta to open");
  await expect(page.locator("a.ranked-entry")).toHaveCount(0);
  // Every star of Alpha, Beta and Gamma: Delta open, and so ranked, with 4 in both modes
  const stars = Object.fromEntries(TIERS.filter((t) => t.difficulty <= 3).flatMap((t) => t.levels).map((l) => [l.key, 7]));
  await page.evaluate((stars) => localStorage.setItem("CapacitorStorage.progress-v1", JSON.stringify(stars)), stars);
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  await expect(page).toHaveURL(/#\/ranked$/);
  // Flips only comes first, and is the default
  await expect(page.locator(".mode-card h3")).toHaveText(["Flips only", "Fewest moves"]);
  const flips = page.locator('[data-mode="flips"]');
  const moves = page.locator('[data-mode="moves"]');
  await expect(flips.locator('[data-difficulty="4"]')).toHaveAttribute("aria-checked", "true");
  await expect(moves.locator('[data-difficulty="4"]')).toHaveAttribute("aria-checked", "false");
  await expect(flips.locator(".locked")).toHaveCount(8); // (5 to 12)
  await expect(flips.locator('[data-locked="5"]')).toContainText("ε");
  // Fewest moves: 5 opens with Zeta, 6 with Theta
  await expect(moves.locator(".locked")).toHaveCount(4);
  await expect(moves.locator('[data-locked="5"]')).toContainText("ζ");
  await expect(moves.locator('[data-locked="6"]')).toContainText("θ");
  await moves.locator('[data-locked="5"]').click();
  const popup = page.locator(".unlock-dialog");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Unlock stage");
  await expect(popup).toContainText("Zeta");
  await expect(popup).toContainText("more stars to go");
  await expect(page.locator(".play-ranked")).toBeEnabled();
});

test("a game won in the right number of moves", async ({ page }) => {
  await play(page, "moves", 4);
  const { active } = await saved(page);
  expect(active).toMatchObject({ mode: "moves", difficulty: 4 });
  const { flips, forces } = fewestForcesSolution(active.board, 4)!;
  for (const k of forces) await page.locator(`.ranked-play .tile[data-tile="${k}"]`).click({ button: "right" });
  for (const k of flips) await page.locator(`.ranked-play .tile[data-tile="${k}"]`).click();
  await expect(page.locator(".ranked-result")).toBeVisible();
  await expect(page.locator(".ranked-result .result-title")).toBeHidden(); // (a win: only the buttons)
  await expect(page.locator(".ranked-play .flip-tiles")).toHaveClass(/is-solved/);
  // The score's change: from 5:00 (before the first game) down, so better, in green
  await expect(page.locator(".score-change")).toHaveClass(/settled/);
  await expect(page.locator(".score-change")).toHaveClass(/better/);
  await expect(page.locator(".score-delta")).toContainText("▼");
  const after = await saved(page);
  expect(after.active).toBeNull();
  expect(after.games).toHaveLength(1);
  expect(after.games[0]).toMatchObject({ won: true, difficulty: 4 });
  await page.locator(".ranked-done").click();
  await expect(page.locator(".ranked-stats")).toContainText("1"); // (one game in the record)
});

test("a solve with too many flips doesn't count", async ({ page }) => {
  await play(page, "flips", 4);
  const { active } = await saved(page);
  const best = solveFlips(active.board)!;
  // Two extra flips on the same tile cancel out, so: flip another tile, solve, and the board is
  // not solved; instead check the count: 3 flips shown as over the limit
  const other = [...Array(25).keys()].find((k) => !best.includes(k))!;
  await page.locator(`.ranked-play .tile[data-tile="${other}"]`).click();
  for (const k of best) await page.locator(`.ranked-play .tile[data-tile="${k}"]`).click();
  await expect(page.locator(".ranked-progress .count")).toHaveText("(5/4)");
  await expect(page.locator(".ranked-progress .count")).toHaveClass(/over/);
  // Take the extra flip back: solved in 4, a win
  await page.locator(`.ranked-play .tile[data-tile="${other}"]`).click();
  await expect(page.locator(".ranked-result")).toBeVisible();
});

test("a longer solve never counts; hints from 3:00, one more every 30s; at 5:00 the time is up", async ({ page }) => {
  await page.clock.install(); // (the page's clock, to fast-forward)
  await page.goto("about:blank");
  await page.goto("./#/");
  await play(page, "flips", 4);
  const { active } = await saved(page);
  // A longer flips-only solution: the best one, toggled by a set of flips that changes nothing
  const longer = [...new Set([...solveFlips(active.board)!, ...QUIET])]
    .filter((k) => solveFlips(active.board)!.includes(k) !== QUIET.includes(k));
  expect(longer.length).toBeGreaterThan(2);
  for (const k of longer) {
    await page.locator(`.ranked-play .tile[data-tile="${k}"]`).click();
    await page.clock.runFor(500); // (the board's own animations run on timers too)
  }
  // Solved, with too many flips: not a win, and no Solved! (the board just shows it)
  await expect(page.locator(".ranked-play")).toHaveClass(/too-many/);
  await expect(page.locator(".ranked-play .flip-tiles")).not.toHaveClass(/is-solved/);
  await expect(page.locator(".ranked-result")).toBeHidden();
  const marks = page.locator(".ranked-play .tile.flip");
  await expect(marks).toHaveCount(0);
  // At 3:00 the first hint; the longer solve still doesn't count
  await page.clock.runFor(3 * 60_000);
  await expect(marks).toHaveCount(1);
  await expect(page.locator(".ranked-result")).toBeHidden();
  // 30 seconds later: two
  await page.clock.runFor(30_000);
  await expect(marks).toHaveCount(2);
  // At 5:00 the time is up (after the solution plays on the board)
  await page.clock.runFor(90_000);
  await page.clock.runFor(20_000);
  await expect(page.locator(".ranked-result .result-title")).toHaveText("Time's up");
  const after = await saved(page);
  expect(after.games.map((g: { won: boolean; time: number }) => [g.won, g.time])).toEqual([[false, 300_000]]);
});

test("time's up: the board stays as left, goes back to its start, the solution plays left to right, then the result", async ({ page }) => {
  await page.clock.install();
  await page.goto("about:blank");
  await page.goto("./#/");
  await play(page, "moves", 5);
  const ones = page.locator(".ranked-play .tile.one");
  const start = await page.locator(".ranked-play .tile").evaluateAll((tiles) => tiles.map((t) => t.classList.contains("one")));
  // Two flips of the player's
  for (const k of [0, 12]) {
    await page.locator(`.ranked-play .tile[data-tile="${k}"]`).click();
    await page.clock.runFor(500);
  }
  const before = await ones.count();
  // To just before 5:00, then on in small steps until the time is up (the solution starts 0.7 s later)
  await page.clock.runFor(290_000);
  const over = page.locator(".ranked-play.ranked-over");
  for (let i = 0; i < 200 && !(await over.count()); i++) await page.clock.runFor(100);
  // The time is up: no result yet, the board as it was left
  await expect(over).toHaveCount(1);
  await expect(page.locator(".ranked-result")).toBeHidden();
  await expect(ones).toHaveCount(before);
  // Then back to the start board (0.7 s on), before the solution's first move (1.1 s after that)
  await page.clock.runFor(1_400);
  expect(await page.locator(".ranked-play .tile").evaluateAll((tiles) => tiles.map((t) => t.classList.contains("one")))).toEqual(start);
  // The solution, a move at a time; the board ends solved (one color), with no Solved!, and the result
  await page.clock.runFor(20_000);
  await expect(page.locator(".ranked-result .result-title")).toHaveText("Time's up");
  expect([0, 25]).toContain(await ones.count());
  await expect(page.locator(".ranked-play .flip-tiles")).not.toHaveClass(/is-solved/);
});

test("leaving a game asks first, and then counts as a loss", async ({ page }) => {
  await play(page, "flips", 5);
  await page.locator(".ranked-play .tile").first().click();
  // Stay: the game goes on
  page.once("dialog", (d) => d.dismiss());
  await page.locator(".ranked-play .up").click();
  await expect(page).toHaveURL(/#\/ranked\/play$/);
  await expect(page.locator(".ranked-progress .count")).toHaveText("(1/5)"); // (with its moves)
  expect((await saved(page)).active).not.toBeNull();
  // Leave: a loss
  page.once("dialog", (d) => d.accept());
  await page.locator(".ranked-play .up").click();
  await expect(page).toHaveURL(/#\/ranked$/);
  const after = await saved(page);
  expect(after.active).toBeNull();
  expect(after.games[0]).toMatchObject({ won: false, time: 300_000 });
});

test("reloading (closing the app) during a game counts as a loss, and says so", async ({ page }) => {
  await play(page, "moves", 5);
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  await expect(page.locator(".ranked-notice")).toContainText("counted as a loss");
  expect((await saved(page)).games[0]).toMatchObject({ won: false });
});

test("the leaderboards: join (a name someone has is refused), and see yourself", async ({ page }) => {
  const sent: unknown[] = [];
  // (the server: Ann is taken, any other name is free)
  await page.route("**/api/ranked/name", async (route) => {
    const { name } = route.request().postDataJSON();
    await route.fulfill({ json: name === "Ann" ? { ok: false, reason: "taken" } : { ok: true, name } });
  });
  await page.route("**/api/ranked/games", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    await route.fulfill({ json: { accepted: body.games.map((g: { id: string }) => g.id), rejected: [] } });
  });
  await page.route("**/api/ranked/leaderboard*", (route) => route.fulfill({
    json: {
      board: "overall", players: 2, me: null,
      entries: [{ rank: 1, name: "Ann", value: 900, games: 12, me: false }, { rank: 2, name: "Kasper", value: 450, games: 6, me: true }],
    },
  }));
  // A game first (a loss), so there is something to send
  await play(page, "moves", 4);
  page.once("dialog", (d) => d.accept());
  await page.locator(".ranked-play .up").click();
  await page.locator(".leaderboards-link").click();
  expect(sent).toEqual([]); // (nothing sent before joining)
  await page.locator(".join-form input").fill("Ann");
  await page.locator(".join-form button").click();
  await expect(page.locator(".join-card .name-error")).toContainText("Someone else has that name");
  await page.locator(".join-form input").fill("Kasper");
  await page.locator(".join-form button").click();
  // (joining sends the games, then fetches the leaderboard: slower when all tests run at once)
  await expect(page.locator(".leaderboard-list li.me")).toContainText("Kasper", { timeout: 10_000 });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ name: "Kasper", games: [{ won: false }], scores: { "moves-4": 300_000 } });
});

test("a leaderboard in pages of 10, your position under it, and Around me", async ({ page }) => {
  // A joined player at place 40 of 60 (the server answered by the test, by offset and limit)
  await page.evaluate(() => localStorage.setItem("CapacitorStorage.ranked-v1", JSON.stringify({
    deviceId: "test-device-0001", name: "Kasper", joined: true, games: [], uploaded: [], refused: [], active: null,
    choice: { mode: "flips", difficulty: 4 }, cutOff: 0,
  })));
  const all = Array.from({ length: 60 }, (_, i) => ({ rank: i + 1, name: i === 39 ? "Kasper" : `P${i + 1}`, value: 10_000 + i * 1000, games: 5, me: i === 39 }));
  await page.route("**/api/ranked/leaderboard*", (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 100);
    return route.fulfill({ json: { board: url.searchParams.get("board"), players: 60, me: all[39], entries: all.slice(offset, offset + limit) } });
  });
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  // The name: on the Ranked screen
  await expect(page.locator(".welcome")).toContainText("Welcome Kasper");
  await page.locator(".leaderboards-link").click();
  const rows = page.locator(".leaderboard-list:not(.mine) li");
  await expect(rows).toHaveCount(10);
  await expect(page.locator(".page-range")).toHaveText("1–10 of 60");
  await expect(page.locator(".page-prev")).toBeDisabled();
  await expect(page.locator(".leaderboard-list.mine li")).toContainText("Kasper");
  await expect(page.locator(".leaderboard-list.mine .rank")).toHaveText("40");
  await page.locator(".page-next").click();
  await expect(page.locator(".page-range")).toHaveText("11–20 of 60");
  // Around me: the page place 40 is on, as paging shows it (31–40), and no extra row of yours under it
  await page.locator(".page-me").click();
  await expect(page.locator(".page-range")).toHaveText("31–40 of 60");
  await expect(rows.nth(9)).toHaveClass(/me/);
  await expect(page.locator(".leaderboard-list.mine")).toHaveCount(0);
  await page.locator(".page-next").click();
  await page.locator(".page-next").click();
  await expect(page.locator(".page-range")).toHaveText("51–60 of 60");
  await expect(page.locator(".page-next")).toBeDisabled();
  await page.locator(".page-top").click();
  await expect(page.locator(".page-range")).toHaveText("1–10 of 60");
  // The #1: a crown right before the name, which stays in line with the others; the first three:
  // their medal right after the name
  await expect(rows.first()).toHaveClass(/first/);
  await expect(rows.first().locator(".first-crown")).toHaveCount(1);
  for (const [i, medal] of ["🥇", "🥈", "🥉"].entries()) await expect(rows.nth(i).locator(".place-medal")).toHaveText(medal);
  await expect(rows.nth(3).locator(".place-medal")).toHaveCount(0);
  const x = async (i: number) => (await rows.nth(i).locator(".name").boundingBox())!.x;
  expect(await x(0)).toBe(await x(1));
});

test("the leaderboards offline: a message, and the game still plays", async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready); // (the game's files saved for offline)
  await page.reload(); // (and the service worker in charge of the page)
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto("./#/ranked/leaderboard");
  await expect(page.locator(".leaderboard")).toContainText("need a connection");
  await page.goto("./#/");
  await play(page, "flips", 4);
  await context.setOffline(false);
});

test("your record shows your position on the leaderboard, or offline", async ({ page, context }) => {
  // A joined player with 5 games of Fewest moves 4 (losses)
  const games = Array.from({ length: 5 }, (_, i) => ({
    id: `seeded-game-${i}`, mode: "moves", difficulty: 4, board: 1, moves: [], time: 300_000, won: false, playedAt: Date.now(),
  }));
  await page.evaluate((games) => localStorage.setItem("CapacitorStorage.ranked-v1", JSON.stringify({
    deviceId: "test-device-1", name: "Kasper", joined: true, games, uploaded: games.map((g) => g.id), active: null,
    choice: { mode: "moves", difficulty: 4 }, cutOff: 0,
  })), games);
  // (Across the Board too: the record's average points over all leaderboards)
  await page.route("**/api/ranked/leaderboard*", (route) => route.fulfill({
    json: route.request().url().includes("board=overall")
      ? { board: "overall", players: 7, entries: [], me: { rank: 3, name: "Kasper", value: 42.1, games: 5, me: true } }
      : { board: "moves-4", players: 7, entries: [], me: { rank: 2, name: "Kasper", value: 300_000, games: 5, me: true } },
  }));
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  await expect(page.locator(".ranked-position")).toHaveText("#2 of 7");
  await expect(page.locator(".ranked-points")).toHaveText("47.4(Average: 42.1)");
  await page.evaluate(() => navigator.serviceWorker.ready); // (the game's files saved for offline)
  await page.reload(); // (and the service worker in charge of the page)
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.unroute("**/api/ranked/leaderboard*");
  await context.setOffline(true);
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  await expect(page.locator(".ranked-position")).toHaveText("offline");
  await context.setOffline(false);
});

test("the leaderboards' back arrow goes back where you came from", async ({ page }) => {
  await page.route("**/api/ranked/**", (route) => route.fulfill({ json: { board: "overall", entries: [], me: null, players: 0 } }));
  await page.locator(".leaderboard-button").click(); // (the gold button on the home screen)
  await expect(page).toHaveURL(/#\/ranked\/leaderboard$/);
  await page.locator(".leaderboard-screen .up").click();
  await expect(page.locator(".home-screen")).toBeVisible();
  await page.locator(".ranked-entry").click();
  await page.locator(".leaderboards-link").click();
  await page.locator(".leaderboard-screen .up").click();
  await expect(page).toHaveURL(/#\/ranked$/);
});

test("Reset progress: only after typing reset, in any case; then the record is empty", async ({ page }) => {
  const games = Array.from({ length: 5 }, (_, i) => ({
    id: `seeded-game-${i}`, mode: "flips", difficulty: 4, board: 1, moves: [], time: 300_000, won: false, playedAt: Date.now(),
  }));
  await page.evaluate((games) => localStorage.setItem("CapacitorStorage.ranked-v1", JSON.stringify({
    deviceId: "test-device-1", name: "", joined: false, games, uploaded: [], active: null,
    choice: { mode: "flips", difficulty: 4 }, cutOff: 0,
  })), games);
  await page.goto("about:blank");
  await page.goto("./#/ranked");
  // (Solved: the games won, none of the 5)
  const solved = page.locator(".ranked-stats dd").first();
  await expect(solved).toHaveText("0");
  await page.locator(".reset-ranked").click();
  const confirm = page.locator(".reset-dialog [type=submit]");
  await page.locator(".reset-dialog input").fill("rese");
  await expect(confirm).toBeDisabled();
  await page.locator(".reset-dialog input").fill("Reset");
  await confirm.click();
  await expect(solved).toHaveText("–");
  expect((await saved(page)).games).toEqual([]);
});

test("the ranked lesson: the card, your time, the modes, a leaderboard, the global one; once", async ({ page }) => {
  await page.route("**/api/ranked/**", (route) => route.fulfill({ json: { board: "flips-4", entries: [], me: null, players: 0 } }));
  await page.evaluate(() => localStorage.removeItem("CapacitorStorage.ranked-announced-v1"));
  await page.goto("about:blank");
  await page.goto("./#/");
  const tip = page.locator(".lesson-tip");
  await page.locator(".lesson-news .got-it").click();
  await expect(tip).toContainText("Open Ranked");
  await page.locator(".ranked-entry").click();
  await expect(page.locator(".topbar h1")).toHaveText("·Play Ranked");
  await expect(page.locator(".time-row")).toHaveClass(/codex-spotlight/);
  await tip.locator("button").click();
  await expect(page.locator(".harder-arrow")).toBeVisible();
  await tip.locator("button").click();
  await expect(page.locator(".harder-arrow")).toHaveCount(0);
  await page.locator(".leaderboards-link").click();
  await expect(page).toHaveURL(/#\/ranked\/leaderboard$/);
  await tip.locator("button").click();
  await expect(tip).toContainText("Enter a name"); // (told, not made to)
  await tip.locator("button").click();
  await expect(page).toHaveURL(/#\/ranked$/);
  await expect(tip).toContainText("One global leaderboard");
  await page.locator(".global-link").click();
  await expect(tip).toContainText("Across the Board");
  await tip.locator("button").click();
  await expect(tip).toContainText("Become famous!");
  await tip.locator("button").click();
  await expect(page).toHaveURL(/#\/ranked$/);
  await expect(tip).toContainText("These question marks");
  await tip.locator("button").click();
  await page.waitForTimeout(600); // (longer than the lesson waits)
  await expect(tip).toHaveCount(0);
});

test("the lobby's Leaderboards link opens the leaderboard of the mode and difficulty chosen", async ({ page }) => {
  await page.route("**/api/ranked/**", (route) => route.fulfill({ json: { board: "flips-6", entries: [], me: null, players: 0 } }));
  await page.locator(".ranked-entry").click();
  await page.locator('[data-mode="flips"] [data-difficulty="6"]').click();
  await page.locator(".leaderboards-link").click();
  await expect(page.locator(".board-choice select")).toHaveValue("flips-6");
});

test("a very hard flips-only level asks first, once its fewest-moves star is earned", async ({ page }) => {
  // Alpha's hardest flips-only level (more flips than the stage's number): only its
  // fewest-moves star (1 + 4)
  const alpha = TIERS.find((t) => t.difficulty === 1)!;
  const json = JSON.parse(readFileSync("src/levels/levels.json", "utf8")).tiers[0].levels as { minFlips: number }[];
  const i = json.findIndex((l) => l.minFlips > 1);
  const stars = Object.fromEntries(TIERS.flatMap((t) => t.levels).map((l) => [l.key, 7]));
  stars[alpha.levels[i].key] = 5;
  await page.evaluate((stars) => localStorage.setItem("CapacitorStorage.progress-v1", JSON.stringify(stars)), stars);
  await page.goto("about:blank");
  await page.goto("./#/tier/1");
  const tile = page.locator(".level-tile").nth(i);
  // Practice first: back home
  await tile.click();
  await expect(page.locator(".flips-warning")).toContainText(/the flips-only solution is very hard/i);
  await page.locator(".flips-warning .practice").click();
  await expect(page).toHaveURL(/#\/$/);
  // Yes: the level
  await page.goto("./#/tier/1");
  await page.locator(".level-tile").nth(i).click();
  await page.locator(".flips-warning .play-anyway").click();
  await expect(page).toHaveURL(new RegExp(`#/level/1/${i + 1}$`));
  // A level without the warning opens at once
  await page.goto("./#/tier/1");
  await page.locator(".level-tile").nth(i === 0 ? 1 : 0).click();
  await expect(page).toHaveURL(/#\/level\/1\/\d$/);
  await expect(page.locator(".flips-warning")).toHaveCount(0);
});

test("a stage's head shows the group in view; its arrow scrolls to the next group, its levels right under the head", async ({ page }) => {
  await expect(page.locator(".home-screen")).toBeVisible();
  await page.locator('.tier-card[data-tier="1"]').click();
  await expect(page.locator(".grade-name")).toHaveText(/\d+ moves?/);
  // (a stage with more groups)
  await page.goto("./#/tier/5");
  await expect(page.locator(".grade-name")).toHaveText("3 moves");
  await page.locator('.grade-arrow[data-step="1"]').click();
  await expect(page.locator(".grade-name")).toHaveText("4 moves");
  const grid = page.locator(".grade-section").nth(1).locator(".level-grid");
  await expect(async () => {
    const head = (await page.locator(".grade-head").boundingBox())!;
    const levels = (await grid.boundingBox())!;
    expect(Math.abs(levels.y - (head.y + head.height))).toBeLessThan(2);
  }).toPass();
});

test("a complete stage's bonus levels are bought on its screen; then they open first: a page per group, swiped or picked by its dot", async ({ page }) => {
  // (every stage is complete in this test's save, and its rewards paid: coins enough)
  await expect(page.locator('.tier-card[data-tier="5"] .bonus-progress')).toHaveCount(0); // (not bought yet)
  await expect(page.locator(".wealth .bonus-pill")).toHaveCount(0);
  // Offered on the home screen, under the card, with the price (Epsilon's: 50; the strip opens the same offer)
  await expect(page.locator('.bonus-strip[data-bonus="105"]')).toContainText("Unlock for 50");
  await page.locator('.bonus-strip[data-bonus="105"]').click();
  await expect(page.locator(".bonus-offer-dialog")).toBeVisible();
  await page.locator(".bonus-offer-dialog .close").click();
  await page.locator('.tier-card[data-tier="5"]').click();
  await expect(page).toHaveURL(/#\/tier\/5$/);
  // The button with a lock: the offer, and buying it opens the bonus levels
  await page.locator(".tier-swap.for-sale").click();
  await expect(page.locator(".bonus-offer-dialog")).toBeVisible();
  await page.locator(".bonus-offer-dialog .buy-bonus").click();
  await expect(page).toHaveURL(/#\/tier\/105$/);
  // Home: now its card has the bonus bar, the bonus stars are counted apart, and it opens on them
  await page.goto("./#/");
  await expect(page.locator('.tier-card[data-tier="5"] .bonus-progress')).toBeVisible();
  await expect(page.locator('.tier-card[data-tier="1"] .bonus-progress')).toHaveCount(0); // (Alpha has none)
  await expect(page.locator(".wealth .bonus-pill")).toBeVisible();
  await page.locator('.tier-card[data-tier="5"]').click();
  await expect(page).toHaveURL(/#\/tier\/105$/);
  await expect(page.locator(".tier-swap")).toHaveAttribute("aria-label", "Main levels");
  const tabs = page.locator(".grade-dot");
  await expect(page.locator(".grade-name")).toHaveText((await tabs.first().getAttribute("aria-label"))!);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('.grade-arrow[data-step="-1"]')).toBeDisabled();
  // A swipe (a scroll sideways) to the next page lights up its dot
  await page.locator(".grade-pages").evaluate((p) => p.scrollTo({ left: p.clientWidth }));
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  // The arrows, and with a mouse a drag: a page back, a page on (without opening a level)
  await page.locator('.grade-arrow[data-step="-1"]').click();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  const box = (await page.locator(".grade-pages").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.8, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/#\/tier\/105$/);
  // Tapping the first tab goes back; a level there, and back up: the same page again
  await tabs.first().click();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.locator(".grade-page").nth(1).locator(".level-tile").first().click();
  await expect(page).toHaveURL(/#\/level\/105\/\d+$/);
  await expect(page.locator(".topbar h1")).toHaveText(/^Bonus Epsilon \d+$/);
  await page.locator(".topbar .up").click();
  await expect(page).toHaveURL(/#\/tier\/105$/);
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  // The button in the top bar: the stage itself, and from there back to the bonus levels
  await page.locator(".tier-swap").click();
  await expect(page).toHaveURL(/#\/tier\/5$/);
  await expect(page.locator(".grade-section").first()).toBeVisible();
  await expect(page.locator(".tier-swap")).toHaveAttribute("aria-label", "Bonus levels");
  await page.locator(".tier-swap").click();
  await expect(page).toHaveURL(/#\/tier\/105$/);
});
