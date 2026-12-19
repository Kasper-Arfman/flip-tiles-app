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
// the game's own code), solved by the rules. The players' scores are spread evenly from 0:05
// to 4:55.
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
const FASTEST = 5_000; // ms: no game, and no score, faster than this
const SLOWEST = 295_000; // ms: the slowest score (the scores are spread evenly between the two)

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
const special = async (deviceId, name, score, more = {}) => {
  const boards = BOARDS.filter((b) => b.difficulty <= 5);
  const games = boards.flatMap((b, n) => Array.from({ length: 5 }, (_, i) => {
    const g = game(name.split(" ")[0], n * 5 + i, b, Date.now() - (60 - n * 5 - i) * 60_000);
    return g.won ? { ...g, time: score } : g;
  }));
  const scores = Object.fromEntries(boards.map((b) => [`${b.mode}-${b.difficulty}`, score]));
  await post({ deviceId, name, scores, games, ...more });
};
await special("seed-device-master", "Max Diamond", 6_000, { bonusStars: ALL_BONUS_STARS });
await special("seed-device-tester", "Tsjonge Dapper", 7_000);
const code = await post({ deviceId: "seed-device-tester", code: "test1" }, "code");
if (!code.ok) throw new Error(`Tsjonge Dapper's test code was refused: ${code.reason}`);
console.log("Max Diamond (every bonus star) and Tsjonge Dapper (a tester) are on the leaderboards.");

let sent = 0;
let refused = 0;
let players = 0;
const started = Date.now();
await inParallel(Array.from({ length: PLAYERS }, (_, i) => i + 1), async (n) => {
  const name = `${pick(FIRST)} ${pick(LAST)}`.slice(0, NAME_MAX);
  // The player's score, the same on every leaderboard they're on: spread evenly from 0:05 to
  // 4:55 over all players. It is sent as the score their app worked out (like a real app does),
  // and their games take about that long.
  const skill = Math.round(between(FASTEST, SLOWEST));
  // A few leaderboards each, the easy ones more often
  const boards = BOARDS.filter((b) => Math.random() < 0.75 - (b.difficulty - 4) * 0.07);
  const chosen = boards.length ? boards : [BOARDS[0]];
  const games = [];
  let when = Date.now() - between(1, 30) * 86_400_000;
  for (const board of chosen) {
    const count = Math.round(PLAYERS > MANY ? between(1, 4) : between(2, 30));
    for (let i = 0; i < count; i++) {
      when += between(1, 60) * 60_000; // (minutes apart, oldest first)
      const g = game(n, games.length, board, Math.min(when, Date.now() - 60_000));
      if (g.won) g.time = Math.round(Math.min(TIME_LIMIT - 1000, Math.max(FASTEST, skill * between(0.8, 1.2))));
      games.push(g);
    }
  }
  const scores = Object.fromEntries(chosen.map((b) => [`${b.mode}-${b.difficulty}`, skill]));
  const deviceId = deviceOf(n);
  for (let i = 0; i < games.length; i += 200) {
    const result = await post({ deviceId, name, scores, games: games.slice(i, i + 200) });
    sent += result.accepted.length;
    refused += result.rejected.length;
  }
  process.stdout.write(`\r${++players}/${PLAYERS} players, ${sent} games sent${refused ? `, ${refused} refused` : ""}`);
});
console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s. Open the game at ${SERVER} and look at the leaderboards.`);
await vite.close();
