// Starting and running the backups' background function (functions/ranked-backup-background.mts):
// shared by the schedule, the admin request /admin/restore (functions/ranked.mts) and the
// function itself. Only on the live site's store.
import { blobStore, storeName } from "./blobStore";
import { backupDates, makeBackup, restoreBackup } from "./backup";
import { TEST_DEPLOY } from "./deploy";

// (Netlify runs functions on Node; this project has no Node types for the app's own code)
declare const process: { env: Record<string, string | undefined> };

type Job = { action: "backup" } | { action: "restore"; date: string };

const token = () => process.env.RANKED_ADMIN_TOKEN;

// Ask the background function to do a job (it answers at once, 202, and works on)
export async function startBackgroundJob(job: Job, site = process.env.URL ?? "https://fliptilespuzzle.netlify.app") {
  if (!token()) throw new Error("RANKED_ADMIN_TOKEN is not set: no backups");
  const response = await fetch(`${site}/.netlify/functions/ranked-backup-background`, {
    method: "POST",
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
    body: JSON.stringify(job),
  });
  if (!response.ok) throw new Error(`the backup job didn't start: ${response.status}`);
}

export async function runBackgroundJob(request: Request) {
  if (!token() || request.headers.get("authorization") !== `Bearer ${token()}`) return;
  // Only the live site's own deploy works on the live store: not a test deploy's copy of this
  // function (called at its own address), nor a test deploy published by mistake
  if (TEST_DEPLOY || storeName(request.url) !== "ranked") {
    console.error("The backup job runs on the live site only: refused at", new URL(request.url).hostname);
    return;
  }
  const job: Job = await request.json();
  const store = blobStore("ranked");
  const backups = blobStore("ranked-backups");
  if (job.action === "backup") console.log("backup made", await makeBackup(store, backups));
  if (job.action === "restore") console.log("backup restored", await restoreBackup(store, backups, job.date));
}

// For the admin requests (leaderboard.ts, Options.backups)
export const backupOptions = (site: string) => ({
  dates: () => backupDates(blobStore("ranked-backups")),
  restore: (date: string) => startBackgroundJob({ action: "restore", date }, site),
});
