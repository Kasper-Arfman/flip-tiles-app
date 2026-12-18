// The online leaderboards of ranked mode: what the server does, apart from where it keeps its
// data (any key-value store: Netlify Blobs on the site, see blobStore.ts; a Map in the tests,
// see tests/leaderboard.test.ts). The design is in docs/developer/leaderboards.md.
//
// A player is a device: the game makes a random id once (deviceId) and sends it with the
// player's name and games. Names are unique (capitals don't count): see takeName. The deviceId is never
// shown to anyone: players are stored under a hash of it, and a leaderboard only says which
// entry is "you" to the device that asks. Each entry has a public id instead (another hash), to
// report a name with.
//
//   POST   /api/ranked/games        { deviceId, name, games, scores, bests, counts, bonusStars }  -> { accepted, rejected }
//   GET    /api/ranked/leaderboard?board=overall|moves-5|bonus&deviceId=...&offset=0&limit=25
//                                    -> { board, entries, me, players, updated }
//          (a page: `limit` entries, at most 100, from place offset + 1; without them the top 100)
//   POST   /api/ranked/name         { deviceId, name } -> { ok, name } or { ok: false, reason: "taken" | "offensive" }
//          (joining, or a new name: only a name no one else has)
//   GET    /api/ranked/player?id=... -> { id, medals: [{ board, place, value }] }  (a player's medals)
//   POST   /api/ranked/report       { deviceId, id }  -> { ok }   (a name reported as offensive)
//   POST   /api/ranked/leave        { deviceId }      -> { ok }   (the player and their games deleted)
//   POST   /api/ranked/code         { deviceId, code } -> { ok, reward } or { ok: false, reason }  (a promo code)
//   POST   /api/ranked/code/remove  { deviceId } -> { ok }  (only while testing: the player's rewards gone)
//   GET    /api/ranked/admin/codes, POST { reward, names or count, uses, days }  (list the promo codes, make new ones)
//   POST   /api/ranked/admin/codes/remove { code }  (the code gone, and its reward from everyone who has it)
//   GET    /api/ranked/admin/looks, POST { player, remove }  (who has a look; take one player's away, or give it back)
//   GET    /api/ranked/admin/reports                 (with the admin token: see below)
//   POST   /api/ranked/admin/hide   { id }, /admin/show { id }
//
// Built for many players: a request never reads all players. Sending games writes only that
// player, and a mark that they changed. The leaderboards are worked out on a schedule (rebuild,
// every minute: functions/ranked-rebuild.mts), from a short summary of every player (the
// index) that is brought up to date with only the players marked; each leaderboard is then
// stored ready to show, and a request reads just the one it asks for.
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
  ALL_BOARDS, ALL_BONUS_STARS, NAME_MAX, TIME_LIMIT, checkGame, pointsAt, statsOf,
  type BoardId, type GameRecord, type Stats,
} from "../src/ranked/rules";
import { HIDDEN_NAME, cleanName, isOffensive } from "../src/ranked/names";

export { cleanName, pointsAt };

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  // Write only if there is nothing under the key yet: whether it was written (two players taking
  // the same name at the same moment: only one gets it)
  claim(key: string, value: string): Promise<boolean>;
}

// What is stored where:
//   players/<hash>        a player: name, games, scores, counts, bonus stars (POST /games)
//   changed/<hash>        a mark: that player changed since the last rebuild
//   changed/moderation    a mark: a name was hidden or shown again
//   index                 every player in short (name, per leaderboard the score and games, bonus stars):
//                         the rebuild's own, kept up to date with the marked players
//   boards/<board>        a leaderboard as worked out by the last rebuild (GET /leaderboard)
//   reports/<id>          the reports on a player's name (by public id)
//   codes/<code>          a promo code (see Code)
//   rewards/<reward>/<hash>  a player who has that reward, and the code it came from
//   plain/<hash>          a player whose looks you took away (admin/looks), a master's too
//   hidden/<id>           a hidden name: shown as "Player" for as long as the player keeps it
//   names/<name>          a name taken (in small letters, see nameKey): the hash of the player who has it
//   names-ready           a mark: every player's name was taken once (see rebuild: the names from
//                         before they were unique)
// (The players were stored like this before the leaderboards had a schedule: the first rebuild
// finds them all.)
const MARK = "changed/";
const MODERATION_MARK = "changed/moderation";
const INDEX = "index";
const boardKey = (board: BoardId) => `boards/${board}`;

interface Player {
  name: string;
  games: GameRecord[];
  // The scores the player's own app worked out, per leaderboard: these are shown, so a player's
  // score on the leaderboard is the one they see in the game (also for games played with an
  // older version of the scoring). Used only on a leaderboard where this server has a game of
  // theirs; without one, the score is worked out here from their games.
  scores?: Partial<Record<BoardId, number>>;
  // The best scores the player's app worked out, per leaderboard (the lowest score they ever had
  // there): the leaderboards rank by these. Not sent by older apps: then the best of their games
  // as worked out here, or their current score when that is lower.
  bests?: Partial<Record<BoardId, number>>;
  // The number of games the player's app counts, per leaderboard: shown in the same way as the
  // scores, so the games on the leaderboard are the ones in the game (also when games were lost
  // on the way here). Not checked: nothing is won by a higher count.
  counts?: Partial<Record<BoardId, number>>;
  // The stars the player earned on the bonus levels, as their app reports them (the "bonus"
  // leaderboard)
  bonusStars?: number;
  // When the server first heard of that number (its own clock, ms since 1970): of players with as many,
  // the first one there ranks higher. None: from before this was kept, so before all others.
  bonusAt?: number;
}

// A number of bonus stars as an app reports it (far more than the game has, as a sanity limit)
const MAX_BONUS_STARS = 100_000;
const validBonus = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_BONUS_STARS;

// A score as an app reports it: a time from 0:00 to 5:00
const validScore = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= TIME_LIMIT;
// A number of games as an app reports it
const validCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 1_000_000;

export interface Entry {
  rank: number;
  id: string; // the player's public id (to report their name with)
  name: string;
  value: number; // a leaderboard: the score (ms, see statsOf); overall: the points, 0 to 100 (see pointsAt); bonus: the stars
  games: number; // (bonus: 0)
  me: boolean;
  medals?: Medals; // overall: the player's golds, silvers and bronzes (1st, 2nd and 3rd places)
  tester?: true; // has the reward "tester": the app underlines the name
  master?: true; // has every bonus star there is: the app gives the name a look of its own
}

// Promo codes, entered on the app's debug screen, each worth a reward. Made by
// scripts/promo-codes.mjs (the admin). The rewards there are:
//   tester   the player's name is underlined on every leaderboard
// For another one: add it here, do what it gives (as `testers` below, or in the app: ranked.ts,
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

// --- names: each one only once -------------------------------------------------------------
// A name belongs to one player (capitals don't count: "sam" is Sam's). Not the hidden name
// ("Player", which many have) or Peter's. A player gives theirs back when they take another one,
// or leave.
const NAMES = "names/";
const NAMES_READY = "names-ready";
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

const TOP = 100; // entries in a leaderboard
const MAX_GAMES_PER_REQUEST = 200;
const MAX_GAMES_PER_PLAYER = 20_000;
const CACHE_MS = 20_000; // a stored leaderboard is read again at most this often (per server)
const FULL_REBUILD_MS = 24 * 3_600_000; // once a day the index is made again from all players
export const REPORTS_TO_HIDE = 3; // different players reporting a name hide it for everyone
const BATCH = 50; // storage reads or writes at the same time

const validId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{8,64}$/.test(id);
const validPublicId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{16}$/.test(id);

const PLAYER_KEY = /^players\/[0-9a-f]{64}$/;
const PLAYER_MARK = /^changed\/[0-9a-f]{64}$/;

const sha256 = async (text: string) => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const playerKey = async (deviceId: string) => `players/${await sha256(`flip-tiles:${deviceId}`)}`;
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

// --- the rebuild: the leaderboards worked out ----------------------------------------------

// A player in short, as the index keeps them: per leaderboard [best score, games], and their bonus stars
interface Summary {
  id: string;
  name: string;
  boards: Partial<Record<BoardId, [number, number]>>;
  bonus?: number;
  bonusAt?: number; // see Player.bonusAt
}
interface Index {
  fullAt: number; // when the index was last made from all players
  players: Record<string, Summary>; // by key
  ranking?: number; // the RANKING the stored leaderboards were worked out with
}

// The way the leaderboards are worked out (rank): one more whenever it changes, so the first
// rebuild after such an update works them all out again at once (else the stored ones, made the
// old way, would stay until someone plays or the daily rebuild). 2: points and medals; 3: the bonus
// stars counting overall too; 4: the score's rate from 25% down to 10% over the first 50 games (scoreRate);
// 5: Peter counts as a player for the points, POINTS_CURVE from 4 to 4.394, and
// the score's rate from 40% down to 10% over the first 15 games; 6: the looks of a name (tester, master);
// 7: the best scores, not the current ones.
const RANKING = 7;

// A test deploy shows the live site's players too (functions/ranked.mts: live), so a new version
// of the ranking can be judged on the real leaderboards before it goes live. Their summaries are
// read from the live store, never written there: kept in the test store (LIVE), read again at most
// once every LIVE_MS. A player who also played on the test deploy shows with their test games.
interface LiveView {
  at: number; // when the live players were last read
  players: Record<string, Summary>; // by key
  hidden: [string, string][]; // the live site's hidden names: [public id, name]
  testers?: string[]; // the live site's testers (hashes)
  plain?: string[]; // and its players without their looks
}
const LIVE = "live-view";
const LIVE_MS = 60_000;

async function readLive(live: KeyValueStore, now: number): Promise<LiveView> {
  const players: Record<string, Summary> = {};
  await each((await live.list("players/")).filter((k) => PLAYER_KEY.test(k)), async (key) => {
    const player = await live.get(key);
    if (player) players[key] = await summarize(key, JSON.parse(player));
  });
  const hidden: [string, string][] = [];
  await each(await live.list("hidden/"), async (key) => {
    const h = await live.get(key);
    if (h) hidden.push([key.slice("hidden/".length), JSON.parse(h).name]);
  });
  return { at: now, players, hidden, testers: await testersOf(live), plain: await plainOf(live) };
}

async function summarize(key: string, player: Player): Promise<Summary> {
  const boards: Summary["boards"] = {};
  for (const [id, s] of Object.entries(statsOf(player.games)) as [BoardId, Stats][]) {
    // (a leaderboard no longer in the game, e.g. a difficulty taken out, isn't shown)
    if (!ALL_BOARDS.includes(id)) continue;
    const reported = player.bests?.[id];
    const current = player.scores?.[id];
    const score = validScore(reported) ? reported : Math.min(s.best, validScore(current) ? current : Infinity);
    const games = validCount(player.counts?.[id]) ? player.counts![id]! : s.games;
    boards[id] = [score, games];
  }
  // (also a name stored before names were checked)
  const name = cleanName(player.name);
  const bonus = validBonus(player.bonusStars) && player.bonusStars > 0 ? player.bonusStars : undefined;
  return { id: await publicId(key), name: isOffensive(name) ? HIDDEN_NAME : name, boards, ...(bonus ? { bonus, bonusAt: player.bonusAt } : {}) };
}

// A row of a stored leaderboard. k: the player's key (never sent: only to find "me")
interface Row {
  k: string;
  id: string;
  name: string;
  value: number; // see Entry
  games: number;
  medals?: Medals; // overall: see Entry
  tester?: true; // see Entry
  master?: true; // see Entry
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
export type Medals = [number, number, number]; // how many golds, silvers, bronzes
interface StoredBoard {
  updated: number; // ms since 1970
  rows: Row[];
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

  const result = new Map<BoardId, Row[]>();
  const row = ({ k, id, name, value, games }: Row): Row => {
    const hash = k.slice("players/".length);
    const looks = !plain.has(hash);
    return {
      k, id, name, value, games,
      ...(looks && testers.has(hash) ? { tester: true as const } : {}),
      ...(looks && (index.players[k]?.bonus ?? 0) >= ALL_BONUS_STARS ? { master: true as const } : {}),
    };
  };
  for (const [id, list] of boards) result.set(id, list.map(row));
  result.set("overall", [...overall.map((p) => ({ ...row(p), medals: p.medals })), { ...PETER, value: 0, medals: [0, 0, 0] }]);

  result.set("bonus", bonus.map(row));
  return result;
}

// Bring the leaderboards up to date: the players changed since the last time (or all of them:
// the first time, once a day, or with full), then every leaderboard worked out and stored.
// Nothing is done when nothing changed. Run every minute (functions/ranked-rebuild.mts).
export async function rebuild(store: KeyValueStore, now = Date.now(), { full = false, live }: { full?: boolean; live?: KeyValueStore } = {}) {
  const text = await store.get(INDEX);
  let index: Index | null = text ? JSON.parse(text) : null;
  const marks = await store.list(MARK);
  // (also when the way of ranking changed: see RANKING)
  const fully = full || !index || now - index.fullAt > FULL_REBUILD_MS || index.ranking !== RANKING;
  // A test deploy: the live site's players, read again when it's time (see LiveView)
  let view: LiveView | null = null;
  let viewChanged = false;
  if (live) {
    const saved = await store.get(LIVE);
    view = saved ? JSON.parse(saved) : null;
    if (!view || fully || now - view.at > LIVE_MS) {
      view = await readLive(live, now);
      await store.set(LIVE, JSON.stringify(view));
      viewChanged = true;
    }
  }
  if (!fully && !marks.length && !viewChanged) return { players: Object.keys(index!.players).length, changed: 0, full: false };
  // The marks go first: a player changing after this is marked again, for the next rebuild
  await each(marks, (m) => store.delete(m));
  let keys: string[];
  if (fully) {
    // Only real players (players/ + a hash, see playerKey): the local test server (`npm run
    // serve`) on Windows leaves half-written copies under other names, which would show the same
    // player twice
    keys = (await store.list("players/")).filter((k) => PLAYER_KEY.test(k));
    index = { fullAt: now, players: {}, ranking: RANKING };
  } else {
    keys = marks.filter((m) => PLAYER_MARK.test(m)).map((m) => `players/${m.slice(MARK.length)}`);
  }
  const players = new Map<string, Player>();
  await each(keys, async (key) => {
    const text = await store.get(key);
    if (text) players.set(key, JSON.parse(text));
  });
  // Once: the names from before they were unique are taken, the player with the earliest game
  // first; who has the same name as someone before them gets a free one like it ("Sam 2")
  if (fully && !(await store.get(NAMES_READY))) {
    const first = (p: Player) => (p.games.length ? Math.min(...p.games.map((g) => g.playedAt)) : Infinity);
    for (const [key, player] of [...players].sort(([, a], [, b]) => first(a) - first(b) || 0)) {
      const name = cleanName(player.name);
      if (name === HIDDEN_NAME || isOffensive(name)) continue;
      const hash = key.slice("players/".length);
      if (await takeName(store, hash, name)) continue;
      player.name = await freeName(store, hash, name);
      await store.set(key, JSON.stringify(player));
    }
    await store.set(NAMES_READY, String(now));
  }
  await each(keys, async (key) => {
    const player = players.get(key);
    if (player) index!.players[key] = await summarize(key, player);
    else delete index!.players[key];
  });

  const hidden = new Map<string, string>();
  await each(await store.list("hidden/"), async (key) => {
    const h = await store.get(key);
    if (h) hidden.set(key.slice("hidden/".length), JSON.parse(h).name);
  });
  // (a test deploy: the live site's players too, see LiveView)
  for (const [id, name] of view?.hidden ?? []) if (!hidden.has(id)) hidden.set(id, name);
  const testers = new Set([...(await testersOf(store)), ...(view?.testers ?? [])]);
  const plain = new Set([...(await plainOf(store)), ...(view?.plain ?? [])]);
  const boards = rank(view ? { ...index!, players: { ...view.players, ...index!.players } } : index!, hidden, testers, plain);
  await each([...boards], ([id, rows]) => store.set(boardKey(id), JSON.stringify({ updated: now, rows } satisfies StoredBoard)));
  await store.set(INDEX, JSON.stringify(index));
  forgetCache();
  return { players: Object.keys(index!.players).length, changed: keys.length, full: fully };
}

// --- requests --------------------------------------------------------------------------------

// The stored leaderboards this server read lately (see CACHE_MS)
const cache = new Map<BoardId, { at: number; board: StoredBoard }>();

export function forgetCache() {
  cache.clear();
}

async function readBoard(store: KeyValueStore, id: BoardId, now: number): Promise<StoredBoard> {
  const known = cache.get(id);
  if (known && now - known.at < CACHE_MS) return known.board;
  let text = await store.get(boardKey(id));
  if (!text) {
    // Not worked out yet (the first request after this version goes online, before its first
    // scheduled rebuild): now, once
    await rebuild(store, now, { full: true });
    text = await store.get(boardKey(id));
  }
  const board: StoredBoard = text ? JSON.parse(text) : { updated: now, rows: id === "bonus" ? [] : [{ ...PETER }] };
  cache.set(id, { at: now, board });
  return board;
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
      const key = await playerKey(body.deviceId);
      const text = await store.get(key);
      const player: Player = text ? JSON.parse(text) : { name: "", games: [] };
      const hash = key.slice("players/".length);
      // (an offensive name isn't kept: the app says so before sending, an older app doesn't. A name
      // someone else has isn't taken: the player keeps theirs, see setName; the answer says which)
      const name = cleanName(body.name);
      if (isOffensive(name)) {
        await releaseName(store, hash, player.name);
        player.name = HIDDEN_NAME;
      } else await setName(store, hash, player, name, true);
      // The app's own scores (see Player.scores)
      if (body.scores && typeof body.scores === "object") {
        player.scores ??= {};
        for (const [id, v] of Object.entries(body.scores)) {
          if ((ALL_BOARDS as string[]).includes(id) && validScore(v)) player.scores[id as BoardId] = v;
        }
      }
      // ... its best scores (see Player.bests; not sent by older apps)
      if (body.bests && typeof body.bests === "object") {
        player.bests ??= {};
        for (const [id, v] of Object.entries(body.bests)) {
          if ((ALL_BOARDS as string[]).includes(id) && validScore(v)) player.bests[id as BoardId] = v;
        }
      }
      // ... and its own numbers of games (see Player.counts)
      if (body.counts && typeof body.counts === "object") {
        player.counts ??= {};
        for (const [id, v] of Object.entries(body.counts)) {
          if ((ALL_BOARDS as string[]).includes(id) && validCount(v)) player.counts[id as BoardId] = v;
        }
      }
      // ... and its bonus stars (see Player.bonusStars; not sent by older apps)
      if (validBonus(body.bonusStars) && body.bonusStars !== player.bonusStars) {
        player.bonusStars = body.bonusStars;
        player.bonusAt = now;
      }
      const known = new Set(player.games.map((g) => g.id));
      const accepted: string[] = [];
      const rejected: { id: string; reason: string }[] = [];
      for (const game of body.games as GameRecord[]) {
        const reason = known.has(game?.id) ? null : checkGame(game, now);
        if (reason) {
          rejected.push({ id: String(game?.id), reason });
          continue;
        }
        if (!known.has(game.id)) {
          const { id, mode, difficulty, board, moves, time, won, playedAt } = game;
          player.games.push({ id, mode, difficulty, board, moves, time, won, playedAt });
          known.add(game.id);
        }
        accepted.push(game.id);
      }
      if (player.games.length > MAX_GAMES_PER_PLAYER) return json({ error: "too many games" }, 400);
      await store.set(key, JSON.stringify(player));
      // (for the next rebuild: this player changed)
      await store.set(`${MARK}${key.slice("players/".length)}`, String(now));
      // (rewards: what they have now, so the app notices one you took away)
      const plain = await store.get(PLAIN + hash);
      const rewards: Reward[] = [];
      for (const reward of REWARDS) if (!plain && (await store.get(rewardKey(reward, hash)))) rewards.push(reward);
      return json({ accepted, rejected, rewards, name: player.name });
    }

    // Joining, or a new name: only one no one else has (see setName). Asked by the app before it
    // takes the name (or charges for a new one).
    if (request.method === "POST" && path === "/name") {
      const body = await request.json();
      if (!validId(body?.deviceId) || typeof body.name !== "string" || !body.name.trim()) return json({ error: "bad request" }, 400);
      const name = cleanName(body.name);
      if (isOffensive(name)) return json({ ok: false, reason: "offensive" });
      const key = await playerKey(body.deviceId);
      const hash = key.slice("players/".length);
      const text = await store.get(key);
      const player: Player = text ? JSON.parse(text) : { name: "", games: [] };
      if (!(await setName(store, hash, player, name))) return json({ ok: false, reason: "taken" });
      await store.set(key, JSON.stringify(player));
      await store.set(`${MARK}${hash}`, String(now));
      return json({ ok: true, name: player.name });
    }

    // A player's medals: their 1st, 2nd and 3rd places, on every leaderboard (bonus stars too), as
    // the last rebuild worked them out
    if (request.method === "GET" && path === "/player") {
      const id = new URL(request.url).searchParams.get("id");
      if (!validPublicId(id) || id === PETER_ID) return json({ error: "bad request" }, 400);
      if (options.rebuildOnRead) await rebuild(store, now, { live: options.live });
      const medals: { board: BoardId; place: number; value: number }[] = [];
      for (const board of [...ALL_BOARDS, "bonus" as const]) {
        (await readBoard(store, board, now)).rows.slice(0, 3).forEach((r, i) => {
          if (r.id === id) medals.push({ board, place: i + 1, value: r.value });
        });
      }
      return json({ id, medals });
    }

    if (request.method === "GET" && path === "/leaderboard") {
      const params = new URL(request.url).searchParams;
      const board = params.get("board") as BoardId;
      if (board !== "overall" && board !== "bonus" && !ALL_BOARDS.includes(board)) return json({ error: "no such leaderboard" }, 404);
      if (options.rebuildOnRead) await rebuild(store, now, { live: options.live });
      const deviceId = params.get("deviceId");
      const myKey = validId(deviceId) ? await playerKey(deviceId) : null;
      const { updated, rows } = await readBoard(store, board, now);
      // A page of it: `offset` entries skipped, at most `limit` (TOP when not asked: older apps)
      const offset = Math.max(0, Math.min(rows.length, Math.floor(Number(params.get("offset")) || 0)));
      const limit = Math.max(1, Math.min(TOP, Math.floor(Number(params.get("limit")) || TOP)));
      const entry = (r: Row, i: number): Entry => ({
        rank: i + 1, id: r.id, name: r.name, value: r.value, games: r.games, me: r.k === myKey, ...(r.medals ? { medals: r.medals } : {}),
        ...(r.tester ? { tester: true } : {}),
        ...(r.master ? { master: true } : {}),
      });
      const entries = rows.slice(offset, offset + limit).map((r, i) => entry(r, offset + i));
      const mine = myKey ? rows.findIndex((r) => r.k === myKey) : -1;
      // (updated: when the leaderboards were last worked out, ms since 1970)
      return json({ board, entries, me: mine < 0 ? null : entry(rows[mine], mine), players: rows.length, updated });
    }

    // A promo code (see Code). The reward is kept apart from the player, so it can't be lost to games being
    // stored at the same moment.
    if (request.method === "POST" && path === "/code") {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const key = await playerKey(body.deviceId);
      if (!(await store.get(key))) return json({ ok: false, reason: "not joined" });
      const hash = key.slice("players/".length);
      const id = cleanCode(body.code);
      // (you took this player's looks away: no code gives them back, admin/looks does)
      if (await store.get(PLAIN + hash)) return json({ ok: false, reason: "expired" });
      if (options.testing && TEST_CODE.test(id)) {
        await dropReward(store, "tester", hash);
        await store.set(rewardKey("tester", hash), id);
        await store.set(`${MARK}${hash}`, String(now));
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
      await store.set(`${MARK}${hash}`, String(now));
      return json({ ok: true, reward: code.reward });
    }

    if (request.method === "POST" && path === "/code/remove" && options.testing) {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const hash = (await playerKey(body.deviceId)).slice("players/".length);
      for (const reward of REWARDS) await dropReward(store, reward, hash);
      await store.set(`${MARK}${hash}`, String(now));
      return json({ ok: true });
    }

    // A name reported as offensive, by a player who joined the leaderboards. Hidden for everyone
    // once REPORTS_TO_HIDE different players reported it (unless you showed it again: admin).
    if (request.method === "POST" && path === "/report") {
      const body = await request.json();
      if (!validId(body?.deviceId) || !validPublicId(body.id) || body.id === PETER_ID) return json({ error: "bad request" }, 400);
      const reporter = await playerKey(body.deviceId);
      const row = await findRow(store, body.id, now);
      if (!row) return json({ error: "no such player" }, 404);
      if (row.k === reporter || row.name === HIDDEN_NAME) return json({ ok: true });
      const report = await readReport(store, body.id, row.name);
      const by = (await publicId(reporter));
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
      const me = await publicId(await playerKey(body.deviceId));
      if (!report.by.includes(me)) return json({ ok: true });
      report.by = report.by.filter((id) => id !== me);
      if (report.by.length || report.allowed) await store.set(`reports/${body.id}`, JSON.stringify(report));
      else await store.delete(`reports/${body.id}`);
      const hidden = JSON.parse((await store.get(`hidden/${body.id}`)) ?? "null");
      if (hidden?.byReports && report.by.length < REPORTS_TO_HIDE) {
        await store.delete(`hidden/${body.id}`);
        await store.set(MODERATION_MARK, String(now));
      }
      return json({ ok: true });
    }

    // A player leaves the leaderboards: everything stored about them is deleted (Apple asks
    // apps where a player can make an account to let them delete it, Guideline 5.1.1(v)). Only
    // the device knows its id, so only the player can do this. The next rebuild takes them off.
    if (request.method === "POST" && path === "/leave") {
      const body = await request.json();
      if (!validId(body?.deviceId)) return json({ error: "bad request" }, 400);
      const key = await playerKey(body.deviceId);
      const id = await publicId(key);
      const text = await store.get(key);
      if (text) await releaseName(store, key.slice("players/".length), JSON.parse(text).name);
      await store.delete(key);
      for (const reward of REWARDS) await dropReward(store, reward, key.slice("players/".length));
      await store.delete(PLAIN + key.slice("players/".length));
      await store.delete(`reports/${id}`);
      await store.delete(`hidden/${id}`);
      await store.set(`${MARK}${key.slice("players/".length)}`, String(now));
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
          if (c) list.push({ code: showCode(key.slice("codes/".length)), reward: c.reward, for: c.for, until: c.until, uses: c.uses, players: c.by.map((h) => ({ id: players[`players/${h}`]?.id ?? "?", name: players[`players/${h}`]?.name ?? "?" })) });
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
        await store.set(MODERATION_MARK, String(now));
        return json({ ok: true, players: code.by.length });
      }
      // The players with a look, or whose looks you took away
      if (path === "/admin/looks") {
        const testers = new Set(await testersOf(store));
        const plain = new Set(await plainOf(store));
        const all = Object.entries(await summaries(store)).map(([key, p]) => {
          const hash = key.slice("players/".length);
          return { hash, id: p.id, name: p.name, tester: testers.has(hash), master: (p.bonus ?? 0) >= ALL_BONUS_STARS, removed: plain.has(hash) };
        });
        const show = ({ hash: _, ...p }: (typeof all)[number]) => p;
        if (request.method === "GET") return json(all.filter((p) => p.tester || p.master || p.removed).map(show));
        // One player, only ever by public id (made from their device's id): names aren't unique. A name
        // (capitals don't matter) changes nothing: everyone called that is returned, with their ids.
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
        await store.set(MODERATION_MARK, String(now));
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
          await store.set(MODERATION_MARK, String(now));
        }
        return json({ ok: true });
      }
    }

    return json({ error: "not found" }, 404);
  } catch {
    return json({ error: "bad request" }, 400);
  }
}

// The players as last worked out (at most a minute old), by key
async function summaries(store: KeyValueStore): Promise<Index["players"]> {
  const index: Index | null = JSON.parse((await store.get(INDEX)) ?? "null");
  return index?.players ?? {};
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
  await store.set(MODERATION_MARK, String(now)); // (the next rebuild shows it as Player)
}
