// The leaderboards worked out, every minute (a Netlify scheduled function: it runs on the live
// site only; when no one played it reads one small file and stops). See rebuild in netlify/leaderboard.ts.
import type { Config } from "@netlify/functions";
import { blobStore } from "../blobStore";
import { rebuild } from "../leaderboard";

export default async () => {
  const result = await rebuild(blobStore("ranked"));
  if (result.changed || result.waiting) console.log("leaderboards rebuilt", result);
};

export const config: Config = {
  schedule: "* * * * *",
};
