// The player's own account on the leaderboards: changing the name, leaving the leaderboards, and
// resetting all ranked progress. And the messages when a name can't be used.
import { playerName } from "../../ranked/ranked";
import { claimName, leaveLeaderboards, resetRanked } from "../../ranked/online";
import { RENAME_COST } from "../../monetization";
import { openTopUp } from "../topUp";
import { isOffensive } from "../../ranked/names";
import { NAME_MAX, TIME_LIMIT, formatTime } from "../../ranked/rules";
import { popup } from "../codex";
import { coins, spend } from "../../progress";
import { coin } from "../ui";
import { escape } from "./shared";

export const NAME_REFUSED = "That name can't be used on the leaderboards. Please pick another one.";
export const NAME_TAKEN = "Someone else has that name. Please pick another one.";
export const NAME_OFFLINE = "Couldn't reach the server. Check your connection and try again.";

// Leave the leaderboards: your name and games deleted from the server (they stay in your own
// record on this device). You can join again later, as a new player.
export function confirmLeave(rerender: () => void) {
  const dialog = popup("leave-dialog", `<h2>Leave the leaderboards?</h2>`, `
    <p class="hint-dialog-text">Your name and ranked games are deleted from the game's server, and
      you are taken off every leaderboard. Your own record stays on this device. You can join again
      later, as a new player.</p>
    <p class="name-error" role="alert" hidden>Couldn't reach the server. Check your connection and try again.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      <button type="button" class="primary leave">Delete and leave</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  const button = dialog.querySelector<HTMLButtonElement>(".leave")!;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await leaveLeaderboards();
      dialog.close();
      rerender();
    } catch {
      dialog.querySelector<HTMLElement>(".name-error")!.hidden = false;
      button.disabled = false;
    }
  });
}

// Reset progress: every ranked game deleted, here and on the server (online.ts, resetRanked). Only
// after typing "reset", as there is no way back.
export function confirmReset(rerender: () => void) {
  const dialog = popup("leave-dialog reset-dialog", `<h2>Reset your ranked progress?</h2>`, `
    <p class="hint-dialog-text"><strong class="warning">Warning:</strong> this deletes all your ranked games, for every game mode, also from the
      leaderboards. Every time score goes back to ${formatTime(TIME_LIMIT)}. This cannot be undone.</p>
    <form>
      <label><span>Type <strong>reset</strong> to confirm</span>
        <input type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" /></label>
      <p class="name-error" role="alert" hidden>Couldn't reach the server. Check your connection and try again.</p>
      <div class="dialog-buttons">
        <button type="button" class="cancel">Cancel</button>
        <button type="submit" class="primary" disabled>Reset</button>
      </div>
    </form>`);
  const input = dialog.querySelector("input")!;
  const button = dialog.querySelector<HTMLButtonElement>("[type=submit]")!;
  const confirmed = () => input.value.trim().toLowerCase() === "reset";
  input.addEventListener("input", () => (button.disabled = !confirmed()));
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector("form")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!confirmed()) return;
    button.disabled = true;
    try {
      await resetRanked();
      dialog.close();
      rerender();
    } catch {
      dialog.querySelector<HTMLElement>(".name-error")!.hidden = false;
      button.disabled = false;
    }
  });
}

// A new name: costs RENAME_COST coins (joining is free), only one no one else has. The server is
// asked first (claimName); the coins are taken once it said yes.
export function openRename(rerender: () => void) {
  const enough = coins() >= RENAME_COST;
  const dialog = popup("leave-dialog rename-dialog", `<h2>Change your name</h2>`, `
    <p class="hint-dialog-text">A new name costs ${coin()} ${RENAME_COST}.${enough ? "" : ` You have ${coin()} ${coins()}.`}</p>
    <form class="join-form rename-form"><input name="name" maxlength="${NAME_MAX}" required value="${escape(playerName())}" autocomplete="nickname" /></form>
    <p class="name-error" role="alert" hidden></p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      ${enough ? `<button type="button" class="primary change">Change · ${coin()} ${RENAME_COST}</button>`
        : `<button type="button" class="primary get-coins">Get coins</button>`}
    </div>`);
  const input = dialog.querySelector<HTMLInputElement>("input")!;
  const error = dialog.querySelector<HTMLElement>(".name-error")!;
  const fail = (text: string) => {
    error.textContent = text;
    error.hidden = false;
  };
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".get-coins")?.addEventListener("click", () => {
    dialog.close();
    openTopUp(rerender);
  });
  const button = dialog.querySelector<HTMLButtonElement>(".change");
  const change = async () => {
    const name = input.value.trim();
    if (!name || !button || button.disabled) return;
    if (name === playerName()) return dialog.close(); // (nothing changed: free)
    if (isOffensive(name)) return fail(NAME_REFUSED);
    button.disabled = true;
    try {
      const answer = await claimName(name);
      if (answer !== "ok") return fail(answer === "taken" ? NAME_TAKEN : NAME_REFUSED);
      spend(RENAME_COST);
      dialog.close();
      rerender();
    } catch {
      fail(NAME_OFFLINE);
    } finally {
      button.disabled = false;
    }
  };
  button?.addEventListener("click", () => void change());
  dialog.querySelector("form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    void change();
  });
}
