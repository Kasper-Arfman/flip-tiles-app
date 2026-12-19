// A whole Netlify Blobs store copied to a folder on this computer, and back (npm run blobs-copy).
// Through the Netlify command line (logged in: npx netlify login). One file per key, byte for byte.
//
//   npm run blobs-copy -- save ranked backups/before-1.2.0     the live store into that folder
//   npm run blobs-copy -- load backups/before-1.2.0 ranked --yes
//                                       the store made exactly as in the folder again: every key
//                                       there written back, every key not there deleted
//
// Made for moving the leaderboards to a new layout (docs/developer/deploy/web.md): save the store
// before publishing, so going back to the deploy before is possible (the old code can't read the
// new layout). Slow (a command per key), fine for hundreds of keys. Every game played after the
// save is lost by a load.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [command, a, b, ...rest] = process.argv.slice(2);
const netlify = (...args) =>
  execFileSync("npx", ["netlify", ...args.map((x) => `"${x}"`)], { encoding: "utf8", shell: true, stdio: ["ignore", "pipe", "pipe"] });
const keysOf = (store) => [...netlify("blobs:list", store, "--json").matchAll(/"key": "([^"]+)"/g)].map((m) => m[1]);
const fileOf = (dir, key) => join(dir, encodeURIComponent(key));

if (command === "save" && a && b) {
  const dir = resolve(b);
  mkdirSync(dir, { recursive: true });
  const keys = keysOf(a);
  keys.forEach((key, i) => {
    netlify("blobs:get", a, key, "--output", fileOf(dir, key));
    process.stdout.write(`\r${i + 1} / ${keys.length}`);
  });
  writeFileSync(join(dir, "keys.json"), JSON.stringify({ store: a, at: new Date().toISOString(), keys }, null, 1));
  console.log(`\nSaved ${keys.length} keys of "${a}" in ${dir}`);
} else if (command === "load" && a && b) {
  const dir = resolve(a);
  if (!existsSync(join(dir, "keys.json"))) throw new Error(`No saved store in ${dir}`);
  const { keys, at } = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8"));
  if (!rest.includes("--yes")) {
    console.log(`This makes "${b}" exactly as saved on ${at} (${keys.length} keys): everything since is lost.\nAdd --yes to do it.`);
    process.exit(1);
  }
  const extra = keysOf(b).filter((k) => !keys.includes(k));
  extra.forEach((key) => netlify("blobs:delete", b, key, "--force"));
  keys.forEach((key, i) => {
    netlify("blobs:set", b, key, "--input", fileOf(dir, key), "--force");
    process.stdout.write(`\r${i + 1} / ${keys.length}`);
  });
  console.log(`\n"${b}" is as saved on ${at}: ${keys.length} keys written, ${extra.length} deleted.`);
} else {
  console.log("npm run blobs-copy -- save <store> <folder>   |   load <folder> <store> --yes");
  process.exitCode = 1;
}
