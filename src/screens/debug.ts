// The debug screen (#/debug): to find out what is going on in the app on a phone. Opened by
// tapping the version at the bottom of the home screen 5 times; players won't stumble on it,
// and nothing on it can harm their progress, except the test tools (test builds only).
//
//   Promo code   enter a code, for whatever it gives (netlify/leaderboard.ts, REWARDS)
//   This build   version, commit, platform: which build a tester has
//   Saved        what the progress holds; Copy save (to send it, or load it elsewhere)
//   Store        whether the App Store / Google Play answered, and the coin pack's price
//   Checks       every level solved by its stored solutions, and saving and reading back
//   Log          the last errors and events (see log.ts); Copy log
//   Test tools   (test builds, and while developing) +100 coins, every star, load a save
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { DEV_MODE, TEST_BUILD } from "../buildFlags";
import { clearLog, log, logText } from "../log";
import { REWARD_COINS } from "../monetization";
import { activeLook, creditGift, exportSave, forgetGifts, giveAllStars, giveMastery, giveTestCoins, importSave, saveSummary } from "../progress";
import { storeStatus } from "../purchases";
import { adsAvailable, privacyOptionsRequired, usesTestAds } from "../ads";
import { adOffer, resetAdsToday } from "../adRewards";
import { enterCode, removeRewards } from "../ranked/online";
import { rewardCodes } from "../ranked/ranked";
import type { Reward } from "../../netlify/leaderboard";
import { checkLevels } from "../selfCheck";
import { go } from "../nav";
import { applySkin } from "../skins";
import { popup } from "./codex";
import { screen, topbar } from "./ui";

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const table = (rows: Record<string, unknown>) =>
  `<dl class="debug-table">${Object.entries(rows)
    .map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(Array.isArray(v) ? v.join("; ") || "none" : String(v))}</dd>`)
    .join("")}</dl>`;

// Copy text; where the clipboard isn't allowed, the text is shown selected, to copy by hand
async function copy(text: string, fallback: HTMLTextAreaElement) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    fallback.hidden = false;
    fallback.value = text;
    fallback.select();
    return false;
  }
}

// The test tools: in a test build, and always while developing (npm run dev / npm run serve;
// never in a build for players)
const TOOLS = TEST_BUILD || import.meta.env.DEV;

// The answers to a promo code: what it gave, or why it didn't work
// (a popup; its coins are given here, once per phone: see creditGift)
const REWARD_POPUPS: Record<Reward, { title: string; first: string; again: string }> = {
  tester: {
    title: "Thank you for testing!",
    first: `<p>To show my appreciation, let me give you two small gifts:</p>
      <ul>
        <li><b>${REWARD_COINS} coins</b> have been added to your pouch.</li>
        <li>A small <b>flourish</b> has been added to your name on the leaderboards, to immortalize your tester status!</li>
      </ul>
      <p class="reward-note">The leaderboards may take a minute or two to update.</p>`,
    // (the same or another code on a phone that had its coins)
    again: `<p>You already received your coins, and your name has its <b>flourish</b> on the leaderboards.</p>`,
  },
};
function rewardPopup(reward: Reward) {
  const known = REWARD_POPUPS[reward];
  // (a reward newer than this version of the app has no text here yet: its coins come when the code
  // is entered again after the update)
  const title = known ? known.title : "That code works!";
  const body = !known ? "<p>Update the app, then enter your code again to enjoy your reward.</p>"
    : creditGift(reward, REWARD_COINS) ? known.first : known.again;
  const dialog = popup("reward-dialog code-dialog", `<h2>${title}</h2>`, `${body}
    <div class="dialog-buttons"><button type="button" class="primary got-it">Got it</button></div>`);
  dialog.querySelector(".got-it")!.addEventListener("click", () => dialog.close());
}
const CODE_ERRORS = {
  "not joined": "Join the leaderboards first (in Ranked), then enter your code here.",
  unknown: "That code isn't known. Check it for typos.",
  expired: "That code can't be used anymore.",
  used: "That code is already in use.",
  offline: "Couldn't reach the server. Check your connection and try again.",
};

// Removing what codes gave: for testing (with the test tools, or after a test code: test1 to test100)
const canRemove = () => rewardCodes().some((code) => TOOLS || /^test/i.test(code));

export function debugScreen(rerender: () => void) {
  const store = storeStatus();
  const element = screen("debug-screen", `
    ${topbar("Debug", "#/")}
    <div class="debug">
      <section><h2>Promo code</h2>
        <form class="code-form"><input name="code" required maxlength="24" placeholder="Enter a code" aria-label="Promo code"
            autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" />
          <button type="submit">Enter</button></form>
        <button type="button" class="remove-rewards" ${canRemove() ? "" : "hidden"}>Remove reward (test)</button>
        <p class="code-result" role="status"></p></section>

      <section><h2>This build</h2>${table({
        version: __APP_VERSION__,
        build: __BUILD__,
        platform: Capacitor.getPlatform(),
        "test build": TEST_BUILD,
        "dev mode": DEV_MODE,
        screen: `${window.innerWidth} x ${window.innerHeight} @${window.devicePixelRatio}x`,
        browser: navigator.userAgent,
      })}</section>

      <section><h2>Saved</h2>${table(saveSummary())}
        <button type="button" class="copy-save">Copy save</button></section>

      <section><h2>Store</h2>${table({
        "native app": store.native,
        "plugin loaded": store.loaded,
        products: store.products,
        errors: store.errors,
      })}</section>

      <section><h2>Ads</h2>${table({
        available: adsAvailable(),
        "test ads": usesTestAds(),
        "privacy options": privacyOptionsRequired(),
        "next ad": JSON.stringify(adOffer()),
      })}</section>

      <section><h2>Checks</h2>
        <button type="button" class="run-checks">Run the checks</button>
        <p class="check-result" aria-live="polite"></p></section>

      <section><h2>Log</h2>
        <pre class="debug-log">${escape(logText()) || "(empty)"}</pre>
        <button type="button" class="copy-log">Copy log</button>
        <button type="button" class="clear-log">Clear log</button></section>

      ${TOOLS ? `<section><h2>Test tools</h2>
        <button type="button" class="add-coins">+100 coins</button>
        <button type="button" class="all-stars">Every star</button>
        <button type="button" class="master-game">Master the game (all 5000 bonus stars)</button>
        <button type="button" class="reset-ads">Reset videos (today's 10, the stack of 3)</button>
        <p>Load a save (from Copy save): paste it here. It replaces everything saved now.</p>
        <textarea class="save-input" rows="4" spellcheck="false"></textarea>
        <button type="button" class="load-save">Load save</button></section>` : ""}

      <textarea class="copy-fallback" rows="4" hidden readonly></textarea>
      <p class="copy-done" aria-live="polite"></p>
    </div>`);

  const $ = <T extends HTMLElement>(selector: string) => element.querySelector<T>(selector);
  const fallback = $<HTMLTextAreaElement>(".copy-fallback")!;
  const done = $<HTMLElement>(".copy-done")!;
  const copied = async (text: string, what: string) => {
    done.textContent = (await copy(text, fallback)) ? `${what} copied.` : `Select the text above and copy it.`;
  };

  $(".code-form")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = $<HTMLButtonElement>(".code-form button")!;
    const result = $<HTMLElement>(".code-result")!;
    button.disabled = true;
    result.textContent = "Checking...";
    const answer = await enterCode($<HTMLInputElement>(".code-form input")!.value.trim());
    result.textContent = "reward" in answer ? "" : CODE_ERRORS[answer.reason];
    if ("reward" in answer) rewardPopup(answer.reward);
    button.disabled = false;
    $<HTMLElement>(".remove-rewards")!.hidden = !canRemove();
  });
  $(".remove-rewards")!.addEventListener("click", async () => {
    const removed = await removeRewards();
    if (removed) forgetGifts();
    $<HTMLElement>(".code-result")!.textContent = removed ? "Reward removed." : "Not removed: this needs the test server (npm run serve).";
    $<HTMLElement>(".remove-rewards")!.hidden = !canRemove();
  });

  $(".copy-save")!.addEventListener("click", async () => copied(await exportSave(), "Save"));
  $(".copy-log")!.addEventListener("click", () => copied(logText(), "Log"));
  $(".clear-log")!.addEventListener("click", () => {
    clearLog();
    rerender();
  });

  $(".run-checks")!.addEventListener("click", async () => {
    const result = $<HTMLElement>(".check-result")!;
    result.textContent = "Checking...";
    const started = performance.now();
    const problems = checkLevels();
    // Saving and reading back, as the progress does
    const probe = String(Date.now());
    try {
      await Preferences.set({ key: "self-check", value: probe });
      const { value } = await Preferences.get({ key: "self-check" });
      await Preferences.remove({ key: "self-check" });
      if (value !== probe) problems.push(`Saving: wrote ${probe}, read back ${value}`);
    } catch (error) {
      problems.push(`Saving: ${String(error)}`);
    }
    const time = Math.round(performance.now() - started);
    result.textContent = problems.length
      ? `${problems.length} problem(s): ${problems.join("; ")}`
      : `All good: every level and saving (${time} ms).`;
    result.classList.toggle("bad", problems.length > 0);
    log(problems.length ? "error" : "info", `Checks: ${problems.length ? problems.join("; ") : "all good"}`);
  });

  if (TOOLS) {
    $(".reset-ads")!.addEventListener("click", () => {
      resetAdsToday();
      log("info", "Test tools: videos reset");
      rerender();
    });
    $(".add-coins")!.addEventListener("click", () => {
      giveTestCoins(100);
      log("info", "Test tools: 100 coins added");
      rerender();
    });
    $(".all-stars")!.addEventListener("click", () => {
      if (!confirm("Give every star of every level (every stage and ranked difficulty opens)?")) return;
      giveAllStars();
      log("info", "Test tools: every star given");
      rerender();
    });
    $(".master-game")!.addEventListener("click", () => {
      if (!confirm("Give every star, also the final challenge's? The home screen then shows the popup for it.")) return;
      giveMastery();
      log("info", "Test tools: the game mastered");
      go("#/");
    });
    $(".load-save")!.addEventListener("click", async () => {
      const text = $<HTMLTextAreaElement>(".save-input")!.value.trim();
      if (!text || !confirm("Replace everything saved now with this save?")) return;
      try {
        await importSave(text);
        applySkin(activeLook());
        log("info", "Test tools: a save was loaded");
        rerender();
      } catch (error) {
        alert(`That save couldn't be loaded: ${String(error)}`);
      }
    });
  }
  return element;
}
