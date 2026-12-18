// Promo codes and looks (npm run promo-codes): a player enters a code on the debug screen (the version
// on the home screen, tapped 5 times). What each reward gives: netlify/leaderboard.ts (REWARDS); how
// to: docs/developer/deploy/web.md.
//
//   npm run promo-codes -- setup                     once: makes your password (RANKED_ADMIN_TOKEN, in .env)
//   npm run promo-codes -- tester Anna               a code for Anna, in a message ready to send
//   npm run promo-codes -- tester 20                 20 codes without names
//   npm run promo-codes -- tester 1 --uses 50        one code for everyone, for up to 50 devices
//   npm run promo-codes -- list                      all codes, and every player with a look
//   npm run promo-codes -- find "Player Name"        everyone called that, with their ids
//   npm run promo-codes -- remove <player id>        that player's looks gone (restore: back again)
//   npm run promo-codes -- remove FLIP-XXXX-XXXX     the code gone, and its reward from all who used it
//   npm run promo-codes -- backups                   the days there is a backup of (netlify/backup.ts)
//   npm run promo-codes -- restore-backup 2026-12-18 everything back as it was that day
//
// --days 30: to enter within 30 days (else half a year). --uses: on how many devices a code works (else
// 3: a phone and a tablet, or the app installed again). --local: on the local test server (npm run serve).
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const ENV = new URL("../.env", import.meta.url);
// (not process.exit: right after a request, that crashes Node on Windows with "Assertion failed")
class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};
process.on("uncaughtException", (error) => {
  console.error(error instanceof Stop ? error.message : error);
  process.exitCode = 1;
});

const words = process.argv.slice(2);
const option = (name, fallback) => {
  const i = words.indexOf(`--${name}`);
  return i < 0 ? fallback : Number(words.splice(i, 2)[1]);
};
const uses = option("uses", 3);
const days = option("days", 183);
const local = words.includes("--local");
const [command, ...rest] = words.filter((w) => w !== "--local");
const server = local ? "http://localhost:8888" : "https://fliptilespuzzle.netlify.app";

if (command === "setup") {
  const now = existsSync(ENV) ? readFileSync(ENV, "utf8") : "";
  if (/^RANKED_ADMIN_TOKEN=/m.test(now)) stop("You already have a password: RANKED_ADMIN_TOKEN in the file .env.");
  const made = randomBytes(32).toString("hex");
  appendFileSync(ENV, `${now && !now.endsWith("\n") ? "\n" : ""}RANKED_ADMIN_TOKEN=${made}\n`);
  console.log(`Your password, kept in .env (never share it):\n\n${made}\n
Now on Netlify: Project configuration > Environment variables > Add a variable,
key RANKED_ADMIN_TOKEN, value this password. It works from the next deploy on.`);
  process.exit(0);
}

if (existsSync(ENV)) process.loadEnvFile(ENV); // (a variable set in the terminal goes first)
const token = process.env.RANKED_ADMIN_TOKEN;
if (!token) stop("No password yet. Make one first: npm run promo-codes -- setup");

async function call(path, body) {
  const response = await fetch(`${server}/api/ranked/admin/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", connection: "close" },
    body: body && JSON.stringify(body),
  }).catch(() => stop(`No answer from ${server}.${local ? " Start it first: npm run serve" : ""}`));
  if (response.status === 404) {
    stop(local ? "The local server doesn't know this password: restart npm run serve, so it reads .env."
      : "The live server doesn't know this password. On Netlify, RANKED_ADMIN_TOKEN needs it for Deploy Previews too, then a new deploy.");
  }
  const result = await response.json();
  if (!response.ok) stop(`The server refused: ${result.error}`);
  return result;
}

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const table = (rows) => console.table(rows.map((p) => ({
  name: p.name, id: p.id, tester: p.tester ? "yes" : "", master: p.master ? "yes" : "", removed: p.removed ? "yes" : "",
})));

if (command === "list") {
  const codes = await call("codes");
  console.log("Codes:");
  if (codes.length) {
    console.table(codes.map((c) => ({
      code: c.code, reward: c.reward, for: c.for ?? "", "enter by": day(c.until),
      "used by": c.players.map((p) => `${p.name} (${p.id})`).join(", "), devices: `${c.players.length} of ${c.uses}`,
    })));
  } else console.log("(none)");
  const looks = await call("looks");
  console.log("\nPlayers with a look (removed: you took it away):");
  if (looks.length) table(looks);
  else console.log("(none)");
} else if (["find", "remove", "restore"].includes(command)) {
  const who = rest.join(" ");
  if (!who) stop(command === "find" ? 'Which name? For example: npm run promo-codes -- find "Player Name"' : `Which player id${command === "remove" ? " or code" : ""}? See: npm run promo-codes -- list`);
  if (command === "remove" && /^flip(-[a-z0-9]{4}){2}$/i.test(who)) {
    const { players } = await call("codes/remove", { code: who });
    console.log(`${who} is gone, and its reward from ${players} player(s).`);
  } else {
    // (a name never changes anything: only an id does)
    const { ok, found } = await call("looks", { player: who, remove: command === "find" ? undefined : command === "remove" });
    if (ok) console.log(`${found[0].name} (${found[0].id}): looks ${command === "remove" ? "removed" : "given back"}. The leaderboards show it within a minute or two.`);
    else if (!found.length) stop(`No player "${who}" on the leaderboards.`);
    else {
      if (command !== "find") console.log("Nothing changed: run this again with the player's id.");
      table(found);
    }
  }
} else if (command === "backups") {
  const dates = await call("backups");
  console.log(dates.length ? `Backups (newest first):\n${dates.join("\n")}` : "No backups yet (the first is made at 03:00 UTC).");
} else if (command === "restore-backup") {
  const [date] = rest;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) stop("Which day? For example: npm run promo-codes -- restore-backup 2026-12-18 (see: backups)");
  await call("restore", { date });
  console.log(`Restoring ${date}: players, names and codes back as they were then (players who came later are gone).
The leaderboards show it within a few minutes.`);
} else {
  if (!command || !rest.length) stop("Which reward, and for whom? For example: npm run promo-codes -- tester Anna");
  const count = rest.length === 1 && /^\d+$/.test(rest[0]) ? Number(rest[0]) : null;
  const { codes, until } = await call("codes", { reward: command, ...(count === null ? { names: rest } : { count }), uses, days });
  if (count !== null) {
    console.log(`To enter by ${day(until)}, each on up to ${uses} device(s):\n\n${codes.map((c) => c.code).join("\n")}\n`);
  } else {
    for (const c of codes) {
      console.log(`----- for ${c.for}, ready to send -----

Hi ${c.for}! Here is your Flip Tiles promo code: ${c.code}

1. Open Ranked and join the leaderboards with a name, if you haven't yet.
2. On the home screen, tap the version number at the bottom 5 times.
3. Enter the code at the top (before ${day(until)}).
`);
    }
  }
}
