// The online leaderboards' server (netlify/leaderboard.ts), with a Map as its storage: what
// it accepts, how it ranks, and that a device id never leaks.
import { beforeEach, describe, expect, it } from "vitest";
import { PETER_NAME, cleanName, forgetCache, gamesOf, handle, pointsAt, rebuild, type KeyValueStore } from "../../netlify/leaderboard";
import { storeName } from "../../netlify/blobStore";
import { keepBackup, makeBackup, restoreBackup } from "../../netlify/backup";
import { BONUS_TIERS } from "../../src/levels/levels";
import { solveFlips } from "../../src/game/flipTiles";
import { fewestForcesSolution, makePuzzle, type RankedMode } from "../../src/ranked/puzzles";
import { ALL_BONUS_STARS, FORCE, scoreRate, statsOf, TIME_LIMIT, type GameRecord } from "../../src/ranked/rules";

const MANY = 5; // games per player in most tests

export function memoryStore(): KeyValueStore & { data: Map<string, string | Uint8Array> } {
  const data = new Map<string, string | Uint8Array>();
  return {
    data,
    // (as Netlify Blobs: any file can be read as text or as bytes, whichever way it was written)
    get: async (k) => {
      const v = data.get(k);
      return v === undefined ? null : typeof v === "string" ? v : new TextDecoder().decode(v);
    },
    set: async (k, v) => void data.set(k, v),
    getBytes: async (k) => {
      const v = data.get(k);
      return v === undefined ? null : typeof v === "string" ? new TextEncoder().encode(v) : v;
    },
    setBytes: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
    list: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix)),
    claim: async (k, v) => !data.has(k) && !!data.set(k, v),
  };
}

const URL_BASE = "https://example.netlify.app/api/ranked";
const post = (store: KeyValueStore, body: unknown) =>
  handle(new Request(`${URL_BASE}/games`, { method: "POST", body: JSON.stringify(body) }), store).then((r) => r.json());
// (worked out on each read, as on the local test server: the tests don't wait for the schedule)
const board = (store: KeyValueStore, id: string, deviceId?: string) =>
  handle(new Request(`${URL_BASE}/leaderboard?board=${id}${deviceId ? `&deviceId=${deviceId}` : ""}`), store, Date.now(), { rebuildOnRead: true })
    .then((r) => r.json());

let counter = 0;
// A real game: a fresh puzzle, won in `time` with its best solution, or lost
function game(mode: RankedMode, difficulty: number, time: number, won = true): GameRecord {
  const p = makePuzzle(mode, difficulty);
  let moves: number[] = [];
  if (won) {
    if (mode === "flips") moves = solveFlips(p.board)!;
    else {
      const s = fewestForcesSolution(p.board, difficulty)!;
      moves = [...s.forces.map((k) => k + FORCE), ...s.flips];
    }
  }
  return { id: `game-${++counter}-xyz`, mode, difficulty, board: p.board, moves, time: won ? time : TIME_LIMIT, won, playedAt: Date.now() };
}

const games = (n: number, mode: RankedMode, d: number, time: number) => Array.from({ length: n }, () => game(mode, d, time));

// A player's hash, as the server stores them (players/<hash>)
const sha = async (deviceId: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`flip-tiles:${deviceId}`)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
// A name asked for (/name)
const name = (store: KeyValueStore, deviceId: string, name: string) =>
  handle(new Request(`${URL_BASE}/name`, { method: "POST", body: JSON.stringify({ deviceId, name }) }), store).then((r) => r.json());

describe("promo codes", () => {
  const DAY = 24 * 3_600_000;
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
    forgetCache();
  });
  const send = (path: string, body: unknown, now = Date.now(), token?: string) =>
    handle(new Request(`${URL_BASE}${path}`, {
      method: "POST", body: JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {},
    }), store, now, { adminToken: "secret" });
  const make = async (count: number, uses: number, days = 183) =>
    ({ codes: (await (await send("/admin/codes", { reward: "tester", count, uses, days }, Date.now(), "secret")).json())
      .codes.map((c: { code: string }) => c.code) as string[] });
  const enter = async (deviceId: string, code: string, now?: number) => (await send("/code", { deviceId, code }, now)).json();
  const join = (deviceId: string, name: string) => post(store, { deviceId, name, games: games(1, "flips", 4, 20_000), bonusStars: 3 });
  const testers = async (id = "flips-4") =>
    (await board(store, id)).entries.filter((e: { tester?: true }) => e.tester).map((e: { name: string }) => e.name);

  it("only the admin makes them, each different", async () => {
    const body = { reward: "tester", count: 1, uses: 1, days: 1 };
    expect((await send("/admin/codes", body)).status).toBe(404);
    expect((await send("/admin/codes", body, Date.now(), "wrong")).status).toBe(404);
    expect((await send("/admin/codes", { ...body, reward: "coins" }, Date.now(), "secret")).status).toBe(400);
    const { codes } = await make(20, 1);
    expect(new Set(codes).size).toBe(20);
    for (const code of codes) expect(code).toMatch(/^FLIP-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  });

  it("entered (however it is typed): the name is marked on every leaderboard, and no one else's", async () => {
    const { codes } = await make(1, 1);
    await join("device-test", "Tess");
    await join("device-other", "Otto");
    expect(await enter("device-test", "FLIP-AAAA-AAAA")).toEqual({ ok: false, reason: "unknown" });
    expect(await enter("device-test", codes[0].toLowerCase().replace(/-/g, " "))).toEqual({ ok: true, reward: "tester" });
    for (const id of ["flips-4", "overall", "bonus"]) expect(await testers(id), id).toEqual(["Tess"]);
    expect(await enter("device-test", codes[0])).toEqual({ ok: true, reward: "tester" }); // (again: nothing changes)
    expect(await enter("device-other", codes[0])).toEqual({ ok: false, reason: "used" });
    await post(store, { deviceId: "device-test", name: "Tessa", games: [] });
    expect(await testers()).toEqual(["Tessa"]); // (kept with a new name)
  });

  it("needs a player on the leaderboards; a shared code works for as many as it says", async () => {
    const { codes } = await make(1, 2);
    expect(await enter("device-aaaa", codes[0])).toEqual({ ok: false, reason: "not joined" });
    for (const id of ["device-aaaa", "device-bbbb", "device-cccc"]) await join(id, id);
    expect((await enter("device-aaaa", codes[0])).ok).toBe(true);
    expect((await enter("device-bbbb", codes[0])).ok).toBe(true);
    expect(await enter("device-cccc", codes[0])).toEqual({ ok: false, reason: "used" });
  });

  const admin = async (path: string, body: unknown) => (await send(path, body, Date.now(), "secret")).json();
  const see = async (path: string) =>
    (await handle(new Request(`${URL_BASE}${path}`, { headers: { authorization: "Bearer secret" } }), store, Date.now(), { adminToken: "secret" })).json();

  it("a code made for someone: the list says for whom, and which player used it", async () => {
    const { codes } = await admin("/admin/codes", { reward: "tester", names: ["Anna", "Bob"], uses: 3, days: 183 });
    expect(codes.map((c: { for: string }) => c.for)).toEqual(["Anna", "Bob"]);
    await join("device-test", "Tess");
    await enter("device-test", codes[0].code);
    await testers(); // (worked out)
    const list = await see("/admin/codes");
    expect(list.find((c: { for: string }) => c.for === "Anna").players).toMatchObject([{ name: "Tess", id: expect.stringMatching(/^[0-9a-f]{16}$/) }]);
    expect(list.find((c: { for: string }) => c.for === "Bob").players).toEqual([]);
  });

  it("a removed code takes its reward from everyone who used it, and is gone", async () => {
    const { codes } = await make(2, 2);
    for (const id of ["device-aaaa", "device-bbbb", "device-cccc"]) await join(id, id);
    await enter("device-aaaa", codes[0]);
    await enter("device-bbbb", codes[0]);
    await enter("device-cccc", codes[1]);
    expect((await send("/admin/codes/remove", { code: codes[0] })).status).toBe(404); // (no password)
    expect(await admin("/admin/codes/remove", { code: codes[0] })).toEqual({ ok: true, players: 2 });
    expect(await testers()).toEqual(["device-cccc"]);
    expect(await enter("device-aaaa", codes[0])).toEqual({ ok: false, reason: "unknown" });
  });

  it("a player's looks removed, a master's too: not back by a code or starting over, only by you", async () => {
    const { codes } = await make(2, 3);
    const games1 = games(1, "flips", 4, 20_000);
    await post(store, { deviceId: "device-test", name: "Tess", games: games1, bonusStars: ALL_BONUS_STARS });
    await join("device-twin", "Tess");
    await join("device-same", "Tess");
    await enter("device-test", codes[0]);
    const looks = async () => (await board(store, "bonus")).entries
      .filter((e: { tester?: true; master?: true }) => e.tester || e.master).length;
    expect(await looks()).toBe(1);

    await post(store, { deviceId: "device-solo", name: "Solo", games: games1, bonusStars: 1 });
    await looks();
    expect((await admin("/admin/looks", { player: "Solo", remove: true })).ok).toBe(false); // (a name, even the only one: never)
    const several = await admin("/admin/looks", { player: "tess", remove: true });
    expect(several.ok).toBe(false); // (a name: none changed; the others are Tess 2 and Tess 3)
    expect(several.found.length).toBe(1);
    const { id } = several.found.find((p: { tester: boolean }) => p.tester);
    expect((await send("/admin/looks", { player: id, remove: true })).status).toBe(404); // (no password)
    expect((await admin("/admin/looks", { player: id, remove: true })).ok).toBe(true);
    expect(await looks()).toBe(0);
    expect((await post(store, { deviceId: "device-test", name: "Tess", games: [] })).rewards).toEqual([]); // (the app hears it)
    expect((await enter("device-test", codes[1])).ok).toBe(false);

    expect((await admin("/admin/looks", { player: id, remove: false })).ok).toBe(true);
    expect(await looks()).toBe(1);
    expect((await post(store, { deviceId: "device-test", name: "Tess", games: [] })).rewards).toEqual(["tester"]);

    await admin("/admin/looks", { player: id, remove: true });
    await send("/leave", { deviceId: "device-test" });
    await join("device-new1", "Tess");
    expect(await enter("device-new1", codes[0])).toEqual({ ok: false, reason: "unknown" });
  });

  it("test1 to test100 work only while testing, and can be removed again there", async () => {
    await join("device-test", "Tess");
    const at = (path: string, body: object, testing: boolean) =>
      handle(new Request(`${URL_BASE}${path}`, { method: "POST", body: JSON.stringify({ deviceId: "device-test", ...body }) }), store, Date.now(), { testing });
    expect(await (await at("/code", { code: "test1" }, false)).json()).toEqual({ ok: false, reason: "unknown" });
    for (const code of ["test0", "test101", "test"]) expect((await (await at("/code", { code }, true)).json()).ok, code).toBe(false);
    for (const code of ["test1", "Test100"]) expect((await (await at("/code", { code }, true)).json()).ok, code).toBe(true);
    expect(await testers()).toEqual(["Tess"]);
    expect((await at("/code/remove", {}, false)).ok).toBe(false);
    expect(await testers()).toEqual(["Tess"]);
    expect((await at("/code/remove", {}, true)).ok).toBe(true);
    expect(await testers()).toEqual([]);
  });

  it("after its last day it can't be entered, but a tester keeps the look, also when starting over", async () => {
    const { codes } = await make(2, 1);
    const late = Date.now() + 184 * DAY;
    await join("device-test", "Tess");
    expect((await enter("device-test", codes[0])).ok).toBe(true);
    expect(await enter("device-test", codes[1], late)).toEqual({ ok: false, reason: "expired" });
    expect(await testers()).toEqual(["Tess"]);
    // (Reset progress: the player leaves and joins as a new one, whose app enters the code again)
    await send("/leave", { deviceId: "device-test" });
    expect(await testers()).toEqual([]);
    expect([...store.data.keys()].filter((k) => k.startsWith("rewards/"))).toEqual([]);
    await join("device-new1", "Tess");
    expect((await enter("device-new1", codes[0], late)).ok).toBe(true);
    expect(await testers()).toEqual(["Tess"]);
  });
});

describe("as many bonus stars", () => {
  it("the first one there ranks higher, and sending the same number again changes nothing", async () => {
    forgetCache();
    const store = memoryStore();
    const start = Date.now() - 1_000_000;
    const send = (name: string, bonusStars: number, at: number) => handle(new Request(`${URL_BASE}/games`, {
      method: "POST", body: JSON.stringify({ deviceId: `device-${name}`, name, games: [], bonusStars }),
    }), store, start + at);
    const names = async (id = "bonus") => (await board(store, id)).entries.filter((e: { value: number }) => e.value > 0).map((e: { name: string }) => e.name);
    await send("Anna", 4999, 1);
    await send("Zed", 5000, 2);
    await send("Anna", 5000, 3);
    await send("Mia", 5000, 4);
    expect(await names()).toEqual(["Zed", "Anna", "Mia"]);
    await send("Zed", 5000, 5);
    expect(await names()).toEqual(["Zed", "Anna", "Mia"]);
    expect((await names("overall"))[0]).toBe("Zed"); // (the points follow the places)

    // (a player from before the time was kept: ahead of the others)
    const key = [...store.data].find(([k, v]) => k.startsWith("players/") && JSON.parse(v).name === "Mia")![0];
    const { bonusAt: _, ...old } = JSON.parse(store.data.get(key)!);
    store.data.set(key, JSON.stringify(old));
    await send("Mia", 5000, 6);
    expect(await names()).toEqual(["Mia", "Zed", "Anna"]);
  });
});

describe("taking back a report", () => {
  it("shows a name again that the reports hid, but not one you hid yourself", async () => {
    forgetCache();
    const store = memoryStore();
    const send = (path: string, body: unknown) => handle(new Request(`${URL_BASE}${path}`, {
      method: "POST", body: JSON.stringify(body), headers: { authorization: "Bearer secret" },
    }), store, Date.now(), { adminToken: "secret" });
    const all = ["device-rude", "device-aaaa", "device-bbbb", "device-cccc"];
    for (const d of all) await post(store, { deviceId: d, name: d, games: games(1, "flips", 4, 20_000) });
    const names = async () => (await board(store, "flips-4")).entries.map((e: { name: string }) => e.name);
    const { id } = (await board(store, "flips-4")).entries.find((e: { name: string }) => e.name === "device-rude");
    const reporters = all.slice(1);
    for (const deviceId of reporters) await send("/report", { deviceId, id });
    expect(await names()).not.toContain("device-rude");

    await send("/report/cancel", { deviceId: "device-none", id }); // (never reported it: nothing changes)
    expect(await names()).not.toContain("device-rude");
    await send("/report/cancel", { deviceId: "device-aaaa", id });
    expect(await names()).toContain("device-rude");

    await send("/admin/hide", { id });
    for (const deviceId of reporters) await send("/report/cancel", { deviceId, id });
    expect([...store.data.keys()].filter((k) => k.startsWith("reports/"))).toEqual([]);
    expect(await names()).not.toContain("device-rude");
  });
});

describe("a player who mastered the game", () => {
  it("has every bonus star: marked on every leaderboard, one star less isn't", async () => {
    forgetCache();
    const store = memoryStore();
    const join = (deviceId: string, name: string, bonusStars: number) =>
      post(store, { deviceId, name, games: games(1, "flips", 4, 20_000), bonusStars });
    await join("device-all1", "Max", ALL_BONUS_STARS);
    await join("device-less", "Nell", ALL_BONUS_STARS - 1);
    for (const id of ["flips-4", "overall", "bonus"]) {
      const { entries } = await board(store, id);
      expect(entries.filter((e: { master?: true }) => e.master).map((e: { name: string }) => e.name), id).toEqual(["Max"]);
    }
  });

  it("mastered a stage: marked only on the leaderboards that stage opens", async () => {
    forgetCache();
    const store = memoryStore();
    const played = [...games(1, "flips", 4, 20_000), ...games(1, "flips", 6, 20_000), ...games(1, "moves", 5, 20_000)];
    // (Zeta, difficulty 6, opens flips 6 and moves 5)
    await post(store, { deviceId: "device-zeta", name: "Zed", games: played, bonusStars: 900, mastered: [6] });
    await post(store, { deviceId: "device-junk", name: "Jun", games: played, bonusStars: 900, mastered: ["6", 6.5, -1] });
    const marked = async (id: string) =>
      (await board(store, id)).entries.filter((e: { master?: true }) => e.master).map((e: { name: string }) => e.name);
    expect(await marked("flips-6")).toEqual(["Zed"]);
    expect(await marked("moves-5")).toEqual(["Zed"]);
    for (const id of ["flips-4", "overall", "bonus"]) expect(await marked(id), id).toEqual([]);
  });

  it("the number of bonus stars is that of the levels in the game", () => {
    const levels = BONUS_TIERS.reduce((n, t) => n + 3 * t.levels.length, 0);
    expect(levels + 5).toBe(ALL_BONUS_STARS); // (5: the final challenge's blue ones, Digamma's five levels after Solve it)
  });
});

describe("names", () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
    forgetCache();
  });
  const name = (deviceId: string, name: string) =>
    handle(new Request(`${URL_BASE}/name`, { method: "POST", body: JSON.stringify({ deviceId, name }) }), store).then((r) => r.json());

  it("each only once (capitals don't count); given back on a new name or leaving", async () => {
    expect(await name("device-anna", "Anna")).toEqual({ ok: true, name: "Anna" });
    expect(await name("device-anne", "ANNA")).toEqual({ ok: false, reason: "taken" });
    expect(await name("device-anna", "anna")).toEqual({ ok: true, name: "anna" }); // (her own, other capitals)
    expect(await name("device-anne", "Player")).toEqual({ ok: false, reason: "taken" }); // (the hidden name)
    expect(await name("device-anne", PETER_NAME)).toEqual({ ok: false, reason: "taken" });
    expect((await name("device-anne", "shithead")).reason).toBe("offensive");
    expect(await name("device-anna", "Hanna")).toMatchObject({ ok: true });
    expect(await name("device-anne", "Anna")).toMatchObject({ ok: true }); // (given back)
    await handle(new Request(`${URL_BASE}/leave`, { method: "POST", body: JSON.stringify({ deviceId: "device-anna" }) }), store);
    expect(await name("device-hann", "Hanna")).toMatchObject({ ok: true });
  });

  it("games sent with a name someone has: the player keeps theirs (a new one gets a number), and the answer says which", async () => {
    await name("device-anna", "Anna");
    expect((await post(store, { deviceId: "device-anna", name: "Anna", games: games(1, "moves", 4, 20_000) })).name).toBe("Anna");
    expect((await post(store, { deviceId: "device-bert", name: "Bert", games: [] })).name).toBe("Bert");
    expect((await post(store, { deviceId: "device-bert", name: "Anna", games: [] })).name).toBe("Bert");
    expect((await post(store, { deviceId: "device-newb", name: "Anna", games: [] })).name).toBe("Anna 2");
  });

  it("from the old layout: games into files of their own; of the same name, the earliest player keeps it", async () => {
    // (two players stored as the server before this one did: all games in the player, no names taken)
    const old = async (deviceId: string, playedAt: number) => {
      const list = games(2, "moves", 4, 20_000);
      list.forEach((g, i) => (g.playedAt = playedAt + i));
      store.data.set(`players/${await sha(deviceId)}`, JSON.stringify({ name: "Sam", games: list, scores: { "moves-4": 150_000 }, counts: { "moves-4": 2 } }));
    };
    await old("device-late", Date.now() - 1000);
    await old("device-earl", Date.now() - 5000);
    const lb = await board(store, "moves-4", "device-earl");
    expect(lb.me.name).toBe("Sam");
    expect(lb.entries.map((e: { name: string }) => e.name).sort()).toEqual([PETER_NAME, "Sam", "Sam 2"]);
    expect(lb.me.games).toBe(2);
    expect(await name("device-thrd", "Sam")).toEqual({ ok: false, reason: "taken" });
    // (the players are small now; their games in a file of their own)
    const earl = JSON.parse(store.data.get(`players/${await sha("device-earl")}`) as string);
    expect(earl.games).toBe(2);
    expect(await gamesOf(store, await sha("device-earl"))).toHaveLength(2);
  });
});

describe("the workhorse", () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
    forgetCache();
  });

  it("starts on a store of the layout before (its own files there, as plain JSON), also on a test deploy", async () => {
    const live = memoryStore();
    store.data.set(`players/${await sha("device-olde")}`, JSON.stringify({ name: "Olde", games: games(2, "moves", 4, 20_000) }));
    for (const s of [store, live]) {
      s.data.set("index", JSON.stringify({ fullAt: 1, players: {}, ranking: 6 }));
      s.data.set("boards/overall", JSON.stringify({ updated: 1, rows: [] }));
      s.data.set("changed/moderation", "1");
    }
    store.data.set("live-view", JSON.stringify({ at: 1, players: {}, hidden: [] }));
    const lb = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4`), store, Date.now(), { rebuildOnRead: true, live })
      .then((r) => r.json());
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Olde", PETER_NAME]);
    expect([...store.data.keys()].filter((k) => /^(index|boards\/|changed\/|live-view)/.test(k))).toEqual([]);
  });

  it("works through the queue; out of time, the rest waits for the next run (nothing is lost)", async () => {
    await rebuild(store);
    await post(store, { deviceId: "device-q001", name: "Que", games: games(2, "moves", 4, 20_000) });
    await post(store, { deviceId: "device-q002", name: "Ue", games: games(2, "moves", 4, 30_000) });
    expect(await rebuild(store, Date.now(), { budget: 0 })).toMatchObject({ changed: 0, waiting: 2 });
    expect(await rebuild(store)).toMatchObject({ changed: 2, waiting: 0 });
    expect([...store.data.keys()].filter((k) => k.startsWith("queue/"))).toEqual([]);
    const lb = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4`), store).then((r) => r.json());
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Que", "Ue", PETER_NAME]);
  });

  it("one run at a time: a second one at the same moment does nothing, and no player is left out", async () => {
    await rebuild(store);
    for (let i = 0; i < 20; i++) await post(store, { deviceId: `device-lock${i}`, name: `Lock ${i}`, games: games(1, "moves", 4, 20_000 + i) });
    const results = await Promise.all([rebuild(store), rebuild(store), rebuild(store)]);
    expect(results.filter((r) => r.busy)).toHaveLength(2);
    const lb = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4`), store).then((r) => r.json());
    expect(lb.players).toBe(21);
    expect(store.data.has("lock")).toBe(false);
    // (a lock left by a run that crashed is taken over after a minute)
    store.data.set("lock", String(Date.now() - 61_000));
    await post(store, { deviceId: "device-late", name: "Late", games: games(1, "moves", 4, 1_000) });
    expect((await rebuild(store)).busy).toBeUndefined();
  });

  it("an app from before (no /name, no bests): joins with its games, a taken name gets a number it is told", async () => {
    await post(store, { deviceId: "device-newer", name: "Ann", games: [] });
    const older = await post(store, { deviceId: "device-older", name: "Ann", games: games(2, "moves", 4, 30_000),
      scores: { "moves-4": 200_000 }, counts: { "moves-4": 2 } });
    expect(older).toMatchObject({ name: "Ann 2", rejected: [] });
    expect(older.accepted).toHaveLength(2);
    // (a new name someone else has: it keeps its own; the best: its current score when lower than its games')
    expect((await post(store, { deviceId: "device-older", name: "Ann", games: [], scores: { "moves-4": 150_000 } })).name).toBe("Ann 2");
    const lb = await board(store, "moves-4", "device-older");
    expect(lb.me).toMatchObject({ name: "Ann 2", games: 2 });
    expect(lb.me.value).toBeLessThanOrEqual(150_000);
  });

  it("with nothing to do: reads, writes nothing", async () => {
    await post(store, { deviceId: "device-idle", name: "Idle", games: games(2, "moves", 4, 20_000) });
    await rebuild(store);
    const before = new Map(store.data);
    expect(await rebuild(store)).toEqual({ changed: 0, waiting: 0 });
    expect(store.data).toEqual(before);
  });

  it("a page of the top for someone who isn't asking for their own place comes from the small view", async () => {
    await post(store, { deviceId: "device-view", name: "Vi", games: games(2, "moves", 4, 20_000) });
    await rebuild(store);
    for (const key of [...store.data.keys()]) if (key.startsWith("lb/")) store.data.delete(key);
    forgetCache();
    const lb = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4&offset=0&limit=10`), store).then((r) => r.json());
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Vi", PETER_NAME]);
  });
});

describe("backups", () => {
  it("keeps the last 7 days, then Mondays, then the first Monday of a month, then of January", () => {
    const today = "2026-12-18"; // (a Friday)
    expect(keepBackup("2026-12-12", today)).toBe(true); // (6 days ago, a Saturday)
    expect(keepBackup("2026-12-11", today)).toBe(false); // (7 days ago, a Friday)
    expect(keepBackup("2026-12-07", today)).toBe(true); // (a Monday)
    expect(keepBackup("2026-11-23", today)).toBe(true); // (a Monday, under a month ago)
    expect(keepBackup("2026-11-16", today)).toBe(false); // (a Monday, over a month ago, not the first)
    expect(keepBackup("2026-11-02", today)).toBe(true); // (the first Monday of November)
    expect(keepBackup("2026-01-05", today)).toBe(true); // (the first Monday of January)
    expect(keepBackup("2025-12-01", today)).toBe(false); // (over a year ago, not January)
    expect(keepBackup("2025-01-06", today)).toBe(true); // (the first Monday of January 2025)
  });

  it("a backup restored: the players, their names and games as they were; later ones gone", async () => {
    const store = memoryStore();
    const backups = memoryStore();
    forgetCache();
    await post(store, { deviceId: "device-kept", name: "Kept", games: games(2, "moves", 4, 20_000) });
    const made = await makeBackup(store, backups, Date.UTC(2026, 11, 18));
    expect(made).toMatchObject({ day: "2026-12-18", games: 1 });
    await post(store, { deviceId: "device-late", name: "Late", games: games(2, "moves", 4, 10_000) });
    await post(store, { deviceId: "device-kept", name: "Renamed", games: [] });
    await restoreBackup(store, backups, "2026-12-18");
    const lb = await board(store, "moves-4");
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Kept", PETER_NAME]);
    expect(await name(store, "device-othr", "Late")).toMatchObject({ ok: true }); // (free again)
    expect(await name(store, "device-othr", "Kept")).toEqual({ ok: false, reason: "taken" });
    // An old snapshot is deleted by a later backup, by the rule above
    await makeBackup(store, backups, Date.UTC(2026, 11, 28));
    expect([...backups.data.keys()].filter((k) => k.startsWith("snapshots/"))).toEqual(["snapshots/2026-12-28"]);
  });
});

describe("a player's medals", () => {
  it("their 1st, 2nd and 3rd places on every leaderboard", async () => {
    const store = memoryStore();
    forgetCache();
    await post(store, { deviceId: "device-gold", name: "Goldie", games: [...games(3, "moves", 4, 10_000), ...games(3, "flips", 4, 50_000)] });
    await post(store, { deviceId: "device-slvr", name: "Silver", games: games(3, "flips", 4, 20_000), bonusStars: 3 });
    const overall = await board(store, "overall");
    const goldie = overall.entries.find((e: { name: string }) => e.name === "Goldie");
    expect(goldie.medals).toEqual([1, 1, 0]);
    const { medals } = await handle(new Request(`${URL_BASE}/player?id=${goldie.id}`), store).then((r) => r.json());
    expect(medals.map((m: { board: string; place: number }) => [m.board, m.place])).toEqual([["moves-4", 1], ["flips-4", 2]]);
    expect(medals[0].value).toBeGreaterThan(0);
    expect((await handle(new Request(`${URL_BASE}/player?id=nonsense`), store)).status).toBe(400);
  });

  it("and their best score on every leaderboard they're on, and their bonus stars (Compare)", async () => {
    const store = memoryStore();
    forgetCache();
    await post(store, { deviceId: "device-cmp", name: "Cmp", games: [...games(2, "moves", 4, 10_000), ...games(2, "flips", 5, 20_000)],
      bests: { "moves-4": 12_345, "flips-5": 23_456 }, bonusStars: 7 });
    const { entries } = await board(store, "overall");
    const { scores, bonus } = await handle(new Request(`${URL_BASE}/player?id=${entries[0].id}`), store).then((r) => r.json());
    expect(scores).toEqual({ "moves-4": 12_345, "flips-5": 23_456 });
    expect(bonus).toBe(7);
    // (their points on Across the Board, and the asking player's own: here the same player)
    const asked = await handle(new Request(`${URL_BASE}/player?id=${entries[0].id}&deviceId=device-cmp`), store).then((r) => r.json());
    expect(asked.points).toBe(entries[0].value);
    expect(asked.myPoints).toBe(entries[0].value);
  });
});

describe("the leaderboard server", () => {
  let store: ReturnType<typeof memoryStore>;
  beforeEach(() => {
    store = memoryStore();
    forgetCache();
  });

  it("keeps real games once, and refuses made-up ones", async () => {
    const real = game("moves", 4, 20_000);
    const fake = { ...game("moves", 4, 20_000), moves: [] }; // (a "win" without a solve)
    const result = await post(store, { deviceId: "device-aaaa", name: "Ann", games: [real, fake] });
    expect(result.accepted).toEqual([real.id]);
    expect(result.rejected).toEqual([{ id: fake.id, reason: "not a solve by the rules" }]);
    const again = await post(store, { deviceId: "device-aaaa", name: "Ann", games: [real] });
    expect(again.accepted).toEqual([real.id]);
    // (a batch sent again is stored again, and counted once)
    const hash = [...store.data.keys()].find((k) => k.startsWith("players/"))!.slice("players/".length);
    expect((await gamesOf(store, hash)).map((g) => g.id)).toEqual([real.id]);
  });

  it("shows a player once, even with stray copies in the storage (the local test server's)", async () => {
    await post(store, { deviceId: "device-once", name: "Una", games: games(2, "flips", 4, 20_000) });
    const [key, value] = [...store.data].find(([k]) => k.startsWith("players/"))!;
    store.data.set("players/.fs22mc69v2n", value); // (a half-written copy, as on Windows)
    forgetCache();
    const lb = await board(store, "flips-4");
    expect(key).toMatch(/^players\/[0-9a-f]{64}$/);
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Una", PETER_NAME]);
  });

  it("ranks by score from the first game; one great game doesn't beat many good ones; a name taken gets a number", async () => {
    await post(store, { deviceId: "device-slow", name: "Sam", games: games(20, "moves", 4, 90_000) });
    await post(store, { deviceId: "device-fast", name: "sam", games: games(20, "moves", 4, 30_000) });
    await post(store, { deviceId: "device-new1", name: "Newbie", games: games(1, "moves", 4, 10_000) });
    const lb = await board(store, "moves-4", "device-slow");
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["sam 2", "Sam", "Newbie", PETER_NAME]);
    expect(lb.entries[1].me).toBe(true);
    expect(lb.me.rank).toBe(2);
    expect(lb.players).toBe(4);
  });

  it("gives a page of a leaderboard: offset and limit, with the right places", async () => {
    await post(store, { deviceId: "device-slow", name: "Sam", games: games(3, "moves", 4, 90_000) });
    await post(store, { deviceId: "device-fast", name: "Ann", games: games(3, "moves", 4, 30_000) });
    await post(store, { deviceId: "device-mid1", name: "Bo", games: games(3, "moves", 4, 60_000) });
    const page = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4&offset=1&limit=2&deviceId=device-fast`), store)
      .then((r) => r.json());
    expect(page.entries.map((e: { rank: number; name: string }) => [e.rank, e.name])).toEqual([[2, "Bo"], [3, "Sam"]]);
    expect(page.me).toMatchObject({ rank: 1, name: "Ann" }); // (your place, also when not on the page)
    expect(page.players).toBe(4);
    // (nonsense is cut to what makes sense; without them: the top 100)
    const odd = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4&offset=-5&limit=9999`), store).then((r) => r.json());
    expect(odd.entries).toHaveLength(4);
  });

  it("the score starts at 5:00 and moves scoreRate towards each game; a loss (at this score) counts as 5:00", async () => {
    // (in the order played: the times as sent)
    const list = [game("flips", 4, 60_000), game("flips", 4, 0, false), game("flips", 4, 120_000)];
    list.forEach((g, i) => (g.playedAt = Date.now() - 1000 * (3 - i)));
    await post(store, { deviceId: "device-loss", name: "Lou", games: list });
    let expected = TIME_LIMIT;
    for (const [i, t] of [60_000, TIME_LIMIT, 120_000].entries()) expected = (1 - scoreRate(i)) * expected + scoreRate(i) * t;
    expect((await board(store, "flips-4")).entries[0].value).toBeCloseTo(expected, 6);
  });

  it("points: 1 for the 1st, 0 for the last, smooth in between, the top counting most", () => {
    expect(pointsAt(1, 1)).toBe(1); // (alone)
    expect(pointsAt(1, 1000)).toBe(1);
    expect(pointsAt(1000, 1000)).toBeCloseTo(0);
    // (at POINTS_CURVE 4.394: the top 10% 0.64, the top quarter 0.33, the middle 0.10)
    expect(pointsAt(101, 1001)).toBeCloseTo(0.640, 3);
    expect(pointsAt(251, 1001)).toBeCloseTo(0.325, 3);
    expect(pointsAt(501, 1001)).toBeCloseTo(0.100, 3);
    // (one place more or less changes little: from 49% to 51% of 1,000 players, 0.01)
    expect(pointsAt(490, 1000) - pointsAt(510, 1000)).toBeLessThan(0.02);
    // (the top counts most: the first tenth of the places is worth more than the other nine)
    expect(pointsAt(1, 1001) - pointsAt(101, 1001)).toBeLessThan(pointsAt(101, 1001));
  });

  it("overall: the average points over the leaderboards, out of 100; medals: the 1st, 2nd and 3rd places, counted", async () => {
    // moves-4: Ann 1st, Bob 2nd, Cy 3rd (of 3). flips-5: Ann 1st, Cy 2nd (of 2). moves-5: Cy alone.
    await post(store, { deviceId: "device-ann", name: "Ann", games: [...games(MANY, "moves", 4, 20_000), ...games(MANY, "flips", 5, 50_000)] });
    await post(store, { deviceId: "device-bob", name: "Bob", games: games(MANY, "moves", 4, 30_000) });
    await post(store, { deviceId: "device-cy", name: "Cy", games: [...games(MANY, "moves", 4, 40_000), ...games(MANY, "flips", 5, 60_000), ...games(MANY, "moves", 5, 90_000)] });
    const lb = await board(store, "overall", "device-cy");
    // Over the three leaderboards (one not played: 0), Peter counted as a player on each. Ann: 1st,
    // 1st = 2/3; Cy: 3rd of 4 (0.042), 2nd of 3 (0.100), 1st = 0.38; Bob: 2nd of 4 (0.222) = 0.07
    expect(lb.entries.map((e: { name: string; value: number; medals: number[] }) => [e.name, +e.value.toFixed(1), e.medals])).toEqual([
      ["Ann", 66.7, [2, 0, 0]], ["Cy", 38.1, [1, 1, 1]], ["Bob", 7.4, [0, 1, 0]], [PETER_NAME, 0, [0, 0, 0]],
    ]);
    expect(lb.me).toMatchObject({ rank: 2, name: "Cy" });
  });

  it("a test deploy shows the live site's players too (read only), with its own games", async () => {
    // The live site: two players. The test deploy (store): one player of its own.
    const live = memoryStore();
    await post(live, { deviceId: "device-live1", name: "Liv", games: games(MANY, "moves", 4, 10_000), bonusStars: 30 });
    await post(live, { deviceId: "device-live2", name: "Lou", games: games(MANY, "flips", 5, 40_000) });
    await post(store, { deviceId: "device-test", name: "Tester", games: games(MANY, "moves", 4, 20_000) });
    await rebuild(live); // (the live site's own schedule)
    const liveBefore = new Map(live.data);
    const read = (id: string, at = Date.now()) =>
      handle(new Request(`${URL_BASE}/leaderboard?board=${id}&deviceId=device-test`), store, at, { rebuildOnRead: true, live })
        .then((r) => r.json());
    const names = (lb: { entries: { name: string }[] }) => lb.entries.map((e) => e.name);
    expect(names(await read("overall"))).toEqual(expect.arrayContaining(["Liv", "Lou", "Tester", PETER_NAME]));
    expect(names(await read("moves-4"))).toEqual(["Liv", "Tester", PETER_NAME]);
    expect(names(await read("bonus"))).toEqual(["Liv"]);
    expect((await read("moves-4")).me).toMatchObject({ name: "Tester", rank: 2 });
    // (nothing written on the live site; no live player copied as a player of the test deploy)
    expect(live.data).toEqual(liveBefore);
    expect([...store.data.keys()].filter((k) => k.startsWith("players/"))).toHaveLength(1);
    // A new live player shows once the live players are read again (at most once a minute)
    await post(live, { deviceId: "device-live3", name: "Lea", games: games(MANY, "moves", 4, 5_000) });
    await rebuild(live);
    forgetCache();
    expect(names(await read("moves-4"))).not.toContain("Lea");
    forgetCache();
    expect(names(await read("moves-4", Date.now() + 61_000))[0]).toBe("Lea");
  });

  it("overall: 1st on every leaderboard is 100 points; the last real player is still above Peter", async () => {
    await post(store, { deviceId: "device-top", name: "Top", games: [...games(MANY, "moves", 4, 10_000), ...games(MANY, "flips", 5, 10_000)] });
    await post(store, { deviceId: "device-two", name: "Two", games: [...games(MANY, "moves", 4, 20_000), ...games(MANY, "flips", 5, 20_000)] });
    const lb = await board(store, "overall");
    expect(lb.entries[0]).toMatchObject({ name: "Top", medals: [2, 0, 0] });
    expect(lb.entries[0].value).toBeCloseTo(100);
    expect(lb.entries[1].value).toBeCloseTo(10.00); // (2nd of 3, with Peter)
  });

  it("overall: the best on one leaderboard ranks below someone who plays many", async () => {
    // Ace: the fastest on moves-4 only. Allround: slower there, but also on 5 more leaderboards
    await post(store, { deviceId: "device-ace", name: "Ace", games: games(MANY, "moves", 4, 5_000) });
    await post(store, { deviceId: "device-all", name: "Allround", games: [
      ...games(2, "moves", 4, 200_000), // (6 leaderboards: moves-4, and flips 4 to 8)
      ...[4, 5, 6, 7, 8].flatMap((d) => games(2, "flips", d, 200_000)),
    ] });
    const lb = await board(store, "overall");
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Allround", "Ace", PETER_NAME]);
  });

  it("overall: equal points go to the lowest average score", async () => {
    await post(store, { deviceId: "device-slow", name: "Slow", games: [...games(MANY, "moves", 4, 20_000), ...games(MANY, "flips", 5, 90_000)] });
    await post(store, { deviceId: "device-quick", name: "Quick", games: [...games(MANY, "moves", 4, 30_000), ...games(MANY, "flips", 5, 50_000)] });
    // Both a 1st and a 2nd of 2 (equal points); Quick's average score (30 and 50 s) beats Slow's (20 and 90 s)
    const lb = await board(store, "overall");
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Quick", "Slow", PETER_NAME]);
  });

  it("a player who leaves is deleted: their data, and from the leaderboards", async () => {
    await post(store, { deviceId: "device-leaver", name: "Lea", games: games(MANY, "moves", 4, 10_000) });
    await post(store, { deviceId: "device-stayer", name: "Sam", games: games(MANY, "moves", 4, 12_000) });
    expect((await board(store, "moves-4")).entries.length).toBe(3);
    const leave = (deviceId: string) =>
      handle(new Request(`${URL_BASE}/leave`, { method: "POST", body: JSON.stringify({ deviceId }) }), store);
    expect((await leave("device-leaver")).status).toBe(200);
    await rebuild(store);
    const names = (await board(store, "moves-4")).entries.map((e: { name: string }) => e.name);
    expect(names).toEqual(["Sam", PETER_NAME]);
    expect([...store.data.values()].join()).not.toContain("Lea");
    expect((await leave("x")).status).toBe(400); // (not a device id)
  });

  it("bonus stars: the most first, only players with one or more, also without ranked games; and overall, as one leaderboard more", async () => {
    expect((await board(store, "bonus")).entries).toEqual([]); // (no Peter here)
    await post(store, { deviceId: "device-bonus-a", name: "Ada", games: [], bonusStars: 12 });
    await post(store, { deviceId: "device-bonus-b", name: "Bo", games: games(MANY, "moves", 4, 10_000), bonusStars: 40 });
    await post(store, { deviceId: "device-bonus-c", name: "Cy", games: games(MANY, "moves", 4, 11_000), bonusStars: 0 });
    await post(store, { deviceId: "device-bonus-d", name: "Di", games: [], bonusStars: -3 }); // (not a number of stars)
    const lb = await board(store, "bonus", "device-bonus-a");
    expect(lb.entries.map((e: { name: string; value: number }) => [e.name, e.value])).toEqual([["Bo", 40], ["Ada", 12]]);
    expect(lb.me).toMatchObject({ rank: 2, name: "Ada", value: 12 });
    // Overall counts the bonus stars as one leaderboard more: Bo, 1st on moves-4 and on bonus stars,
    // has 100 points and two golds; Cy (2nd of 3 on moves-4, with Peter) and Ada (2nd of 2 on bonus stars, no
    // games) come after: Cy has some points, Ada, last there, has 0
    const overall = (await board(store, "overall")).entries;
    expect(overall.map((e: { name: string }) => e.name)).toEqual(["Bo", "Cy", "Ada", PETER_NAME]);
    expect(overall[0]).toMatchObject({ name: "Bo", value: 100, medals: [2, 0, 0] });
    expect(overall[2]).toMatchObject({ name: "Ada", medals: [0, 1, 0] });
    // More stars later: the new count
    await post(store, { deviceId: "device-bonus-a", name: "Ada", games: [], bonusStars: 60 });
    expect((await board(store, "bonus")).entries[0]).toMatchObject({ name: "Ada", value: 60 });
    // A name only on this leaderboard can be reported too
    const report = await handle(new Request(`${URL_BASE}/report`, {
      method: "POST", body: JSON.stringify({ deviceId: "device-bonus-b", id: lb.entries[1].id }),
    }), store);
    expect(await report.json()).toEqual({ ok: true });
  });

  it("never shows a device id; no one else can remove a player", async () => {
    await post(store, { deviceId: "secret-device-id", name: "Zed", games: games(MANY, "moves", 4, 10_000) });
    const response = await handle(new Request(`${URL_BASE}/leaderboard?board=moves-4`), store);
    expect(await response.clone().text()).not.toContain("secret-device-id");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect([...store.data.keys()].join()).not.toContain("secret-device-id");
    const remove = await handle(new Request(`${URL_BASE}/player`, { method: "DELETE", body: JSON.stringify({ deviceId: "secret-device-id" }) }), store);
    expect(remove.status).toBe(404);
    expect((await board(store, "moves-4")).entries.length).toBe(2); // (Zed and Peter)
  });

  it("test deploys (an address with --) keep their games apart from the live site's", () => {
    expect(storeName("https://fliptilespuzzle.netlify.app/api/ranked/games")).toBe("ranked");
    expect(storeName("https://6738a1b2c3--fliptilespuzzle.netlify.app/api/ranked/games")).toBe("ranked-test");
    expect(storeName("https://deploy-preview-3--fliptilespuzzle.netlify.app/api/ranked/games")).toBe("ranked-test");
  });

  it("Peter Pathetic is on every leaderboard, last, with the worst score; below even a player who only lost", async () => {
    for (const id of ["overall", "moves-4", "flips-12"]) {
      const lb = await board(store, id);
      expect(lb.entries).toEqual([{ rank: 1, id: "0000000000000000", name: PETER_NAME, value: id === "overall" ? 0 : TIME_LIMIT, games: 0, me: false,
        ...(id === "overall" ? { medals: [0, 0, 0] } : {}) }]);
    }
    await post(store, { deviceId: "device-loser", name: "Lou", games: [game("moves", 4, 0, false)] });
    expect((await board(store, "moves-4")).entries.map((e: { name: string }) => e.name)).toEqual(["Lou", PETER_NAME]);
  });

  it("shows the best score the player's app reports, on leaderboards where it has their games", async () => {
    await post(store, { deviceId: "device-own", name: "Own", games: games(3, "moves", 4, 60_000), bests: { "moves-4": 204_000 } });
    expect((await board(store, "moves-4")).entries[0]).toMatchObject({ name: "Own", value: 204_000, games: 3 });
    // A later send with only scores (no new games) updates it
    await post(store, { deviceId: "device-own", name: "Own", games: [], bests: { "moves-4": 199_000 } });
    forgetCache();
    expect((await board(store, "moves-4")).entries[0].value).toBe(199_000);
  });

  it("ranks by the best score: bad games after it cost no place; an older app (no bests) by its games' best", async () => {
    const list = [...games(20, "moves", 4, 30_000), ...Array.from({ length: 5 }, () => game("moves", 4, 0, false))];
    list.forEach((g, i) => (g.playedAt = Date.now() - 1000 * (list.length - i)));
    await post(store, { deviceId: "device-best", name: "Bea", games: list }); // (an older app: no bests)
    await post(store, { deviceId: "device-even", name: "Eve", games: games(20, "moves", 4, 40_000) });
    const lb = await board(store, "moves-4");
    expect(lb.entries.map((e: { name: string }) => e.name)).toEqual(["Bea", "Eve", PETER_NAME]);
    const { score, best } = statsOf(list)["moves-4"]!;
    expect(best).toBeLessThan(score);
    expect(lb.entries[0].value).toBeCloseTo(best, 6);
  });

  it("shows the number of games the player's app reports (games lost on the way don't count)", async () => {
    await post(store, { deviceId: "device-count", name: "Count", games: games(3, "moves", 4, 60_000), counts: { "moves-4": 99 } });
    expect((await board(store, "moves-4")).entries[0]).toMatchObject({ name: "Count", games: 99 });
    // Not a whole number above 0, or a leaderboard without their games: ignored
    await post(store, { deviceId: "device-count", name: "Count", games: [], counts: { "moves-4": -1, "flips-9": 5 } });
    forgetCache();
    expect((await board(store, "moves-4")).entries[0].games).toBe(99);
    expect((await board(store, "flips-9")).entries.map((e: { name: string }) => e.name)).toEqual([PETER_NAME]);
  });

  it("ignores a reported score without games there, or that isn't a time from 0:00 to 5:00", async () => {
    await post(store, { deviceId: "device-odd", name: "Odd", games: games(2, "moves", 4, 60_000),
      scores: { "flips-9": 1_000, "moves-4": -5, "nonsense": 7 } });
    const own = (await board(store, "moves-4")).entries[0];
    expect(own.name).toBe("Odd");
    expect(own.value).toBeGreaterThan(0); // (worked out from the games: the -5 is ignored)
    expect((await board(store, "flips-9")).entries.map((e: { name: string }) => e.name)).toEqual([PETER_NAME]);
  });

  it("says when the leaderboards were last worked out", async () => {
    const lb = await board(store, "moves-4");
    expect(typeof lb.updated).toBe("number");
    expect(Math.abs(lb.updated - Date.now())).toBeLessThan(60_000);
  });

  it("refuses bad requests", async () => {
    expect((await handle(new Request(`${URL_BASE}/leaderboard?board=moves-99`), store)).status).toBe(404);
    expect((await handle(new Request(`${URL_BASE}/games`, { method: "POST", body: "nonsense" }), store)).status).toBe(400);
    expect((await handle(new Request(`${URL_BASE}/games`, { method: "POST", body: JSON.stringify({ deviceId: "x", games: [] }) }), store)).status).toBe(400);
    expect(cleanName("  <b>Ann</b>\u0000 ")).toBe("bAnn/b");
    expect(cleanName("")).toBe("Player");
  });
});
