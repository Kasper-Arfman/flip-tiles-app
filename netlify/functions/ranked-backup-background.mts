// The backups' work (netlify/backup.ts): today's backup, or a restore. A background function (the
// name ends in -background): Netlify answers its caller at once and lets it run up to 15 minutes.
// Started by functions/ranked-backup.mts (every day) and by the admin request /admin/restore, with
// the admin token: no one else can start it.
import type { Config } from "@netlify/functions";
import { runBackgroundJob } from "../backupJob";

export default async (request: Request) => {
  await runBackgroundJob(request);
};

// (the documented way; the name's -background says the same. Its address stays
// /.netlify/functions/ranked-backup-background: backupJob.ts)
export const config: Config = {
  background: true,
};
