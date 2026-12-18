// Asking for a review, once: after stage Zeta is completed (every star in it), the home screen asks
// the player for an honest review in the store (screens/home.ts, askForReview). Only in the apps:
// the web version has no store page.
//
// No reward for it, on purpose: Google Play and the App Store forbid giving anything for a review
// (or a rating), and an app that does can be removed. The question is the same for everyone (no
// "Do you like it?" first that sends only happy players to the store: that is not allowed either).
// "Write a review" opens the game's own page in the store app, where the player can write one.
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { TIERS } from "./levels/levels";
import { isTierComplete } from "./progress";

const KEY = "review-asked-v1";
const ZETA = () => TIERS[5];

const STORE_PAGES = {
  ios: "https://apps.apple.com/app/id6839501403?action=write-review",
  android: "https://play.google.com/store/apps/details?id=com.kasperarfman.fliptiles",
};

let asked: boolean | null = null; // (read once, the first time it is needed)

// Whether to ask now: in an app, stage Zeta completed, and never asked before
export async function reviewDue(): Promise<boolean> {
  const platform = Capacitor.getPlatform();
  if (platform !== "ios" && platform !== "android") return false;
  if (!isTierComplete(ZETA())) return false;
  asked ??= (await Preferences.get({ key: KEY })).value === "true";
  return !asked;
}

export function markReviewAsked() {
  asked = true;
  void Preferences.set({ key: KEY, value: "true" });
}

// The game's page in the store (the app's web view hands it to the store app)
export function openStorePage() {
  window.location.href = Capacitor.getPlatform() === "ios" ? STORE_PAGES.ios : STORE_PAGES.android;
}
