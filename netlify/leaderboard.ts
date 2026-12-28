// The online leaderboards of ranked mode: what the server does, apart from where it keeps its
// data (any key-value store: Netlify Blobs on the site, see blobStore.ts; a Map in the tests,
// see tests/unit/leaderboard.test.ts). Backups: backup.ts.
//
// A player is a device: the game makes a random id once (deviceId) and sends it with the
// player's name and games. Names are unique (capitals don't count): see takeName. The deviceId is never
// shown to anyone: players are stored under a hash of it, and a leaderboard only says which
// entry is "you" to the device that asks. Each entry has a public id instead (another hash), to
// report a name with.
//
//   POST   /api/ranked/games        { deviceId, name, games, scores, bests, counts, bonusStars, mastered, hero }  -> { accepted, rejected, rewards, name }
//   GET    /api/ranked/leaderboard?board=overall|moves-5|bonus&deviceId=...&offset=0&limit=25
//                                    -> { board, entries, me, players, updated }
//          (a page: `limit` entries, at most 100, from place offset + 1; without them the top 100)
//   POST   /api/ranked/name         { deviceId, name } -> { ok, name } or { ok: false, reason: "taken" | "offensive" }
//          (joining, or a new name: only a name no one else has)
//   GET    /api/ranked/player?id=...[&deviceId=...] -> { id, medals: [{ board, place, value }], scores: { board: best },
//          bonus?, points?, myPoints? }  (a player's medals, best scores, bonus stars and overall points; myPoints: yours)
//   POST   /api/ranked/report       { deviceId, id }  -> { ok }   (a name reported as offensive)
//   POST   /api/ranked/leave        { deviceId }      -> { ok }   (the player and their games deleted)
//   POST   /api/ranked/code         { deviceId, code } -> { ok, reward } or { ok: false, reason }  (a promo code)
//   POST   /api/ranked/code/remove  { deviceId } -> { ok }  (only while testing: the player's rewards gone)
//   GET    /api/ranked/admin/codes, POST { reward, names or count, uses, days }  (list the promo codes, make new ones)
//   POST   /api/ranked/admin/codes/remove { code }  (the code gone, and its reward from everyone who has it)
//   GET    /api/ranked/admin/looks, POST { player, remove }  (who has a look; take one player's away, or give it back)
//   GET    /api/ranked/admin/reports                 (with the admin token: see below)
//   POST   /api/ranked/admin/hide   { id }, /admin/show { id }
//   GET    /api/ranked/admin/backups, POST /admin/restore { date }  (the backups: backup.ts)
//
// Two kinds of work, kept apart:
//   - The requests (handle) only collect and serve. Sending games writes that player's small file,
//     their games as a new file of their own, and their new summary in the queue. Reading a
//     leaderboard reads one file that is ready to send.
//   - The workhorse (rebuild, every minute: functions/ranked-rebuild.mts) works through the queue:
//     each player's latest summary goes into the summary of every player (the index), every
//     leaderboard is worked out from it and stored, and only then are the summaries it handled
//     deleted. It stops after BUDGET_MS: what is left waits for the next run (a backlog, never a
//     loss). With an empty queue it reads one small file and stops.
//
// Every game is checked again here (src/ranked/rules.ts, checkGame): the board is of the stated
// difficulty, a win is a real solve by the rules, in a time a human can make. What can't be
// checked is the time itself: a changed app could send made-up times. That is the limit of a
// game that plays offline.
//
// A leaderboard ranks the players' best scores (the lowest they ever had there), as their apps
// report them (Player.bests), so it is the same as in the game; it counts only on a leaderboard
// where this server has a real game of theirs, and only as a time from 0:00 to 5:00. A changed
// app could report a better score than its games earned: the price of showing exactly the game's
// own score.
//
// One leaderboard isn't ranked games: "bonus", the stars a player earned on the bonus levels, as
// their app reports them (Player.bonusStars; most first, only players with at least one). It
// can't be checked (the levels are played offline, nothing of them is sent). It counts towards
// the overall leaderboard as one leaderboard more (see rank).
import {
  ALL_BOARDS, ALL_BONUS_STARS, NAME_MAX, TIME_LIMIT, checkGame, pointsAt, statsOf, unlockDifficulty,
  type BoardId, type GameRecord,
} from "../src/ranked/rules";
import { HIDDEN_NAME, cleanName, isOffensive } from "../src/ranked/names";
import type { RankedMode } from "../src/ranked/puzzles";

export { cleanName, pointsAt };

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  // (the compact files: see pack)
  getBytes(key: string): Promise<Uint8Array | null>;
  setBytes(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  // Write only if there is nothing under the key yet: whether it was written (two players taking
  // the same name at the same moment: only one gets it)
  claim(key: string, value: string): Promise<boolean>;
}

// What is stored where (* compact: packed, see pack):
//   players/<hash>          a player: name, scores, number of games, bonus stars (small: no games)
//   games/<hash>/<time>     * a batch of their games, as sent (written once, never changed)
//   queue/<hash>/<time>     a player's summary as it is now (or { gone: true }), for the workhorse
//   queue/moderation/<time> a mark: names hidden or shown, looks changed: rank again
//   players-index           * every player in short (name, per leaderboard the best and games, bonus
//                           stars): the workhorse's own
//   lb/<board>              * a leaderboard in full, every player (for "you" and any page)
//   view/<board>            its top VIEW, ready to send: what most requests read
//   status                  the workhorse's state: how far along a conversion is (tiny: read every run)
//   lock                    a run of the workhorse is busy (see rebuild)
//   names/<name>            a name taken (in small letters, see nameKey): the hash of the player who has it
//   reports/<id>            the reports on a player's name (by public id)
//   codes/<code>            a promo code (see Code)
//   rewards/<reward>/<hash> a player who has that reward, and the code it came from
//   plain/<hash>            a player whose looks you took away (admin/looks), a master's too
//   hidden/<id>             a hidden name: shown as "Player" for as long as the player keeps it
//   live-players            * (a test deploy only: the live site's players, see LiveView)
// Players stored before this layout (players/<hash> with all their games in it) are converted:
// when they next send games, and by the workhorse (see the status's reindex).
const QUEUE = "queue/";
const MODERATION = "moderation";
const INDEX = "players-index";
const STATUS = "status";
const lbKey = (board: BoardId) => `lb/${board}`;
const viewKey = (board: BoardId) => `view/${board}`;
const gamesKey = (hash: string) => `games/${hash}/`;

// --- compact files -----------------------------------------------------------------------------
// JSON, gzipped: a tenth of the size, so the big files (the index, the leaderboards, the games) are
// quick to read and write. Not for people to read: the admin requests and the backups do that.
export async function pack(value: unknown): Promise<Uint8Array> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function unpack<T>(bytes: Uint8Array): Promise<T> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}
async function readPacked<T>(store: KeyValueStore, key: string): Promise<T | null> {
  const bytes = await store.getBytes(key);
  return bytes ? unpack<T>(bytes) : null;
}
const writePacked = async (store: KeyValueStore, key: string, value: unknown) => store.setBytes(key, await pack(value));

// --- players -----------------------------------------------------------------------------------

interface Player {
  name: string;
  games: number; // how many games are stored (games/<hash>/...)
  played?: BoardId[]; // the leaderboards where this server has a game of theirs
  first?: number; // when their first game was played (ms since 1970): of the same name, the first keeps it
  // The best scores (ms) the player's app reports, per leaderboard: the leaderboards rank by these.
  // An older app sends none: then its current score when lower, or the best of their games as
  // worked out here (statsOf).
  bests?: Partial<Record<BoardId, number>>;
  // The number of games the player's app counts, per leaderboard: shown, so the games on the
  // leaderboard are the ones in the game (also when games were lost on the way here). Not checked:
  // nothing is won by a higher count.
  counts?: Partial<Record<BoardId, number>>;
  // The stars the player earned on the bonus levels, as their app reports them (the "bonus"
  // leaderboard)
  bonusStars?: number;
  // When the server first heard of that number (its own clock, ms since 1970): of players with as many,
  // the first one there ranks higher. None: from before this was kept, so before all others.
  bonusAt?: number;
  // The stages the player mastered (every bonus star of the stage), by difficulty, as their app
  // reports them: the master's look on the leaderboards those stages open (rules.ts,
  // unlockDifficulty). Not checked, like the bonus stars.
  mastered?: number[];
  // Digamma beaten, as the app reports it (a Flip Hero: the gold look). Not checked either.
  hero?: boolean;
}

// A player as stored before the games had files of their own (see readPlayer)
interface OldPlayer {
  name: string;
  games: GameRecord[];
  scores?: Partial<Record<BoardId, number>>;
  bests?: Partial<Record<BoardId, number>>;
  counts?: Partial<Record<BoardId, number>>;
  bonusStars?: number;
  bonusAt?: number;
}

// A number of bonus stars as an app reports it (far more than the game has, as a sanity limit)
const MAX_BONUS_STARS = 100_000;
const validBonus = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_BONUS_STARS;
// A list of mastered stages as an app reports it: difficulties (a sanity limit on both)
const validMastered = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length <= 50 && v.every((d) => Number.isInteger(d) && d >= 1 && d <= 50);

// A score as an app reports it: a time from 0:00 to 5:00
const validScore = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= TIME_LIMIT;
// A number of games as an app reports it
const validCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1_000_000;

// A game in a batch file: [id, mode, difficulty, board, moves, time, won (1/0), playedAt]
type PackedGame = [string, RankedMode, number, number, number[], number, 0 | 1, number];
const packGame = (g: GameRecord): PackedGame => [g.id, g.mode, g.difficulty, g.board, g.moves, g.time, g.won ? 1 : 0, g.playedAt];
const unpackGame = ([id, mode, difficulty, board, moves, time, won, playedAt]: PackedGame): GameRecord =>
  ({ id, mode, difficulty, board, moves, time, won: won === 1, playedAt });

// Every game of a player, each once (a batch sent again, when the app didn't hear the answer, is
// stored twice), oldest first
export async function gamesOf(store: KeyValueStore, hash: string): Promise<GameRecord[]> {
  const all = new Map<string, GameRecord>();
  await each(await store.list(gamesKey(hash)), async (key) => {
    for (const g of (await readPacked<PackedGame[]>(store, key)) ?? []) all.set(g[0], unpackGame(g));
  });
  return [...all.values()].sort((a, b) => a.playedAt - b.playedAt);
}

const randomPart = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("");
// (a time that sorts as text: the queue is worked through in order)
const stamp = (now: number) => `${String(now).padStart(15, "0")}-${randomPart()}`;

async function storeGames(store: KeyValueStore, hash: string, games: GameRecord[], now: number) {
  if (games.length) await writePacked(store, `${gamesKey(hash)}${stamp(now)}`, games.map(packGame));
}

// A player as stored; one stored the old way (all their games in it) is converted first: their
// games into a batch file, and the rest as a player now is
async function readPlayer(store: KeyValueStore, hash: string, now: number): Promise<Player | null> {
  const text = await store.get(`players/${hash}`);
  if (!text) return null;
  const stored = JSON.parse(text) as Player | OldPlayer;
  if (!Array.isArray(stored.games)) return stored as Player;
  const old = stored as OldPlayer;
  await storeGames(store, hash, old.games, now);
  const player: Player = {
    name: old.name, games: old.games.length,
    ...(old.bonusStars !== undefined ? { bonusStars: old.bonusStars } : {}),
    ...(old.bonusAt !== undefined ? { bonusAt: old.bonusAt } : {}),
  };
  fillFromGames(player, old.games, old.bests ?? {}, old.scores ?? {}, old.counts ?? {});
  await store.set(`players/${hash}`, JSON.stringify(player));
  return player;
}

// The leaderboards played, the first game, and the best and count of every leaderboard the app
// didn't report, worked out from all the player's games (appBests: reported bests, taken as they
// are; appScores: an older app's current scores, a best when lower)
function fillFromGames(
  player: Player, games: GameRecord[],
  appBests: Partial<Record<BoardId, number>>, appScores: Partial<Record<BoardId, number>>, appCounts: Partial<Record<BoardId, number>>,
) {
  const stats = statsOf(games);
  player.bests ??= {};
  player.counts ??= {};
  for (const [id, s] of Object.entries(stats) as [BoardId, NonNullable<(typeof stats)[BoardId]>][]) {
    if (validScore(appBests[id])) player.bests[id] = appBests[id];
    else player.bests[id] = Math.min(s.best, validScore(appScores[id]) ? appScores[id]! : Infinity, player.bests[id] ?? Infinity);
    player.counts[id] = validCount(appCounts[id]) ? appCounts[id]! : s.games;
  }
  player.played = Object.keys(stats) as BoardId[];
  if (games.length) player.first = Math.min(...games.map((g) => g.playedAt));
}

// --- the queue: what the workhorse works through ------------------------------------------------

// A player in short, as the index keeps them: per leaderboard [best score, games], and their bonus stars
interface Summary {
  id: string; // public id
  name: string;
  boards: Partial<Record<BoardId, [number, number]>>;
  bonus?: number;
  bonusAt?: number; // see Player.bonusAt
  first?: number; // see Player.first
  mastered?: number[]; // see Player.mastered (none: none mastered, or an older app)
  hero?: true; // see Player.hero
}

async function summaryOf(hash: string, player: Player): Promise<Summary> {
  const boards: Summary["boards"] = {};
  for (const id of player.played ?? []) {
    // (a leaderboard no longer in the game, e.g. a difficulty taken out, isn't shown)
    if (!ALL_BOARDS.includes(id)) continue;
    const best = player.bests?.[id];
    const count = player.counts?.[id];
    if (validScore(best) && validCount(count)) boards[id] = [best, count];
  }
  // (also a name stored before names were checked)
  const name = cleanName(player.name);
  const bonus = validBonus(player.bonusStars) && player.bonusStars > 0 ? player.bonusStars : undefined;
  return {
    id: await publicId(`players/${hash}`), name: isOffensive(name) ? HIDDEN_NAME : name, boards,
    ...(bonus ? { bonus, bonusAt: player.bonusAt } : {}),
    ...(player.first !== undefined ? { first: player.first } : {}),
    ...(player.mastered?.length ? { mastered: player.mastered } : {}),
    ...(player.hero ? { hero: true as const } : {}),
  };
}

const enqueue = async (store: KeyValueStore, hash: string, now: number, value: Summary | { gone: true }) =>
  store.set(`${QUEUE}${hash}/${stamp(now)}`, JSON.stringify(value));
// (names hidden or shown, looks given or taken: the leaderboards worked out again)
const rerank = (store: KeyValueStore, now: number) => store.set(`${QUEUE}${MODERATION}/${stamp(now)}`, "{}");

// --- names: each one only once -------------------------------------------------------------
// A name belongs to one player (capitals don't count: "sam" is Sam's). Not the hidden name
// ("Player", which many have) or Peter's. A player gives theirs back when they take another one,
// or leave.
const NAMES = "names/";
const nameKey = (name: string) => `${NAMES}${encodeURIComponent(name.toLowerCase())}`;
const RESERVED = () => new Set([HIDDEN_NAME.toLowerCase(), PETER_NAME.toLowerCase()]);

// Give the player (hash) this name: false when it is someone else's
async function takeName(store: KeyValueStore, hash: string, name: string): Promise<boolean> {
  if (RESERVED().has(name.toLowerCase())) return false;
  const key = nameKey(name);
  return (await store.claim(key, hash)) || (await store.get(key)) === hash;
}

async function releaseName(store: KeyValueStore, hash: string, name: string) {
  if (!name || RESERVED().has(name.toLowerCase())) return;
  const key = nameKey(name);
  if ((await store.get(key)) === hash) await store.delete(key);
}

// A free name like this one, taken for the player: "Sam 2", "Sam 3", ... (cut to fit)
async function freeName(store: KeyValueStore, hash: string, name: string): Promise<string> {
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = `${name.slice(0, NAME_MAX - suffix.length).trimEnd()}${suffix}`;
    if (await takeName(store, hash, candidate)) return candidate;
  }
}

// The player's name changed to `name` (clean, not offensive): false, and nothing changed, when
// someone else has it. With `orFree` (games sent: an older app's player can't be asked for another
// name, only the app's /name asks first) a new player then gets a free one like it (freeName).
async function setName(store: KeyValueStore, hash: string, player: Player, name: string, orFree = false): Promise<boolean> {
  if (name === player.name) return true;
  if (await takeName(store, hash, name)) {
    if (player.name.toLowerCase() !== name.toLowerCase()) await releaseName(store, hash, player.name);
    player.name = name;
    return true;
  }
  if (orFree && !player.name) player.name = name === HIDDEN_NAME ? HIDDEN_NAME : await freeName(store, hash, name);
  return false;
}

// --- promo codes -----------------------------------------------------------------------------

// Promo codes, entered on the app's debug screen, each worth a reward. Made by
// scripts/promo-codes.mjs (the admin). The rewards there are:
//   tester   the player's name is underlined on every leaderboard
// For another one: add it here, do what it gives (as `testers` below, or in the app: screens/ranked/,
// hasReward), and give it a line in the app's answers (src/screens/debug.ts).
export const REWARDS = ["tester"] as const;
export type Reward = (typeof REWARDS)[number];
const rewardKey = (reward: Reward, hash = "") => `rewards/${reward}/${hash}`;

// `until` is the last moment to enter a code for the first time: its reward never ends, and a code in
// use still works after it (who resets their ranked progress is a new player, whose app enters it
// again by itself).
interface Code {
  reward: Reward;
  until: number; // ms since 1970
  uses: number; // on how many devices at the same time
  by: string[]; // the players (hashes) who have it
  used?: true; // entered at least once
  for?: string; // who you made it for (only you see this)
}
const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // (none that look alike: 0 O, 1 I L)
// As typed, with or without dashes, spaces and capitals -> as stored
const cleanCode = (code: unknown) => (typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) : "");
const newCode = () => `FLIP${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("")}`;
const showCode = (code: string) => code.match(/.{1,4}/g)!.join("-");
// For testing: test1 to test100 always work, for anyone and as often as you like, but only where
// Options.testing says so: never on the live site
const TEST_CODE = /^TEST([1-9]\d?|100)$/;
const PLAIN = "plain/";
const plainOf = async (store: KeyValueStore) => (await store.list(PLAIN)).map((k) => k.slice(PLAIN.length));
const testersOf = async (store: KeyValueStore) =>
  (await store.list(rewardKey("tester"))).map((k) => k.slice(rewardKey("tester").length));

// --- the numbers -----------------------------------------------------------------------------

const TOP = 100; // entries in a page at most
const VIEW = 100; // entries in a leaderboard's view (view/<board>): pages within it need nothing else
const MAX_GAMES_PER_REQUEST = 200;
const MAX_GAMES_PER_PLAYER = 20_000;
const CACHE_MS = 20_000; // a stored leaderboard is read again at most this often (per server)
export const REPORTS_TO_HIDE = 3; // different players reporting a name hide it for everyone
const BATCH = 50; // storage reads or writes at the same time
// The workhorse stops taking on more work after this (a scheduled function gets 30 seconds): the
// rest waits for the next run
const BUDGET_MS = 20_000;

const validId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{8,64}$/.test(id);
const validPublicId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{16}$/.test(id);

const PLAYER_KEY = /^players\/[0-9a-f]{64}$/;

const sha256 = async (text: string) => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const playerHash = async (deviceId: string) => sha256(`flip-tiles:${deviceId}`);
// The id a player is known by on the leaderboards (no way back to their key or device)
const publicId = async (key: string) => (await sha256(`flip-tiles-public:${key}`)).slice(0, 16);

// Do something for every item, BATCH at a time
async function each<T>(items: T[], f: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += BATCH) await Promise.all(items.slice(i, i + BATCH).map(f));
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      // The apps ask from their own origin (https://localhost, capacitor://localhost)
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    },
  });

// --- the workhorse: the leaderboards worked out ----------------------------------------------

interface Index {
  players: Record<string, Summary>; // by hash
}

// The workhorse's state, read on every run (so it is tiny)
interface Status {
  ranking: number; // the RANKING the stored leaderboards were worked out with
  // Every player's summary put in the queue again, from their file (after this layout came, or a
  // restore): the last player done so far ("" for none yet). None: nothing to do.
  reindex?: string;
  // The names from before they were unique (see takeNames): how many are done. None: all done.
  names?: number;
}

// The way the leaderboards are worked out (rank): one more whenever it changes, so the next run
// works them all out again at once (else the stored ones, made the old way, would stay until
// someone plays). 2: points and medals; 3: the bonus stars counting overall too; 4: the score's
// rate from 25% down to 10% over the first 50 games (scoreRate); 5: Peter counts as a player for
// the points, POINTS_CURVE from 4 to 4.394, and the score's rate from 40% down to 10% over the
// first 15 games; 6: the looks of a name (tester, master); 7: the best scores, not the current ones;
// 8: the master's look per leaderboard (the stage that opens it mastered); 9: the Flip Hero's look.
const RANKING = 9;

// A test deploy shows the live site's players too (functions/ranked.mts: live), so a new version
// of the ranking can be judged on the real leaderboards before it goes live. Read from the live
// store's index, never written there: kept in the test store (LIVE), read again at most once every
// LIVE_MS. A player who also played on the test deploy shows with their test games.
interface LiveView {
  at: number; // when the live players were last read
  players: Record<string, Summary>; // by hash
  hidden: [string, string][]; // the live site's hidden names: [public id, name]
  testers?: string[]; // the live site's testers (hashes)
  plain?: string[]; // and its players without their looks
}
const LIVE = "live-players"; // (not "live-view": the layout before kept that as plain JSON)
const LIVE_MS = 60_000;

async function readLive(live: KeyValueStore, now: number): Promise<LiveView> {
  const index = await readPacked<Index>(live, INDEX);
  const hidden: [string, string][] = [];
  await each(await live.list("hidden/"), async (key) => {
    const h = await live.get(key);
    if (h) hidden.push([key.slice("hidden/".length), JSON.parse(h).name]);
  });
  return { at: now, players: index?.players ?? {}, hidden, testers: await testersOf(live), plain: await plainOf(live) };
}

// A row of a stored leaderboard. k: the player's hash (never sent: only to find "me")
interface Row {
  k: string;
  id: string;
  name: string;
  value: number; // see Entry
  games: number;
  medals?: Medals; // overall: see Entry
  tester?: true; // see Entry
  master?: true; // see Entry
  hero?: true; // see Entry
}
// A row as stored (lb/<board>): [hash, public id, name, value, games, medals or 0, looks: 1 tester, 2 master, 4 hero]
type PackedRow = [string, string, string, number, number, Medals | 0, number];
const packRow = (r: Row): PackedRow => [r.k, r.id, r.name, r.value, r.games, r.medals ?? 0, (r.tester ? 1 : 0) | (r.master ? 2 : 0) | (r.hero ? 4 : 0)];
const unpackRow = ([k, id, name, value, games, medals, looks]: PackedRow): Row => ({
  k, id, name, value, games, ...(medals ? { medals } : {}), ...(looks & 1 ? { tester: true } : {}), ...(looks & 2 ? { master: true } : {}), ...(looks & 4 ? { hero: true } : {}),
});

export interface Entry {
  rank: number;
  id: string; // the player's public id (to report their name with)
  name: string;
  value: number; // a leaderboard: the best score (ms, see statsOf); overall: the points, 0 to 100 (see pointsAt); bonus: the stars
  games: number; // (bonus: 0)
  me: boolean;
  medals?: Medals; // overall: the player's golds, silvers and bronzes (1st, 2nd and 3rd places)
  tester?: true; // has the reward "tester": the app underlines the name
  // The app gives the name a look of its own (blue): on a mode's leaderboard, the player mastered
  // the stage that opens it; overall and bonus stars: has every bonus star there is (see rank)
  master?: true;
  // A Flip Hero's (gold): Digamma beaten, on every leaderboard, where the name isn't a master's
  hero?: true;
}

// The overall ranking: points (pointsAt, in src/ranked/rules.ts: the app shows them too), 0 to 100, smooth in a player's place. On each leaderboard a player
// at place r of N players (Peter, always last, counts as one) earns, with x = (r - 1) / (N - 1) from 0 (1st)
// to 1 (last):  (e^(-POINTS_CURVE x) - e^(-POINTS_CURVE)) / (1 - e^(-POINTS_CURVE)),  from 1 (1st) to 0
// (last, so Peter: every real player earns more; not on the bonus stars, which have no Peter); alone on a leaderboard: 1. POINTS_CURVE sets the curve: near 0 it is straight (each place
// the same), larger gives the top places more. At 4.394: the middle of a leaderboard earns 0.10, the top
// quarter 0.33, the top 10% 0.64. A place more or less changes little: no jumps. Overall: the average
// over all leaderboards that have real players, one not played counting 0 (so 100: 1st everywhere;
// playing one more never costs points). Medals are simply the 1st, 2nd
// and 3rd places of each leaderboard (golds, silvers, bronzes, counted overall: shown, but the
// points decide the order).
// (Worked out in full each time: a player's points depend on everyone's places and on the number of
// players, so one new player changes them all. From the index that is quick: sorting 10,000 players
// takes milliseconds; the time goes into reading and writing the files.)
export type Medals = [number, number, number]; // how many golds, silvers, bronzes

// A leaderboard's view (view/<board>): its top, ready to send
interface View {
  updated: number; // ms since 1970
  players: number;
  entries: Entry[]; // (me: always false)
}

export const PETER_NAME = "Peter Pathetic";
const PETER_ID = "0000000000000000";
const PETER: Row = { k: "made-up/peter-pathetic", id: PETER_ID, name: PETER_NAME, value: TIME_LIMIT, games: 0 };

// All the leaderboards at once, from the index (hidden: the names hidden, by public id; testers, and plain, the
// players whose looks were taken away: hashes)
function rank(index: Index, hidden: Map<string, string>, testers: Set<string>, plain: Set<string>): Map<BoardId, Row[]> {
  const boards = new Map<BoardId, (Row & { score: number })[]>();
  for (const id of ALL_BOARDS) boards.set(id, []);
  for (const [k, p] of Object.entries(index.players)) {
    const name = hidden.get(p.id) === p.name ? HIDDEN_NAME : p.name;
    for (const [id, [score, games]] of Object.entries(p.boards) as [BoardId, [number, number]][]) {
      boards.get(id)?.push({ k, id: p.id, name, value: score, games, score });
    }
  }
  // Peter Pathetic, a made-up player on every leaderboard with the worst score there is (and no
  // games, so a real player with the same score still ranks above him): no leaderboard is empty
  for (const list of boards.values()) list.push({ ...PETER, score: TIME_LIMIT });
  // A leaderboard: the lowest score first (more games first when equal)
  for (const list of boards.values()) list.sort((a, b) => a.value - b.value || b.games - a.games);

  // Bonus stars: every player with at least one, the most first (equal: who got there first;
  // both from before that was kept: by name, then id, so the order stays the same between rebuilds). No Peter: it's no contest of times, and an empty one
  // simply says so.
  const bonus: (Row & { at: number })[] = [];
  for (const [k, p] of Object.entries(index.players)) {
    if (!p.bonus) continue;
    bonus.push({ k, id: p.id, name: hidden.get(p.id) === p.name ? HIDDEN_NAME : p.name, value: p.bonus, games: 0, at: p.bonusAt ?? 0 });
  }
  bonus.sort((a, b) => b.value - a.value || a.at - b.at || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  // Overall: by points (see pointsAt), the most first; equal points: the lowest average score.
  // Every ranked leaderboard counts, and the bonus stars as one more (its places as on the others:
  // most stars first). Medals: the 1st, 2nd and 3rd places. Peter comes last, with no points.
  const players = new Map<string, Row & { score: number; boards: number; medals: Medals }>();
  let played = 0; // (the leaderboards with players: the average is over these)
  const count = (list: Row[], timed: boolean) => {
    if (list.some((row) => row.k !== PETER.k)) played++;
    list.forEach((row, i) => {
      if (row.k === PETER.k) return;
      const p = players.get(row.k) ?? { ...row, value: 0, games: 0, score: 0, boards: 0, medals: [0, 0, 0] };
      p.value += pointsAt(i + 1, list.length);
      if (i < 3) p.medals[i]++;
      // (the average score, for equal points: of the timed leaderboards only)
      if (timed) {
        p.games += row.games;
        p.score += row.value;
        p.boards++;
      }
      players.set(row.k, p);
    });
  };
  for (const list of boards.values()) count(list, true);
  count(bonus, false);
  const overall = [...players.values()].map((p) => ({ ...p, value: 100 * p.value / played }));
  // (no timed leaderboard: an average of the worst there is, so behind the others when equal)
  const average = (p: { score: number; boards: number }) => (p.boards ? p.score / p.boards : TIME_LIMIT);
  overall.sort((a, b) => b.value - a.value || average(a) - average(b));

  // The master's look: on a mode's leaderboard, who mastered the stage that opens it (or has every
  // bonus star); on the overall and bonus stars leaderboards, only who has every bonus star
  const result = new Map<BoardId, Row[]>();
  const row = (board: BoardId) => ({ k, id, name, value, games }: Row): Row => {
    const looks = !plain.has(k);
    const p = index.players[k];
    const all = (p?.bonus ?? 0) >= ALL_BONUS_STARS;
    const [mode, difficulty] = board.split("-");
    const stage = difficulty === undefined ? undefined : unlockDifficulty(mode as RankedMode, Number(difficulty));
    const master = all || (stage !== undefined && (p?.mastered ?? []).includes(stage));
    return {
      k, id, name, value, games,
      ...(looks && testers.has(k) ? { tester: true as const } : {}),
      ...(looks && master ? { master: true as const } : {}),
      ...(looks && !master && p?.hero ? { hero: true as const } : {}),
    };
  };
  for (const [id, list] of boards) result.set(id, list.map(row(id)));
  result.set("overall", [...overall.map((p) => ({ ...row("overall")(p), medals: p.medals })), { ...PETER, value: 0, medals: [0, 0, 0] }]);

  result.set("bonus", bonus.map(row("bonus")));
  return result;
}

// An entry as sent (me: whether it is the asking player's)
const entryOf = (r: Row, i: number, me = false): Entry => ({
  rank: i + 1, id: r.id, name: r.name, value: r.value, games: r.games, me,
  ...(r.medals ? { medals: r.medals } : {}),
  ...(r.tester ? { tester: true as const } : {}),
  ...(r.master ? { master: true as const } : {}),
  ...(r.hero ? { hero: true as const } : {}),
});

// The workhorse, every minute (functions/ranked-rebuild.mts; the local test server and test
// deploys: before each leaderboard is read). In this order, each step stopping when BUDGET_MS is
// used up (the rest is for the next run):
//   1. (only after this layout came, or a restore) every player's summary put in the queue again
//      (reindexPlayers);
//   2. the queue: each player's latest summary into the index;
//   3. (only once) the names from before they were unique (takeNames);
//   4. every leaderboard worked out and stored, the index stored, and only then the handled part of
//      the queue deleted: a run cut off halfway leaves it to be handled again (each summary is
//      the whole player, so handling one twice changes nothing).
// Nothing in the queue and nothing to convert: one small file read, and done.
// One run at a time (the schedule, and a request that finds no leaderboards yet, may start one at
// the same moment): two runs would each read the index before the other stored it, and the one
// storing last would leave out what the other handled. A run that finds another one busy does
// nothing. (The lock of a run that crashed is taken over after LOCK_MS.)
export async function rebuild(
  store: KeyValueStore, now = Date.now(),
  options: { live?: KeyValueStore; budget?: number } = {},
): Promise<{ changed: number; waiting: number; busy?: true }> {
  // (nothing to do: no lock needed; one small file and a list read)
  const status: Status | null = JSON.parse((await store.get(STATUS)) ?? "null");
  if (status && status.ranking === RANKING && status.reindex === undefined && status.names === undefined && !options.live &&
    !(await store.list(QUEUE)).length) return { changed: 0, waiting: 0 };
  if (!(await lock(store))) return { changed: 0, waiting: 0, busy: true };
  try {
    return await work(store, now, options);
  } finally {
    await store.delete(LOCK);
  }
}

const LOCK = "lock";
const LOCK_MS = 60_000;
async function lock(store: KeyValueStore): Promise<boolean> {
  if (await store.claim(LOCK, String(Date.now()))) return true;
  if (Date.now() - Number(await store.get(LOCK)) < LOCK_MS) return false;
  await store.delete(LOCK); // (left by a run that crashed)
  return store.claim(LOCK, String(Date.now()));
}

async function work(store: KeyValueStore, now: number, { live, budget = BUDGET_MS }: { live?: KeyValueStore; budget?: number }) {
  const deadline = Date.now() + budget;
  const time = () => Date.now() < deadline;
  const status: Status = JSON.parse((await store.get(STATUS)) ?? "null") ?? { ranking: 0, reindex: "", names: 0 };
  const before = JSON.stringify(status);
  if (status.reindex !== undefined) await reindexPlayers(store, status, now, time);
  let queued = (await store.list(QUEUE)).sort();
  // A test deploy: the live site's players, read again when it's time (see LiveView)
  let view: LiveView | null = null;
  let viewChanged = false;
  if (live) {
    view = await readPacked<LiveView>(store, LIVE);
    if (!view || now - view.at > LIVE_MS) {
      view = await readLive(live, now);
      await writePacked(store, LIVE, view);
      viewChanged = true;
    }
  }
  const namesDue = status.reindex === undefined && status.names !== undefined;
  if (!queued.length && status.ranking === RANKING && !viewChanged && !namesDue && before === JSON.stringify(status)) {
    return { changed: 0, waiting: 0 };
  }

  const index: Index = (await readPacked<Index>(store, INDEX)) ?? { players: {} };
  // The queue, by player: only the latest summary of each counts; all of theirs are handled with it
  const byPlayer = new Map<string, string[]>();
  for (const key of queued) {
    const hash = key.slice(QUEUE.length, key.indexOf("/", QUEUE.length));
    byPlayer.set(hash, [...(byPlayer.get(hash) ?? []), key]);
  }
  const handled: string[] = [];
  const players = [...byPlayer];
  for (let i = 0; i < players.length && time(); i += BATCH) {
    await Promise.all(players.slice(i, i + BATCH).map(async ([hash, keys]) => {
      if (hash !== MODERATION) {
        const text = await store.get(keys[keys.length - 1]);
        const s: (Summary & { gone?: undefined }) | { gone: true } | null = text ? JSON.parse(text) : null;
        if (s?.gone) delete index.players[hash];
        else if (s) index.players[hash] = s;
      }
      handled.push(...keys);
    }));
  }
  queued = queued.filter((k) => !handled.includes(k));
  // (the names: only once every player is in the index)
  if (namesDue && !queued.length && status.names !== undefined) await takeNames(store, index, status, now, time);

  const hidden = new Map<string, string>();
  await each(await store.list("hidden/"), async (key) => {
    const h = await store.get(key);
    if (h) hidden.set(key.slice("hidden/".length), JSON.parse(h).name);
  });
  // (a test deploy: the live site's players too, see LiveView)
  for (const [id, name] of view?.hidden ?? []) if (!hidden.has(id)) hidden.set(id, name);
  const testers = new Set([...(await testersOf(store)), ...(view?.testers ?? [])]);
  const plain = new Set([...(await plainOf(store)), ...(view?.plain ?? [])]);
  const boards = rank(view ? { players: { ...view.players, ...index.players } } : index, hidden, testers, plain);
  await each([...boards], async ([id, rows]) => {
    await writePacked(store, lbKey(id), { updated: now, rows: rows.map(packRow) });
    await store.set(viewKey(id), JSON.stringify({
      updated: now, players: rows.length, entries: rows.slice(0, VIEW).map((r, i) => entryOf(r, i)),
    } satisfies View));
  });
  await writePacked(store, INDEX, index);
  status.ranking = RANKING;
  await store.set(STATUS, JSON.stringify(status));
  await each(handled, (key) => store.delete(key));
  forgetCache();
  return { changed: handled.length, waiting: queued.length };
}

// Every player's summary in the queue again, from their file (a player stored the old way is
// converted on the way: readPlayer). In the order of their keys, from where the last run stopped.
async function reindexPlayers(store: KeyValueStore, status: Status, now: number, time: () => boolean) {
  // Only real players (players/ + a hash): the local test server (`npm run serve`) on Windows
  // leaves half-written copies under other names, which would show the same player twice
  const keys = (await store.list("players/")).filter((k) => PLAYER_KEY.test(k) && k > `players/${status.reindex}`).sort();
  for (let i = 0; i < keys.length; i += BATCH) {
    if (!time()) return;
    const batch = keys.slice(i, i + BATCH);
    await Promise.all(batch.map(async (key) => {
      const hash = key.slice("players/".length);
      const player = await readPlayer(store, hash, now);
      if (player) await enqueue(store, hash, now, await summaryOf(hash, player));
    }));
    status.reindex = batch[batch.length - 1].slice("players/".length);
  }
  // Done. (What the layout before this one kept, now unused.)
  for (const prefix of ["changed/", "boards/"]) await each(await store.list(prefix), (k) => store.delete(k));
  await store.delete("index");
  await store.delete("live-view");
  delete status.reindex;
}

// Once: the names from before they were unique taken, the player with the earliest game first; who
// has the same name as someone before them gets a free one like it ("Sam 2"). From the index, in
// that order, from where the last run stopped (status.names: how many are done).
async function takeNames(store: KeyValueStore, index: Index, status: Status, now: number, time: () => boolean) {
  const order = Object.entries(index.players)
    .sort(([ha, a], [hb, b]) => (a.first ?? Infinity) - (b.first ?? Infinity) || ha.localeCompare(hb));
  for (let i = status.names!; i < order.length; i++) {
    if (!time()) return;
    const [hash, s] = order[i];
    status.names = i + 1;
    const name = cleanName(s.name);
    if (name === HIDDEN_NAME || isOffensive(name) || (await takeName(store, hash, name))) continue;
    const player = await readPlayer(store, hash, now);
    if (!player) continue;
    player.name = await freeName(store, hash, name);
    await store.set(`players/${hash}`, JSON.stringify(player));
    s.name = player.name;
  }
  delete status.names;
}

// --- requests --------------------------------------------------------------------------------

// The stored leaderboards and views this server read lately (see CACHE_MS)
const cache = new Map<string, { at: number; value: unknown }>();

export function forgetCache() {
  cache.clear();
}

async function cached<T>(key: string, now: number, read: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known && now - known.at < CACHE_MS) return known.value as T;
  const value = await read();
  cache.set(key, { at: now, value });
  return value;
}

// (none stored yet: the first request after this version goes online, before its first run: now, once)
async function readStored<T>(store: KeyValueStore, read: () => Promise<T | null>, now: number): Promise<T | null> {
  const value = await read();
  if (value) return value;
  await rebuild(store, now);
  return read();
}

const emptyRows = (id: BoardId): Row[] => (id === "bonus" ? [] : [{ ...PETER }]);

async function readBoard(store: KeyValueStore, id: BoardId, now: number): Promise<{ updated: number; rows: Row[] }> {
  return cached(lbKey(id), now, async () => {
    const stored = await readStored(store, () => readPacked<{ updated: number; rows: PackedRow[] }>(store, lbKey(id)), now);
    return stored ? { updated: stored.updated, rows: stored.rows.map(unpackRow) } : { updated: now, rows: emptyRows(id) };
  });
}

async function readView(store: KeyValueStore, id: BoardId, now: number): Promise<View> {
  return cached(viewKey(id), now, async () => {
    const text = await readStored(store, () => store.get(viewKey(id)), now);
    return text ? JSON.parse(text) : { updated: now, players: emptyRows(id).length, entries: emptyRows(id).map((r, i) => entryOf(r, i)) };
  });
}

// A player's row by public id: on the overall leaderboard (anyone with a ranked game), or else on
// the bonus stars (a player with bonus stars and no ranked games)
async function findRow(store: KeyValueStore, id: string, now: number): Promise<Row | undefined> {
  return (await readBoard(store, "overall", now)).rows.find((r) => r.id === id)
    ?? (await readBoard(store, "bonus", now)).rows.find((r) => r.id === id);
}

export interface Options {
  // Work the leaderboards out on every request, before answering: where no schedule runs (the
  // local test server, and test deploys: Netlify runs scheduled functions only on the live site)
  rebuildOnRead?: boolean;
  // The token for /admin/... (the Netlify environment variable RANKED_ADMIN_TOKEN): without one
  // there is no admin
  adminToken?: string;
  // The local test server or a test deploy: the test codes work (TEST_CODE), and rewards can be removed
  testing?: boolean;
  // A test deploy: the live site's store, to show its players too (read only: see LiveView)
  live?: KeyValueStore;
  // The backups (backup.ts): their dates, and a restore started (it runs as a background function)
  backups?: { dates(): Promise<string[]>; restore(date: string): Promise<void> };
}

export async function handle(request: Request, store: KeyValueStore, now = Date.now(), options: Options = {}): Promise<Response> {
  if (request.method === "OPTIONS") return json({});
  const path = new URL(request.url).pathname.replace(/^.*\/api\/ranked/, "");
  try {
    if (request.method === "POST" && path === "/games") {
      const body = await request.json();
      if (!validId(body?.deviceId) || !Array.isArray(body.games) || body.games.length > MAX_GAMES_PER_REQUEST) {
        return json({ error: "bad request" }, 400);
      }
      const hash = await playerHash(body.deviceId);
      const player: Player = (await readPlayer(store, hash, now)) ?? { name: "", games: 0 };
      // (an offensive name isn't kept: the app says so before sending, an older app doesn't. A name
      // someone else has isn't taken: the player keeps theirs, see setName; the answer says which)
      const name = cleanName(body.name);
      if (isOffensive(name)) {
        await releaseName(store, hash, player.name);
        player.name = HIDDEN_NAME;
      } else await setName(store, hash, player, name, true);
      // What the app reports (see Player): its bests, an older app's current scores, its counts
      const reported = (field: unknown, valid: (v: unknown) => boolean) => Object.fromEntries(
        Object.entries(field && typeof field === "object" ? field : {}).filter(([id, v]) => (ALL_BOARDS as string[]).includes(id) && valid(v)),
      ) as Partial<Record<BoardId, number>>;
      const appBests = reported(body.bests, validScore);
      const appScores = reported(body.scores, validScore);
      const appCounts = reported(body.counts, validCount);
      player.bests ??= {};
      player.counts ??= {};
      for (const [id, v] of Object.entries(appBests) as [BoardId, number][]) player.bests[id] = v;
      for (const [id, v] of Object.entries(appScores) as [BoardId, number][]) {
        if (!(id in appBests)) player.bests[id] = Math.min(v, player.bests[id] ?? Infinity);
      }
      for (const [id, v] of Object.entries(appCounts) as [BoardId, number][]) player.counts[id] = v;
      // ... and its bonus stars (see Player.bonusStars; not sent by older apps)
      if (validBonus(body.bonusStars) && body.bonusStars !== player.bonusStars) {
        player.bonusStars = body.bonusStars;
        player.bonusAt = now;
      }
      // ... and the stages they mastered (see Player.mastered; not sent by older apps)
      const mastered: unknown = body.mastered;
      if (validMastered(mastered)) player.mastered = [...new Set(mastered)].sort((a, b) => a - b);
      // ... and whether they beat Digamma (see Player.hero; not sent by older apps)
      if (typeof body.hero === "boolean") player.hero = body.hero;
      // The games: each checked, stored as a batch of their own (a game sent twice is kept twice,
      // and counted once: gamesOf)
      const seen = new Set<string>();
      const accepted: GameRecord[] = [];
      const ids: string[] = []; // (every game that passed: the app marks them sent)
      const rejected: { id: string; reason: string }[] = [];
      for (const game of body.games as GameRecord[]) {
        const reason = checkGame(game, now);
        if (reason) {
          rejected.push({ id: String(game?.id), reason });
          continue;
        }
        ids.push(game.id);
        if (seen.has(game.id)) continue;
        seen.add(game.id);
        const { id, mode, difficulty, board, moves, time, won, playedAt } = game;
        accepted.push({ id, mode, difficulty, board, moves, time, won, playedAt });
      }
      if (player.games + accepted.length > MAX_GAMES_PER_PLAYER) return json({ error: "too many games" }, 400);
      await storeGames(store, hash, accepted, now);
      player.games += accepted.length;
      const played = new Set(player.played ?? []);
      const fresh = new Set(accepted.map((g) => `${g.mode}-${g.difficulty}` as BoardId));
      for (const id of fresh) played.add(id);
      player.played = [...played];
      if (accepted.length) player.first = Math.min(player.first ?? Infinity, ...accepted.map((g) => g.playedAt));
      // A leaderboard whose best or count the app didn't report (an older app): worked out from all
      // their games (only then are they read)
      const missing = player.played.filter((id) => !(id in appBests && id in appCounts) &&
        (fresh.has(id) || player.bests![id] === undefined || player.counts![id] === undefined));
      if (missing.length) {
        const kept = { bests: { ...player.bests }, counts: { ...player.counts } };
        const all = await gamesOf(store, hash);
        fillFromGames(player, all, appBests, appScores, appCounts);
        // (the others as they were)
        for (const id of Object.keys(kept.bests) as BoardId[]) if (!missing.includes(id)) player.bests![id] = kept.bests[id];
        for (const id of Object.keys(kept.counts) as BoardId[]) if (!missing.includes(id)) player.counts![id] = kept.counts[id];
        player.played = [...new Set([...played, ...player.played])];
      }
      await store.set(`players/${hash}`, JSON.stringify(player));
      // (for the workhorse: this player as they are now)
      await enqueue(store, hash, now, await summaryOf(hash, player));
      // (rewards: what they have now, so the app notices one you took away)
      const plain = await store.get(PLAIN + hash);
      const rewards: Reward[] = [];
      for (const reward of REWARDS) if (!plain && (await store.get(rewardKey(reward, hash)))) rewards.push(reward);
      return json({ accepted: ids, rejected, rewards, name: player.name });
    }

    // Joining, or a new name: only one no one else has (see setName). Asked by the app before it
    // takes the name (or charges for a new one).
    if (request.method === "POST" && path === "/name") {
      const body = await request.json();
      if (!validId(body?.deviceId) || typeof body.name !== "string" || !body.name.trim()) return json({ error: "bad request" }, 400);
      const name = cleanName(body.name);
      if (isOffensive(name)) return json({ ok: false, reason: "offensive" });
      const hash = await playerHash(body.deviceId);
      const player: Player = (await readPlayer(store, hash, now)) ?? { name: "", games: 0 };
      if (!(await setName(store, hash, player, name))) return json({ ok: false, reason: "taken" });
      await store.set(`players/${hash}`, JSON.stringify(player));
      await enqueue(store, hash, now, await summaryOf(hash, player));
      return json({ ok: true, name: player.name });
    }

    if (request.method === "GET" && path === "/leaderboard") {
      const params = new URL(request.url).searchParams;
      const board = params.get("board") as BoardId;
      if (board !== "overall" && board !== "bonus" && !ALL_BOARDS.includes(board)) return json({ error: "no such leaderboard" }, 404);
      if (options.rebuildOnRead) await rebuild(store, now, { live: options.live });
      const deviceId = params.get("deviceId");
      const me = validId(deviceId) ? await playerHash(deviceId) : null;
      // A page of it: `offset` entries skipped, at most `limit` (TOP when not asked: older apps)
      const offset = Math.max(0, Math.floor(Number(params.get("offset")) || 0));
      const limit = Math.max(1, Math.min(TOP, Math.floor(Number(params.get("limit")) || TOP)));
      // No "you" to find, and a page within the top: the view, a small file, is all it takes
      if (!me && offset + limit <= VIEW) {
        const view = await readView(store, board, now);
        return json({ board, entries: view.entries.slice(offset, offset + limit), me: null, players: view.players, updated: view.updated });
      }
      const { updated, rows } = await readBoard(store, board, now);
      const from = Math.min(rows.length, offset);
      const entries = rows.slice(from, from + limit).map((r, i) => entryOf(r, from + i, r.k === me));
      const mine = me ? rows.findIndex((r) => r.k === me) : -1;
      // (updated: when the leaderboards were last worked out, ms since 1970)
      return json({ board, entries, me: mine < 0 ? null : entryOf(rows[mine], mine, true), players: rows.length, updated });
    }

    // A player's medals: their 1st, 2nd and 3rd places, on every leaderboard (bonus stars too), as
    // the workhorse last worked them out (from the views: the top three are in them)
    if (request.method === "GET" && path === "/player") {
      const id = new URL(request.url).searchParams.get("id");
      if (!validPublicId(id) || id === PETER_ID) return json({ error: "bad request" }, 400);
      if (options.rebuildOnRead) await rebuild(store, now, { live: options.live });
      // (all the views read at once: one wait instead of one per leaderboard)
      const boards = [...ALL_BOARDS, "bonus" as const];
      const views = await Promise.all(boards.map((board) => readView(store, board, now)));
      const medals = boards.flatMap((board, b) => views[b].entries.slice(0, 3).flatMap((e, i) =>
        e.id === id ? [{ board, place: i + 1, value: e.value }] : []));
      // ... and their best score on every leaderboard they're on, and their bonus stars (the app's
      // Compare). From the index (a test deploy: the live site's players too, see LiveView).
      const index = await summaries(store);
      const live = options.live ? (await readPacked<LiveView>(store, LIVE))?.players ?? {} : {};
      const p = Object.values(index).find((s) => s.id === id) ?? Object.values(live).find((s) => s.id === id);
      const scores = Object.fromEntries((Object.entries(p?.boards ?? {}) as [BoardId, [number, number]][]).map(([board, [best]]) => [board, best]));
      // ... and their points on Across the Board, and (deviceId: the asking player) yours too
      const overall = (await readBoard(store, "overall", now)).rows;
      const points = overall.find((r) => r.id === id)?.value;
      const deviceId = new URL(request.url).searchParams.get("deviceId");
      const mine = validId(deviceId) ? await playerHash(deviceId) : undefined;
      const myPoints = mine ? overall.find((r) => r.k === mine)?.value : undefined;
      return json({
        id, medals, scores, ...(p?.bonus ? { bonus: p.bonus } : {}),
        ...(points !== undefined ? { points } : {}), ...(myPoints !== undefined ? { myPoints } : {}),
      });
    }

    // A promo code (see Code). The reward is kept apart from the player, so it can't be lost to games being
    // stored at the same moment.
    if (request.method === "POST" && path === "/code") {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const hash = await playerHash(body.deviceId);
      if (!(await store.get(`players/${hash}`))) return json({ ok: false, reason: "not joined" });
      const id = cleanCode(body.code);
      // (you took this player's looks away: no code gives them back, admin/looks does)
      if (await store.get(PLAIN + hash)) return json({ ok: false, reason: "expired" });
      if (options.testing && TEST_CODE.test(id)) {
        await dropReward(store, "tester", hash);
        await store.set(rewardKey("tester", hash), id);
        await rerank(store, now);
        return json({ ok: true, reward: "tester" });
      }
      const text = id ? await store.get(`codes/${id}`) : null;
      if (!text) return json({ ok: false, reason: "unknown" });
      const code: Code = JSON.parse(text);
      if (!code.by.includes(hash)) {
        if (!code.used && now > code.until) return json({ ok: false, reason: "expired" });
        if (code.by.length >= code.uses) return json({ ok: false, reason: "used" });
        await dropReward(store, code.reward, hash); // (from another code before: that one is free again)
        await store.set(`codes/${id}`, JSON.stringify({ ...code, used: true, by: [...code.by, hash] } satisfies Code));
      }
      await store.set(rewardKey(code.reward, hash), id);
      await rerank(store, now);
      return json({ ok: true, reward: code.reward });
    }

    if (request.method === "POST" && path === "/code/remove" && options.testing) {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const hash = await playerHash(body.deviceId);
      for (const reward of REWARDS) await dropReward(store, reward, hash);
      await rerank(store, now);
      return json({ ok: true });
    }

    // A name reported as offensive, by a player who joined the leaderboards. Hidden for everyone
    // once REPORTS_TO_HIDE different players reported it (unless you showed it again: admin).
    if (request.method === "POST" && path === "/report") {
      const body = await request.json();
      if (!validId(body?.deviceId) || !validPublicId(body.id) || body.id === PETER_ID) return json({ error: "bad request" }, 400);
      const reporter = await playerHash(body.deviceId);
      const row = await findRow(store, body.id, now);
      if (!row) return json({ error: "no such player" }, 404);
      if (row.k === reporter || row.name === HIDDEN_NAME) return json({ ok: true });
      const report = await readReport(store, body.id, row.name);
      const by = await publicId(`players/${reporter}`);
      if (!report.by.includes(by)) report.by.push(by);
      report.at = now;
      await store.set(`reports/${body.id}`, JSON.stringify(report));
      if (report.by.length >= REPORTS_TO_HIDE && !report.allowed) await hide(store, body.id, row.name, now, true);
      return json({ ok: true });
    }

    // A report taken back. A name that only the reports hid shows again once there are too few.
    if (request.method === "POST" && path === "/report/cancel") {
      const body = await request.json();
      if (!validId(body?.deviceId) || !validPublicId(body.id)) return json({ error: "bad request" }, 400);
      const text = await store.get(`reports/${body.id}`);
      if (!text) return json({ ok: true });
      const report: Report = JSON.parse(text);
      const me = await publicId(`players/${await playerHash(body.deviceId)}`);
      if (!report.by.includes(me)) return json({ ok: true });
      report.by = report.by.filter((id) => id !== me);
      if (report.by.length || report.allowed) await store.set(`reports/${body.id}`, JSON.stringify(report));
      else await store.delete(`reports/${body.id}`);
      const hidden = JSON.parse((await store.get(`hidden/${body.id}`)) ?? "null");
      if (hidden?.byReports && report.by.length < REPORTS_TO_HIDE) {
        await store.delete(`hidden/${body.id}`);
        await rerank(store, now);
      }
      return json({ ok: true });
    }

    // A player leaves the leaderboards: everything stored about them is deleted (Apple asks
    // apps where a player can make an account to let them delete it, Guideline 5.1.1(v)). Only
    // the device knows its id, so only the player can do this. The next run takes them off.
    if (request.method === "POST" && path === "/leave") {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const hash = await playerHash(body.deviceId);
      const id = await publicId(`players/${hash}`);
      const text = await store.get(`players/${hash}`);
      if (text) await releaseName(store, hash, JSON.parse(text).name);
      await store.delete(`players/${hash}`);
      await each(await store.list(gamesKey(hash)), (k) => store.delete(k));
      for (const reward of REWARDS) await dropReward(store, reward, hash);
      await store.delete(PLAIN + hash);
      await store.delete(`reports/${id}`);
      await store.delete(`hidden/${id}`);
      await enqueue(store, hash, now, { gone: true });
      return json({ ok: true });
    }

    if (path.startsWith("/admin/")) {
      const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
      if (!options.adminToken || token !== options.adminToken) return json({ error: "not found" }, 404);
      // The promo codes: all of them, the first to end first
      if (request.method === "GET" && path === "/admin/codes") {
        const players = await summaries(store);
        const list: { code: string; reward: Reward; for?: string; until: number; uses: number; players: { id: string; name: string }[] }[] = [];
        await each(await store.list("codes/"), async (key) => {
          const c: Code | null = JSON.parse((await store.get(key)) ?? "null");
          if (c) list.push({ code: showCode(key.slice("codes/".length)), reward: c.reward, for: c.for, until: c.until, uses: c.uses, players: c.by.map((h) => ({ id: players[h]?.id ?? "?", name: players[h]?.name ?? "?" })) });
        });
        return json(list.sort((a, b) => a.until - b.until));
      }
      if (request.method === "POST" && path === "/admin/codes") {
        const { reward, names, count = names?.length, uses, days } = await request.json();
        const whole = (v: unknown, most: number) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= most;
        if (!REWARDS.includes(reward)) return json({ error: `unknown reward (there is: ${REWARDS.join(", ")})` }, 400);
        if (!whole(count, 200) || !whole(uses, 10_000) || !whole(days, 3650)) return json({ error: "bad request" }, 400);
        const until = now + days * 24 * 3_600_000;
        const codes = Array.from({ length: count }, (_, i) => ({ code: newCode(), for: names ? String(names[i]).slice(0, 60) : undefined }));
        await each(codes, (c) => store.set(`codes/${c.code}`, JSON.stringify({ reward, until, uses, by: [], for: c.for } satisfies Code)));
        return json({ codes: codes.map((c) => ({ ...c, code: showCode(c.code) })), until, uses });
      }
      if (request.method === "POST" && path === "/admin/codes/remove") {
        const id = cleanCode((await request.json()).code);
        const text = id ? await store.get(`codes/${id}`) : null;
        if (!text) return json({ error: "no such code" }, 400);
        const code: Code = JSON.parse(text);
        await store.delete(`codes/${id}`);
        for (const hash of code.by) await store.delete(rewardKey(code.reward, hash));
        await rerank(store, now);
        return json({ ok: true, players: code.by.length });
      }
      // The players with a look, or whose looks you took away
      if (path === "/admin/looks") {
        const testers = new Set(await testersOf(store));
        const plain = new Set(await plainOf(store));
        const all = Object.entries(await summaries(store)).map(([hash, p]) =>
          ({ hash, id: p.id, name: p.name, tester: testers.has(hash), master: (p.bonus ?? 0) >= ALL_BONUS_STARS, removed: plain.has(hash) }));
        const show = ({ hash: _, ...p }: (typeof all)[number]) => p;
        if (request.method === "GET") return json(all.filter((p) => p.tester || p.master || p.removed).map(show));
        // One player, only ever by public id (made from their device's id). A name (capitals don't
        // matter) changes nothing: whoever is called that is returned, with their id.
        const { player, remove } = await request.json(); // (remove: true or false; neither: only look)
        const wanted = String(player).trim().toLowerCase();
        const chosen = validPublicId(wanted) ? all.find((p) => p.id === wanted) : undefined;
        if (!chosen) return json({ ok: false, found: all.filter((p) => p.name.toLowerCase() === wanted).map(show) });
        if (typeof remove !== "boolean") return json({ ok: false, found: [show(chosen)] });
        const { hash } = chosen;
        if (remove) {
          await store.set(PLAIN + hash, String(now));
          // Their own codes go too, else starting over (a new player for the server) would bring the
          // look back. A code others use as well stays.
          for (const reward of REWARDS) {
            const id = await store.get(rewardKey(reward, hash));
            const code: Code | null = id ? JSON.parse((await store.get(`codes/${id}`)) ?? "null") : null;
            if (code?.by.every((h) => h === hash)) await store.delete(`codes/${id}`);
          }
        } else await store.delete(PLAIN + hash);
        await rerank(store, now);
        return json({ ok: true, found: [show(chosen)] });
      }
      // Every reported or hidden name, the latest report first
      if (request.method === "GET" && path === "/admin/reports") {
        const list: { id: string; name: string; reports: number; at: number; allowed: boolean; hidden: boolean }[] = [];
        const hidden = new Set((await store.list("hidden/")).map((k) => k.slice("hidden/".length)));
        await each(await store.list("reports/"), async (key) => {
          const r: Report | null = JSON.parse((await store.get(key)) ?? "null");
          const id = key.slice("reports/".length);
          if (r) list.push({ id, name: r.name, reports: r.by.length, at: r.at, allowed: !!r.allowed, hidden: hidden.has(id) });
        });
        return json(list.sort((a, b) => b.at - a.at));
      }
      if (request.method === "POST" && (path === "/admin/hide" || path === "/admin/show")) {
        const body = await request.json();
        if (!validPublicId(body?.id)) return json({ error: "bad request" }, 400);
        const row = await findRow(store, body.id, now);
        const report = await readReport(store, body.id, row?.name ?? "");
        if (path === "/admin/hide") {
          // (the name as the player has it now; a hidden name shows as Player, so the report's)
          const name = row && row.name !== HIDDEN_NAME ? row.name : report.name;
          if (!name) return json({ error: "no such player" }, 404);
          await hide(store, body.id, name, now);
        } else {
          // Shown again, and from now on not hidden by reports (until the player picks another name)
          await store.delete(`hidden/${body.id}`);
          await store.set(`reports/${body.id}`, JSON.stringify({ ...report, allowed: true }));
          await rerank(store, now);
        }
        return json({ ok: true });
      }
      // The backups (backup.ts): their dates, newest first; a restore (it runs in the background:
      // the leaderboards show the restored players within a few minutes)
      if (path === "/admin/backups" && request.method === "GET") {
        if (!options.backups) return json({ error: "no backups here" }, 404);
        return json((await options.backups.dates()).sort().reverse());
      }
      if (path === "/admin/restore" && request.method === "POST") {
        if (!options.backups) return json({ error: "no backups here" }, 404);
        const { date } = await request.json();
        if (!(await options.backups.dates()).includes(date)) return json({ error: "no backup of that date" }, 400);
        await options.backups.restore(date);
        return json({ ok: true, started: date });
      }
    }

    return json({ error: "not found" }, 404);
  } catch (error) {
    // A request that isn't JSON: the sender's mistake. Anything else is the server's: in the logs
    if (error instanceof SyntaxError) return json({ error: "bad request" }, 400);
    console.error(`ranked ${request.method} ${path}:`, error);
    return json({ error: "server error" }, 500);
  }
}

// The players as last worked out (at most a minute old), by hash
async function summaries(store: KeyValueStore): Promise<Index["players"]> {
  return (await readPacked<Index>(store, INDEX))?.players ?? {};
}

// A player without a reward (they left, or entered another code for it): its code can be used elsewhere
async function dropReward(store: KeyValueStore, reward: Reward, hash: string) {
  const id = await store.get(rewardKey(reward, hash));
  if (!id) return;
  await store.delete(rewardKey(reward, hash));
  const text = await store.get(`codes/${id}`);
  if (!text) return;
  const code: Code = JSON.parse(text);
  await store.set(`codes/${id}`, JSON.stringify({ ...code, by: code.by.filter((h) => h !== hash) }));
}

// The reports on a name (by: the reporters' public ids). A new name starts with none.
interface Report {
  name: string;
  by: string[];
  at: number;
  allowed?: boolean; // shown again by you (admin/show): reports don't hide it
}

async function readReport(store: KeyValueStore, id: string, name: string): Promise<Report> {
  const r: Report | null = JSON.parse((await store.get(`reports/${id}`)) ?? "null");
  return r && (r.name === name || !name) ? r : { name, by: [], at: 0 };
}

// (byReports: hidden by players' reports, not by you: taking a report back can show it again)
async function hide(store: KeyValueStore, id: string, name: string, now: number, byReports = false) {
  await store.set(`hidden/${id}`, JSON.stringify({ name, at: now, ...(byReports ? { byReports } : {}) }));
  await rerank(store, now); // (the next run shows it as Player)
}

// (for backup.ts: a restore makes the workhorse put every player in the queue again, from their
// files, and take the names once more)
export async function afterRestore(store: KeyValueStore) {
  await store.delete(INDEX);
  await store.set(STATUS, JSON.stringify({ ranking: 0, reindex: "", names: 0 } satisfies Status));
  forgetCache();
}
