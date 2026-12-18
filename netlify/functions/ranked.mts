// The online leaderboards, as a Netlify Function at /api/ranked/... (see netlify/leaderboard.ts
// for what it does, and docs/developer/leaderboards.md). It goes online with the site (see
// docs/developer/deploy/web.md).
import type { Config } from "@netlify/functions";
import { blobStore, storeName } from "../blobStore";
import { handle } from "../leaderboard";
import { backupOptions } from "../backupJob";

// (Netlify runs functions on Node; this project has no Node types for the app's own code)
declare const process: { env: Record<string, string | undefined> };

export default async (request: Request) => {
  const name = storeName(request.url);
  const testing = name === "ranked-test" || process.env.NETLIFY_DEV === "true";
  return handle(request, blobStore(name), Date.now(), {
    // No schedule runs on the local test server (`npm run serve`) or a test deploy: there the
    // leaderboards are worked out on each request
    rebuildOnRead: testing,
    testing,
    adminToken: process.env.RANKED_ADMIN_TOKEN || undefined,
    // A test deploy's leaderboards show the live site's players too, ranked by this version's
    // code (read from the live store, never written there), with the games played on the test
    // deploy itself
    live: name === "ranked-test" ? blobStore("ranked") : undefined,
    // The backups (netlify/backup.ts): of the live site only
    backups: testing ? undefined : backupOptions(new URL(request.url).origin),
  });
};

export const config: Config = {
  path: "/api/ranked/*",
};
