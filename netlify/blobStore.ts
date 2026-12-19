// The leaderboards' storage on the site: Netlify Blobs, the site's own key-value storage (no
// database or account elsewhere is needed). Used by functions/ranked.mts (the requests) and
// functions/ranked-rebuild.mts (the schedule).
import { getStore } from "@netlify/blobs";
import type { KeyValueStore } from "./leaderboard";

// The live site keeps the real leaderboards. A test deploy (`npx netlify deploy` without --prod)
// gets its own store, so test games never reach them: Netlify gives every such deploy an address
// with "--" in it (<id>--fliptilespuzzle.netlify.app), the live site's address has none.
export const storeName = (url: string) => (new URL(url).hostname.includes("--") ? "ranked-test" : "ranked");

// A store that can only be read: the live store as a test deploy sees it (functions/ranked.mts,
// live). Any write throws, so test code can never change the real leaderboards.
export function readOnly(store: KeyValueStore): KeyValueStore {
  const refuse = () => {
    throw new Error("the live store is read-only here (a test deploy)");
  };
  return { get: store.get, getBytes: store.getBytes, list: store.list, set: refuse, setBytes: refuse, delete: refuse, claim: refuse };
}

export function blobStore(name: string): KeyValueStore {
  // Strong: a read always sees the last write. (By default Netlify Blobs may answer with a copy
  // up to a minute old: two games sent soon after each other then both started from the same
  // old player, and the second save threw away the first game.)
  const blobs = getStore({ name, consistency: "strong" });
  return {
    get: (key) => blobs.get(key, { type: "text" }),
    set: async (key, value) => void (await blobs.set(key, value)),
    getBytes: async (key) => {
      const data = await blobs.get(key, { type: "arrayBuffer" });
      return data ? new Uint8Array(data) : null;
    },
    setBytes: async (key, value) => void (await blobs.set(key, new Blob([value as BlobPart]))),
    delete: (key) => blobs.delete(key),
    list: async (prefix) => (await blobs.list({ prefix })).blobs.map((b) => b.key),
    claim: async (key, value) => (await blobs.set(key, value, { onlyIfNew: true })).modified,
  };
}
