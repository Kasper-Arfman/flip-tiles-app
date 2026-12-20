// Fills test leaderboards with made-up players, to see how a busy leaderboard looks and how the
// server copes:
//
//   npm run serve          (in one terminal: the local server, see docs/developer/testing/web.md)
//   npm run seed           (in another: 100 players; `npm run seed -- 30` for 30)
//
// The test deploy (docs/developer/testing/test-branch.md), e.g. 1000 players:
//
//   SEED_SERVER=https://test--fliptilespuzzle.netlify.app npm run seed -- 1000
//
// Take them off again (the same players: their device ids are numbered, seed-device-0001, ...):
//
//   SEED_SERVER=https://test--fliptilespuzzle.netlify.app npm run seed -- 1000 --remove
//
// And always, first, two players to see the looks a name can have (`npm run seed -- 0`: only these):
// Max Diamond, who has every bonus star, and Tsjonge Dapper, a tester
// (with letters that reach below the line: g, j, p).
//
// Only ever to test data: the local server, or a test deploy (an address with "--" in it, which
// keeps its games in the store ranked-test). Any other address is refused, so the live
// leaderboards are never touched. The players are sent like any app sends its games (POST
// /api/ranked/games), so the server checks every game as usual: real puzzles (made here with
// the game's own code), solved by the rules.
//
// The players are a made-up but lifelike sample (see profile below): an overall skill each, spread
// so some are good everywhere and some slow everywhere; now and then a specialist, far better on one
// leaderboard than on the rest; and some chance on top. The best score on each leaderboard is its
// number times 1.5 s (Flips 4: 6.00s, Flips 12: 18.0s, Moves 8: 12.0s). Most players have some bonus
// stars, few have many (an exponential spread); only Max Diamond has them all.
//
// Seeding again replaces the same players (the same device ids), it doesn't add more. Locally,
// deleting the folder .netlify/blobs-serve (with the server stopped) removes all the local
// leaderboard data, your own local test player too.
import { createServer } from "vite";

const SERVER = process.env.SEED_SERVER ?? "http://localhost:8888";
const PLAYERS = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 100);
const REMOVE = process.argv.includes("--remove");
const AT_ONCE = 8; // players sent at the same time
// More players than this: 1 to 4 games per leaderboard each, not 2 to 30. The server checks every
// game with the solver, a few tenths of a second for the hardest "moves" games, so a thousand
// players with all their games would take hours; the leaderboards only need the players.
const MANY = 200;
const SLOWEST = 295_000; // ms: the slowest score
const TOP_PER_MOVE = 1_500; // ms: a leaderboard's best score is its number times this
const BONUS_SHARE = 0.7; // the players with bonus stars ...
const BONUS_MEAN = 350; // ... and how many on average (an exponential spread: most a few, few many)

const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(SERVER);
const testDeploy = /^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.netlify\.app$/.test(SERVER);
if (!local && !testDeploy) {
  console.error(`Refused: ${SERVER} is neither the local server nor a test deploy (an address with "--"). This script only fills test data.`);
  process.exit(1);
}

// The game's own code (TypeScript), loaded through Vite
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
const { DIFFICULTIES, fewestForcesSolution, makePuzzle } = await vite.ssrLoadModule("/src/ranked/puzzles.ts");
const { ALL_BONUS_STARS, FORCE, NAME_MAX, TIME_LIMIT } = await vite.ssrLoadModule("/src/ranked/rules.ts");
const { solveFlips } = await vite.ssrLoadModule("/src/game/flipTiles.ts");

// (names are unique: one taken gets a number from the server, "Ada Fox 2")
const FIRST = ["Ada", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jade", "Kai", "Lena", "Milo", "Nora",
  "Omar", "Pia", "Quin", "Rosa", "Sami", "Tess", "Uma", "Vic", "Wren", "Xavi", "Yara", "Zed", "Abe", "Bea", "Cal", "Dot",
  "Emi", "Finn", "Gia", "Hal", "Iris", "Jon", "Kit", "Liv", "Max", "Ned"];
const LAST = ["Flip", "Tiles", "Ace", "Pro", "Fox", "Owl", "Star", "Moon", "Bolt", "Wave", "Rex", "Jinx", "Nova", "Pixel",
  "Bee", "Cat", "Elk", "Jay", "Ray", "Sky", "Sun", "Zap", "Gem", "Ink", "Oak"];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.random() * (b - a);
// (a normally spread number: mean 0, spread 1)
const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const BOARDS = ["flips", "moves"].flatMap((mode) => DIFFICULTIES[mode].map((difficulty) => ({ mode, difficulty })));

// A game: a fresh puzzle, won in a time that suits the player's skill (or, now and then, lost)
function game(player, i, { mode, difficulty }, playedAt) {
  const p = makePuzzle(mode, difficulty);
  const id = `seed-${player}-${i}-${Math.random().toString(36).slice(2, 8)}`;
  // (the harder the puzzle, the more often lost)
  if (Math.random() < 0.04 + difficulty * 0.01) {
    return { id, mode, difficulty, board: p.board, moves: [], time: TIME_LIMIT, won: false, playedAt };
  }
  let moves;
  if (mode === "flips") moves = solveFlips(p.board);
  else {
    const s = fewestForcesSolution(p.board, difficulty);
    moves = [...s.forces.map((k) => k + FORCE), ...s.flips];
  }
  return { id, mode, difficulty, board: p.board, moves, time: 0, won: true, playedAt };
}

// (a dropped connection is tried again, a few times)
const post = async (body, path = "games", tries = 3) => {
  try {
    const response = await fetch(`${SERVER}/api/ranked/${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    return await response.json();
  } catch (error) {
    if (tries <= 1) throw error;
    await new Promise((r) => setTimeout(r, 500));
    return post(body, path, tries - 1);
  }
};

// Each item handled by work(), AT_ONCE at the same time
async function inParallel(items, work) {
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

// (is the server there?)
try {
  await fetch(`${SERVER}/api/ranked/leaderboard?board=overall`);
} catch {
  console.error(`No server at ${SERVER}.${local ? " Start it first: npm run serve" : ""}`);
  await vite.close();
  process.exit(1);
}

const deviceOf = (n) => `seed-device-${String(n).padStart(4, "0")}`;

if (REMOVE) {
  const ids = ["seed-device-master", "seed-device-tester", ...Array.from({ length: PLAYERS }, (_, i) => deviceOf(i + 1))];
  let done = 0;
  await inParallel(ids, async (deviceId) => {
    await post({ deviceId }, "leave");
    process.stdout.write(`\r${++done}/${ids.length} removed`);
  });
  console.log(`\nDone: the made-up players are off ${SERVER}.`);
  await vite.close();
  process.exit(0);
}

// The two with a look of their own: near the top of the easiest leaderboards (a fixed device each, so
// seeding again doesn't add them twice)
// (behind: how far behind each leaderboard's best score, 1.1: 10% slower)
const special = async (deviceId, name, behind, more = {}) => {
  const boards = BOARDS.filter((b) => b.difficulty <= 5);
  const scoreOf = (b) => Math.round(b.difficulty * TOP_PER_MOVE * behind);
  const games = boards.flatMap((b, n) => Array.from({ length: 5 }, (_, i) => {
    const g = game(name.split(" ")[0], n * 5 + i, b, Date.now() - (60 - n * 5 - i) * 60_000);
    return g.won ? { ...g, time: scoreOf(b) } : g;
  }));
  const bests = Object.fromEntries(boards.map((b) => [`${b.mode}-${b.difficulty}`, scoreOf(b)]));
  await post({ deviceId, name, scores: bests, bests, games, ...more });
};
await special("seed-device-master", "Max Diamond", 1.1, { bonusStars: ALL_BONUS_STARS });
await special("seed-device-tester", "Tsjonge Dapper", 1.2);
const code = await post({ deviceId: "seed-device-tester", code: "test1" }, "code");
if (!code.ok) throw new Error(`Tsjonge Dapper's test code was refused: ${code.reason}`);
console.log("Max Diamond (every bonus star) and Tsjonge Dapper (a tester) are on the leaderboards.");

// A player, before their scores are scaled (below): the leaderboards they play, the easy ones more
// often, and on each how slow they are, as a multiple of that leaderboard's best: an overall
// skill (log-normally spread: most around the middle, some far better or worse), now and then a
// favourite leaderboard far better than their usual (a specialist), and some chance on each
function profile() {
  const boards = BOARDS.filter((b) => Math.random() < 0.75 - (b.difficulty - 4) * 0.07);
  const chosen = boards.length ? boards : [BOARDS[0]];
  const skill = Math.exp(0.55 * normal());
  const favourite = Math.random() < 0.15 ? pick(chosen) : undefined;
  const slow = Object.fromEntries(chosen.map((b) => [`${b.mode}-${b.difficulty}`,
    skill * (b === favourite ? between(0.3, 0.55) : 1) * Math.exp(0.25 * normal())]));
  const bonusStars = Math.random() < BONUS_SHARE
    ? Math.min(ALL_BONUS_STARS - 1, Math.max(1, Math.round(-BONUS_MEAN * Math.log(1 - Math.random())))) : 0;
  return { name: `${pick(FIRST)} ${pick(LAST)}`.slice(0, NAME_MAX), chosen, slow, bonusStars };
}
const profiles = Array.from({ length: PLAYERS }, profile);
// (each leaderboard scaled so its fastest player's best is its number times 1.5 s; the others
// that many times slower, up to the slowest score)
const fastest = {};
for (const p of profiles) for (const [id, v] of Object.entries(p.slow)) fastest[id] = Math.min(fastest[id] ?? Infinity, v);
const bestOf = (p, b) => {
  const id = `${b.mode}-${b.difficulty}`;
  return Math.round(Math.min(SLOWEST, b.difficulty * TOP_PER_MOVE * (p.slow[id] / fastest[id])));
};

let sent = 0;
let refused = 0;
let players = 0;
const started = Date.now();
await inParallel(Array.from({ length: PLAYERS }, (_, i) => i + 1), async (n) => {
  const p = profiles[n - 1];
  const { name, chosen } = p;
  const games = [];
  let when = Date.now() - between(1, 30) * 86_400_000;
  for (const board of chosen) {
    const count = Math.round(PLAYERS > MANY ? between(1, 4) : between(2, 30));
    for (let i = 0; i < count; i++) {
      when += between(1, 60) * 60_000; // (minutes apart, oldest first)
      const g = game(n, games.length, board, Math.min(when, Date.now() - 60_000));
      // (their games: their best once, the others slower)
      if (g.won) g.time = Math.round(Math.min(TIME_LIMIT - 1000, bestOf(p, board) * (i === 0 ? 1 : between(1, 1.8))));
      games.push(g);
    }
  }
  // Sent as their app would: the best on each leaderboard, the current score (a bit slower), the
  // bonus stars
  const bests = Object.fromEntries(chosen.map((b) => [`${b.mode}-${b.difficulty}`, bestOf(p, b)]));
  const scores = Object.fromEntries(chosen.map((b) => [`${b.mode}-${b.difficulty}`,
    Math.round(Math.min(TIME_LIMIT - 1000, bestOf(p, b) * between(1.05, 1.5)))]));
  const deviceId = deviceOf(n);
  for (let i = 0; i < games.length; i += 50) {
    const result = await post({ deviceId, name, scores, bests, bonusStars: p.bonusStars, games: games.slice(i, i + 50) });
    sent += result.accepted.length;
    refused += result.rejected.length;
  }
  process.stdout.write(`\r${++players}/${PLAYERS} players, ${sent} games sent${refused ? `, ${refused} refused` : ""}`);
});
console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s. Open the game at ${SERVER} and look at the leaderboards.`);
await vite.close();
