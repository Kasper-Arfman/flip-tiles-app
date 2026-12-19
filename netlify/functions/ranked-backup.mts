// The daily backup of the leaderboards' data (see netlify/backup.ts), at 03:00 UTC, on the live
// site only. A scheduled function may run 30 seconds, too short to copy everything once there are
// many players: it only starts the background function, which may run 15 minutes.
import type { Config } from "@netlify/functions";
import { startBackgroundJob } from "../backupJob";
import { TEST_DEPLOY } from "../deploy";

export default async () => {
  // (a test deploy published by mistake: no backup of the live store from it, netlify/deploy.ts)
  if (TEST_DEPLOY) return console.error("A test deploy is live: no backup made");
  await startBackgroundJob({ action: "backup" });
};

export const config: Config = {
  schedule: "0 3 * * *",
};
