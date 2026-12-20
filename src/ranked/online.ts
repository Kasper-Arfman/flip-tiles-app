// The online leaderboards (the server: netlify/leaderboard.ts). Only for a player who joined
// them (ranked.ts, join): then their name, their random device id, their ranked games, their
// number of bonus stars (the Bonus stars leaderboard) and the stages they mastered (a blue name on
// the leaderboards those open) are sent; nothing else, and nothing at all
// before joining.
//
// Offline is normal: games wait on the device (pendingGames) and are sent at the next chance
// (when the app starts, after each game, when the connection comes back).
import { Capacitor } from "@capacitor/core";
import { log } from "../log";
import { bonusStars, isHero, masteredStages } from "../progress";
import type { Entry, Reward } from "../../netlify/leaderboard";
import { clearGames, clearRewards, codesToSend, deviceId, forgetCode, hasJoined, join, keepReward, leave, markUploaded, myStats, pendingGames, playerName, syncRewards } from "./ranked";
import type { BoardId } from "./rules";
import { HIDDEN_NAME } from "./names";

// Where the site is. On the web: the site the game came from. In the apps: this address, the
// Netlify site (set it before a release: npm run release-check reminds you). A build of the
// `test` branch is pointed at the test server instead (VITE_SERVER_URL, set by the release
// workflows: docs/developer/testing/test-branch.md), so its games stay off the real leaderboards.
export const SERVER_URL = import.meta.env.VITE_SERVER_URL || "https://fliptilespuzzle.netlify.app";
// (While developing: the server at the page's own address, which is the local one under
// `npm run serve`, so tests never reach the live leaderboards; plain `npm run dev` has none.)
const api = (path: string) => `${Capacitor.isNativePlatform() ? SERVER_URL : "."}/api/ranked${path}`;

async function call(path: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(api(path), {
      ...init,
      signal: controller.signal,
      headers: init?.body ? { "content-type": "application/json" } : undefined,
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

let sending: Promise<void> | null = null;
// Games per request: the server takes up to 200, but checks each with the solver (up to 0.15 s for
// the hardest), and Netlify stops a request after about 10 s: 50 always fit
const BATCH = 50;
// The number of bonus stars the server last got (in this session; -1: none yet): sent again when
// it changed, also with no games waiting
let sentBonus = -1;
let sentHero = false; // (the Flip Hero last sent: a change is sent too)

// Send the games the server doesn't have yet (one send at a time); quietly does nothing offline.
// At most BATCH games a request: more are sent in more requests, one after the
// other, until none are left. `always`: also with no games waiting (to send a new name).
export function sendGames(always = false): Promise<void> {
  if (!hasJoined() || (!always && !pendingGames().length && bonusStars() === sentBonus && isHero() === sentHero)) return sending ?? Promise.resolve();
  sending ??= (async () => {
    try {
      for (;;) {
        const waiting = pendingGames().length;
        const games = pendingGames().slice(0, BATCH);
        const bonus = bonusStars();
        const hero = isHero();
        const result = await call("/games", {
          method: "POST",
          // (with the scores and numbers of games shown in the game, which the leaderboards show too,
          // and the bonus stars)
          body: JSON.stringify({
            deviceId: deviceId(), name: playerName(), games, scores: myScores(), bests: myBests(), counts: myCounts(),
            bonusStars: bonus, mastered: masteredStages(), hero,
          }),
        });
        sentBonus = bonus;
        sentHero = hero;
        // (a refused game is never accepted later: it isn't sent again)
        markUploaded(result.accepted, result.rejected.map((r: { id: string }) => r.id));
        for (const r of result.rejected) log("warn", `Ranked: the server refused game ${r.id}: ${r.reason}`);
        // (the name the server has: another one when someone else has the one sent, see /name)
        if (typeof result.name === "string" && result.name !== playerName() && result.name !== HIDDEN_NAME) join(result.name);
        // (who left or started over is a new player: their promo codes again)
        if (result.rewards) syncRewards(result.rewards);
        // (the next BATCH, if any; stopped when a send got none of them through, so it can't loop)
        if (!pendingGames().length || pendingGames().length >= waiting) break;
      }
      for (const code of codesToSend()) {
        const answer = await sendCode(code);
        if ("reason" in answer && answer.reason === "unknown") forgetCode(code); // (you removed it)
      }
    } catch (error) {
      log("info", `Ranked: games not sent now (${String(error)}); later`);
    } finally {
      sending = null;
    }
  })();
  return sending;
}

// --- promo codes ------------------------------------------------------------------------------
// Entered on the debug screen. The server knows the codes and what each gives (netlify/leaderboard.ts,
// REWARDS; scripts/promo-codes.mjs makes them).
export type CodeResult = { reward: Reward } | { reason: "not joined" | "unknown" | "expired" | "used" | "offline" };

async function sendCode(code: string): Promise<CodeResult> {
  const result = await call("/code", { method: "POST", body: JSON.stringify({ deviceId: deviceId(), code }) });
  if (result.ok) keepReward(result.reward, code);
  log("info", `Ranked: promo code ${result.ok ? `accepted (${result.reward})` : `refused (${result.reason})`}`);
  return result.ok ? { reward: result.reward } : { reason: result.reason };
}

export async function enterCode(code: string): Promise<CodeResult> {
  if (!hasJoined()) return { reason: "not joined" }; // (nothing is sent before joining: see the top)
  await sendGames(true); // (so the server knows the player)
  try {
    return await sendCode(code);
  } catch {
    return { reason: "offline" };
  }
}

// For testing: without the rewards again (the live server refuses this: false)
export async function removeRewards(): Promise<boolean> {
  try {
    await call("/code/remove", { method: "POST", body: JSON.stringify({ deviceId: deviceId() }) });
    clearRewards();
    return true;
  } catch {
    return false;
  }
}

export interface Leaderboard {
  board: BoardId;
  entries: Entry[];
  me: Entry | null;
  players: number;
  updated?: number; // when the server last worked the leaderboards out (ms since 1970)
}

// A leaderboard, or a page of it (`limit` entries from place offset + 1). Anyone can look; only a
// player who joined sends their id along (to be found in it), unless `findMe` is false (the server
// then answers from a small file: see netlify/leaderboard.ts, the views).
// Each page is kept on the device (savedLeaderboard): shown at once next time, and offline.
export async function fetchLeaderboard(board: BoardId, page?: { offset: number; limit: number }, findMe = true): Promise<Leaderboard> {
  await sendGames(); // (so the player's own latest games count)
  const id = hasJoined() && findMe ? `&deviceId=${encodeURIComponent(deviceId())}` : "";
  const range = page ? `&offset=${page.offset}&limit=${page.limit}` : "";
  const data: Leaderboard = await call(`/leaderboard?board=${board}${id}${range}`);
  try {
    localStorage.setItem(savedKey(board, page?.offset ?? 0, !!id), JSON.stringify(data));
  } catch {
    // (no storage: not kept)
  }
  return data;
}

const savedKey = (board: BoardId, offset: number, mine: boolean) => `flip-tiles-board:${board}:${offset}:${mine ? "me" : "all"}`;

// The page last fetched (fetchLeaderboard), as it was then (its `updated` says when), or null
export function savedLeaderboard(board: BoardId, offset: number): Leaderboard | null {
  try {
    const text = localStorage.getItem(savedKey(board, offset, hasJoined()));
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// --- names -----------------------------------------------------------------------------------
// A name belongs to one player (the server: netlify/leaderboard.ts, takeName). Joining, or a new
// name, asks the server first: "ok" (the name is the player's now, here too), "taken", or
// "offensive". Throws when the server can't be reached: a name needs a connection.
export async function claimName(name: string): Promise<"ok" | "taken" | "offensive"> {
  await sending; // (not while games are on their way with the old name)
  let answer: { ok: boolean; name?: string; reason?: string };
  try {
    answer = await call("/name", { method: "POST", body: JSON.stringify({ deviceId: deviceId(), name }) });
  } catch (error) {
    // A server from before names were unique (no /name: 404): the name as before, sent with the games
    if (!String(error).startsWith("Error: 404")) throw error;
    answer = { ok: true, name };
  }
  if (!answer.ok) return answer.reason === "offensive" ? "offensive" : "taken";
  join(answer.name!);
  return "ok";
}

// A player's medals (their 1st, 2nd and 3rd places), best scores and bonus stars, for the popup
// of a name and its Compare. Kept on the device (savedPlayer, the last PLAYERS_KEPT players looked
// at), so a popup opens at once with what was seen before (also offline) and then shows the
// server's answer.
export type Medals = { board: BoardId | "bonus"; place: number; value: number }[];
export interface PlayerInfo {
  medals: Medals;
  scores: Partial<Record<BoardId, number>>; // the best score on each leaderboard they're on (ms)
  bonus?: number; // their bonus stars
  points?: number; // their points on Across the Board (0 to 100)
  myPoints?: number; // yours, when this device's player has joined (the same moment as theirs)
}
const PLAYERS_KEY = "flip-tiles-players-v2"; // (v1, "flip-tiles-medals", kept the medals only)
const PLAYERS_KEPT = 50;
const keptPlayers = (): Record<string, PlayerInfo> => {
  try {
    return JSON.parse(localStorage.getItem(PLAYERS_KEY) ?? "{}");
  } catch {
    return {};
  }
};
export async function fetchPlayer(id: string): Promise<PlayerInfo> {
  const me = hasJoined() ? `&deviceId=${encodeURIComponent(deviceId())}` : "";
  const { medals, scores, bonus, points, myPoints }: PlayerInfo = await call(`/player?id=${encodeURIComponent(id)}${me}`);
  const answer: PlayerInfo = {
    medals, scores, ...(bonus ? { bonus } : {}),
    ...(points !== undefined ? { points } : {}), ...(myPoints !== undefined ? { myPoints } : {}),
  };
  // (this player last, so the ones looked at longest ago are dropped first)
  const { [id]: _, ...others } = keptPlayers();
  const kept = Object.entries({ ...others, [id]: answer }).slice(-PLAYERS_KEPT);
  try {
    localStorage.setItem(PLAYERS_KEY, JSON.stringify(Object.fromEntries(kept)));
    localStorage.removeItem("flip-tiles-medals");
  } catch {
    // (no storage: not kept)
  }
  return answer;
}
export const savedPlayer = (id: string): PlayerInfo | null => keptPlayers()[id] ?? null;

// Your own best score on each leaderboard you played, and your bonus stars (Compare: from this
// device, as the leaderboards show them)
export const myInfo = () => ({ scores: myBests() as Partial<Record<BoardId, number>>, bonus: bonusStars() });

// --- reporting a name ------------------------------------------------------------------------
// A player can report a name on the leaderboards as offensive. It is hidden on this device at
// once (also for a player who didn't join: blocking it), and, for a player who joined, sent to
// the server: a name reported by a few players is hidden for everyone (netlify/leaderboard.ts).
// Tapping the hidden name shows it again and takes the report back.
const REPORTED_KEY = "flip-tiles-reported";

function reportedIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(REPORTED_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export const isReported = (id: string | undefined) => !!id && reportedIds().includes(id);

export async function reportName(id: string) {
  try {
    localStorage.setItem(REPORTED_KEY, JSON.stringify([...new Set([...reportedIds(), id])].slice(-500)));
  } catch {
    // (no storage: hidden until the screen is left)
  }
  // (nothing is sent before joining: see the top)
  if (!hasJoined()) return;
  try {
    await call("/report", { method: "POST", body: JSON.stringify({ deviceId: deviceId(), id }) });
  } catch (error) {
    log("info", `Ranked: report not sent (${String(error)})`);
  }
}

export async function cancelReport(id: string) {
  try {
    localStorage.setItem(REPORTED_KEY, JSON.stringify(reportedIds().filter((other) => other !== id)));
  } catch {
    // (no storage: then nothing was hidden either)
  }
  if (!hasJoined()) return;
  try {
    await call("/report/cancel", { method: "POST", body: JSON.stringify({ deviceId: deviceId(), id }) });
  } catch (error) {
    log("info", `Ranked: report not taken back (${String(error)})`);
  }
}

// --- leaving the leaderboards ----------------------------------------------------------------
// The player's name and games deleted on the server, then the device is off the leaderboards
// (ranked.ts, leave). Needs a connection: throws when the server can't be reached, and then
// nothing changes on the device.
export async function leaveLeaderboards() {
  if (!hasJoined()) return;
  await sending; // (not while games are on their way: they would make the player again)
  await call("/leave", { method: "POST", body: JSON.stringify({ deviceId: deviceId() }) });
  leave();
  sentBonus = -1;
  sentHero = false;
  try {
    localStorage.removeItem(TOP_KEY);
  } catch {
    // (no storage)
  }
  log("info", "Ranked: left the leaderboards (deleted on the server)");
}

// Start over: every ranked game deleted, on the server too. A player who joined leaves the
// leaderboards and joins again under the same name, as a new player without games. Throws, with
// nothing changed, when they joined and the server can't be reached.
export async function resetRanked() {
  const name = hasJoined() ? playerName() : null;
  await leaveLeaderboards();
  clearGames();
  if (name) {
    join(name);
    void sendGames(true); // (the name and the bonus stars, which stay)
  }
  log("info", "Ranked: all games reset");
}

// The name of the world's #1 on Across the Board, for the home screen. Asked at most once a
// minute; the last one known is kept on the device, so it shows offline too. None while only
// Peter Pathetic is there (the made-up player: the only one with no games), or when this device
// reported the name.
const TOP_KEY = "flip-tiles-top-player";
let topAsked = 0;

export function knownTopPlayer(): string | null {
  try {
    return localStorage.getItem(TOP_KEY);
  } catch {
    return null;
  }
}

export async function fetchTopPlayer(): Promise<string | null> {
  if (Date.now() - topAsked < 60_000) return knownTopPlayer();
  topAsked = Date.now();
  const { entries } = await fetchLeaderboard("overall", { offset: 0, limit: 1 }, false);
  const top = entries[0]?.games > 0 && !isReported(entries[0].id) ? entries[0].name : null;
  try {
    if (top) localStorage.setItem(TOP_KEY, top);
    else localStorage.removeItem(TOP_KEY);
  } catch {
    // (no storage: shown this time only)
  }
  return top;
}

// Send what is waiting, at the start and whenever the connection comes back
export function startSending() {
  void sendGames(true); // (always once: the scores, also with no new games)
  window.addEventListener("online", () => void sendGames());
}

// The scores shown in the game, per leaderboard (sent with the games)
const myScores = () =>
  Object.fromEntries(Object.entries(myStats()).map(([id, s]) => [id, Math.round(s!.score)]));
// ... the best scores, which the leaderboards rank by
const myBests = () =>
  Object.fromEntries(Object.entries(myStats()).map(([id, s]) => [id, Math.round(s!.best)]));
// ... and the numbers of games
const myCounts = () => Object.fromEntries(Object.entries(myStats()).map(([id, s]) => [id, s!.games]));
