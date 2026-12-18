// Backups of the leaderboards' data, in a store of their own ("ranked-backups"), made once a day
// (functions/ranked-backup.mts starts functions/ranked-backup-background.mts, which may run 15
// minutes). Restored with the admin request /admin/restore (leaderboard.ts).
//
// A backup is two parts:
//   snapshots/<YYYY-MM-DD>   * everything but the games, as it was that day: the players (small
//                            files: names, scores), names taken, promo codes, rewards, reports,
//                            hidden names. Packed (leaderboard.ts, pack): small.
//   games/<hash>/<time>      * the game batches, copied once: a batch is never changed after it is
//                            written, so each day only the new ones are copied. Shared by all
//                            snapshots; a restore takes those of the players in its snapshot.
// Not backed up: what the workhorse works out from the rest (the index, the leaderboards, the
// queue). After a restore it works them out again (afterRestore).
//
// Which snapshots are kept (keepBackup), with the age counted from today:
//   - the last 7 days: every one;
//   - older: only Mondays;
//   - older than a month: only the first Monday of its month;
//   - older than a year: only the first Monday of January.
// So there are about 7 + 4 + 11 snapshots, and one more for every year.
import { afterRestore, pack, unpack, type KeyValueStore } from "./leaderboard";

const SNAPSHOTS = "snapshots/";
const GAMES = "games/";
// What a snapshot holds (games/ apart; the rest is worked out again)
const KEPT = ["players/", "names/", "codes/", "rewards/", "plain/", "hidden/", "reports/"];
const BATCH = 50;

async function each<T>(items: T[], f: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += BATCH) await Promise.all(items.slice(i, i + BATCH).map(f));
}

// "2026-12-18" (the day in UTC)
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
// The same day, `months` months earlier (the 31st of a shorter month: its last day)
function monthsBefore(day: string, months: number): string {
  const d = new Date(ms(day));
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return dayOf(target.getTime());
}

// Whether the snapshot of `day` is kept, on `today` (see the top)
export function keepBackup(day: string, today: string): boolean {
  const date = new Date(ms(day));
  if (ms(day) > ms(today) - 7 * 86_400_000) return true; // (the last 7 days)
  if (date.getUTCDay() !== 1) return false; // (older: Mondays only)
  if (day > monthsBefore(today, 1)) return true;
  if (date.getUTCDate() > 7) return false; // (older than a month: the first Monday of the month)
  if (day > monthsBefore(today, 12)) return true;
  return date.getUTCMonth() === 0; // (older than a year: the first Monday of January)
}

// Today's backup: the snapshot (made again if there is one already), the new game batches, and the
// snapshots no longer kept deleted
export async function makeBackup(store: KeyValueStore, backups: KeyValueStore, now = Date.now()) {
  const today = dayOf(now);
  const snapshot: Record<string, string> = {};
  for (const prefix of KEPT) {
    await each(await store.list(prefix), async (key) => {
      const value = await store.get(key);
      if (value !== null) snapshot[key] = value;
    });
  }
  await backups.setBytes(`${SNAPSHOTS}${today}`, await pack(snapshot));
  // The game batches not copied yet
  const have = new Set(await backups.list(GAMES));
  const fresh = (await store.list(GAMES)).filter((k) => !have.has(k));
  await each(fresh, async (key) => {
    const bytes = await store.getBytes(key);
    if (bytes) await backups.setBytes(key, bytes);
  });
  const removed: string[] = [];
  for (const day of await backupDates(backups)) {
    if (keepBackup(day, today)) continue;
    await backups.delete(`${SNAPSHOTS}${day}`);
    removed.push(day);
  }
  return { day: today, keys: Object.keys(snapshot).length, games: fresh.length, removed };
}

export const backupDates = async (backups: KeyValueStore) =>
  (await backups.list(SNAPSHOTS)).map((k) => k.slice(SNAPSHOTS.length));

// Everything back as it was on `day`: what the snapshot holds is written back, what it doesn't
// (players who came later, their names, ...) is deleted, and the games of its players are copied
// back (those of players it doesn't have: deleted). Then the workhorse works the rest out again.
export async function restoreBackup(store: KeyValueStore, backups: KeyValueStore, day: string) {
  const bytes = await backups.getBytes(`${SNAPSHOTS}${day}`);
  if (!bytes) throw new Error(`no backup of ${day}`);
  const snapshot = await unpack<Record<string, string>>(bytes);
  for (const prefix of KEPT) {
    await each((await store.list(prefix)).filter((k) => !(k in snapshot)), (k) => store.delete(k));
  }
  await each(Object.entries(snapshot), ([k, v]) => store.set(k, v));
  const players = new Set(Object.keys(snapshot).filter((k) => k.startsWith("players/")).map((k) => k.slice("players/".length)));
  const playerOf = (key: string) => key.slice(GAMES.length, key.indexOf("/", GAMES.length));
  const current = new Set(await store.list(GAMES));
  await each([...current].filter((k) => !players.has(playerOf(k))), (k) => store.delete(k));
  const missing = (await backups.list(GAMES)).filter((k) => players.has(playerOf(k)) && !current.has(k));
  await each(missing, async (key) => {
    const game = await backups.getBytes(key);
    if (game) await store.setBytes(key, game);
  });
  await each(await store.list("queue/"), (k) => store.delete(k));
  await afterRestore(store);
  return { day, keys: Object.keys(snapshot).length, games: missing.length };
}
