// The leaderboards (#/ranked/leaderboard): one per mode and difficulty, Bonus Stars, and Across
// the Board (all of them together), a page at a time; joining them with a name.
import { runRimLights } from "../rimLights";
import { previousHash } from "../../nav";
import { DIFFICULTIES, RANKED_MODES } from "../../ranked/puzzles";
import { hasJoined } from "../../ranked/ranked";
import { claimName, fetchLeaderboard, isReported, savedLeaderboard, type Leaderboard } from "../../ranked/online";
import { isOffensive } from "../../ranked/names";
import type { Entry } from "../../../netlify/leaderboard";
import { NAME_MAX, boardId, formatPoints, formatScore, type BoardId } from "../../ranked/rules";
import { plural, screen, star, topbar } from "../ui";
import { boardLesson, lessonLeadsTo } from "./lesson";
import { showMedals, confirmReveal } from "./players";
import { NAME_REFUSED, NAME_TAKEN, NAME_OFFLINE, confirmLeave } from "./dialogs";
import { MODE_NAMES, unit, boardTitle, escape, look, MEDALS, MEDAL_KINDS, PETER_ID } from "./shared";

// The #1's glimmers on its rim: two soft lights, half the rim apart (ranked.css; runRimGlint)
const RIM_GLINT = `<span class="rim-glint" aria-hidden="true"></span>`;

// (the lights run counterclockwise round the rim at one speed everywhere: rimLights.ts. Light
// yellow in the middle, warming to orange gold as they fade: never white)
function runRimGlint(root: HTMLElement) {
  const glint = root.querySelector<HTMLElement>(".rim-glint");
  if (glint) runRimLights(glint, { stops: [
    [0, [255, 226, 122, 0.8]], [0.25, [255, 207, 90, 0.55]], [0.55, [240, 168, 48, 0.25]],
    [0.8, [228, 140, 30, 0.06]], [1, [228, 140, 30, 0]],
  ] });
}

// The #1 of a leaderboard: a small crown just before the name (in the place's column, so the
// names stay in line)
const CROWN = `<svg class="first-crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>`;

let shownBoard: BoardId = "overall";
const PAGE = 10; // entries on a page of a leaderboard

// The leaderboard the leaderboards screen opens on (the lobby: its mode and difficulty; the home
// screen's gold button: Across the Board)
export function showLeaderboard(board: BoardId) {
  shownBoard = board;
}

export function rankedLeaderboard(rerender: () => void) {
  const options = [
    `<option value="overall">Best Across the Board</option>`,
    // (not ranked: the stars earned on the bonus levels; only players with at least one)
    `<option value="bonus">Bonus Stars</option>`,
    ...RANKED_MODES.map((m) => `<optgroup label="${MODE_NAMES[m]}">${DIFFICULTIES[m]
      .map((d) => `<option value="${boardId(m, d)}">${plural(d, unit(m))}</option>`).join("")}</optgroup>`),
  ].join("");
  // (joined: the name is on the Ranked screen, "Welcome <name>"; not yet: how to join, here)
  const element = screen("ranked-screen leaderboard-screen", `
    ${topbar("Leaderboards", previousHash() === "#/" ? "#/" : "#/ranked")}
    ${hasJoined() ? "" : `<section class="ranked-card join-card">
      <h2>Join the leaderboards</h2>
      <p class="join-info">No offensive names: tap a name to report it.</p>
      <form class="join-form"><input name="name" maxlength="${NAME_MAX}" required placeholder="Your name" autocomplete="nickname" />
        <button type="submit" class="primary">Join</button></form>
      <p class="name-error" role="alert" hidden>${NAME_REFUSED}</p>
    </section>`}
    <label class="board-choice">Leaderboard <select>${options}</select></label>
    <div class="leaderboard" aria-live="polite"><p class="ranked-label">Loading…</p></div>
    ${hasJoined() ? `<button type="button" class="ranked-rules-link leave-leaderboards">Leave the leaderboards</button>` : ""}`);

  const select = element.querySelector("select")!;
  select.value = shownBoard;
  const list = element.querySelector<HTMLElement>(".leaderboard")!;
  // The page shown: PAGE entries from place offset + 1 (the top first; "Around me" moves it)
  let offset = 0;
  const show = async () => {
    const board = shownBoard;
    const from = offset;
    // The page as last seen on this device, shown at once (and offline); then the server's
    const saved = savedLeaderboard(board, from);
    const render = (data: Leaderboard, offline = false) => {
      // (a clean list of names and scores: no number of games, which players aren't proud of;
      // that stays on their own record. Across the Board: the names only; Bonus stars: the
      // stars, blue)
      const bonus = board === "bonus";
      // (Across the Board: the medals held, golds, silvers, bronzes, each in a column of its own
      // under its medal in the heading, the number in the medal's color (none: empty), and the
      // points, rounded; they decide the order)
      const overall = board === "overall";
      const medals = (m: Entry["medals"]) => (m ?? [0, 0, 0])
        .map((n, i) => `<span class="medal-count ${MEDAL_KINDS[i]}">${n || ""}</span>`).join("");
      const hasMedals = (e: Entry) => e.id !== PETER_ID && (e.medals ?? []).some((n) => n > 0);
      const value = (e: Entry) => overall
        ? hasMedals(e)
          ? `<button type="button" class="value medals medal-button" data-rank="${e.rank}" aria-label="Medals of ${escape(e.name)}">${medals(e.medals)}<span class="points">${formatPoints(e.value)}</span></button>`
          : `<span class="value medals">${medals(e.medals)}<span class="points">${formatPoints(e.value)}</span></span>`
        : bonus ? `<span class="value bonus-count blue-stars">${star(true)} ${e.value}</span>`
          : `<span class="value">${formatScore(e.value)}</span>`;
      // (the place, with the crown for the 1st; on a leaderboard the first three have their medal
      // right after the name, which a long name doesn't push away. Peter, the made-up player, gets
      // no medal)
      const place = (e: Entry) => `${e.rank}${e.rank === 1 ? CROWN : ""}`;
      const medal = (e: Entry) => !overall && e.rank <= 3 && e.id !== PETER_ID
        ? `<span class="place-medal" aria-label="${MEDAL_KINDS[e.rank - 1]} medal">${MEDALS[e.rank - 1]}</span>` : "";
      // (a name: a button that opens the player's medals, your own too (without Report there);
      // not Peter's, the made-up player with no games; a name you reported is hidden for you)
      const name = (e: Entry) =>
        e.me ? `<button type="button" class="name ${look(e)}" data-id="${e.id}" data-name="${escape(e.name)}">${escape(e.name)}</button>`
          : isReported(e.id) ? `<button type="button" class="name reported" data-id="${e.id}" aria-label="Hidden name: show it again">Hidden name</button>`
            : e.id && (e.games > 0 || bonus) ? `<button type="button" class="name ${look(e)}" data-id="${e.id}" data-name="${escape(e.name)}">${escape(e.name)}</button>`
              : `<span class="name">${escape(e.name)}</span>`;
      const row = (e: Entry) =>
        `<li class="${[e.me ? "me" : "", e.rank === 1 ? "first" : ""].join(" ").trim()}"><span class="rank">${place(e)}</span><span class="name-cell">${name(e)}${medal(e)}</span>` +
        // (the #1: glimmers running round the row's rim, counterclockwise: ranked.css)
        `${value(e)}${e.rank === 1 ? RIM_GLINT : ""}</li>`;
      if (!data.entries.length) {
        list.innerHTML = `<p class="ranked-label">${bonus ? "No one has bonus stars yet." : "No one is ranked here yet."}</p>`;
        return;
      }
      const first = data.entries[0].rank;
      const last = data.entries[data.entries.length - 1].rank;
      // Your own row: right under the page's rows, a small gap between (above the buttons), when
      // you aren't on the first page (and not on this one:
      // there your row is marked already)
      const mine = data.me
        ? data.me.rank <= PAGE || data.entries.some((e) => e.me) ? ""
          : `<ol class="leaderboard-list mine${bonus ? " bonus-board" : ""}">${row(data.me)}</ol>`
        : hasJoined() ? `<p class="ranked-label my-position">${bonus
          ? "Earn a bonus star to be on this leaderboard." : "You're not on this leaderboard yet."}</p>` : "";
      // (the columns' names above the list, in the rows' own columns)
      const head = `<div class="leaderboard-head" aria-hidden="true"><span>#</span><span>Name</span>${overall
        ? `<span class="medals">${MEDALS.map((m) => `<span class="medal-head">${m}</span>`).join("")}<span class="points">Avg. points</span></span>`
        : `<span>${bonus ? "Stars" : "Time"}</span>`}</div>`;
      list.innerHTML = `<div class="leaderboard-table"><h2 class="leaderboard-title">${boardTitle(board)}</h2>${head}<ol class="leaderboard-list${bonus ? " bonus-board" : ""}">${data.entries.map(row).join("")}</ol></div>
        ${mine}
        <nav class="pager" aria-label="Pages">
          <button type="button" class="page-prev" aria-label="Higher places"${first > 1 ? "" : " disabled"}>‹</button>
          <span class="page-range">${first}–${last} of ${data.players}</span>
          <button type="button" class="page-next" aria-label="Lower places"${last < data.players ? "" : " disabled"}>›</button>
        </nav>
        ${data.me ? `<div class="pager-jumps">
          <button type="button" class="page-top"${first > 1 ? "" : " disabled"}>Top</button>
          <button type="button" class="page-me">Around me</button>
        </div>` : ""}`;
      runRimGlint(list);
      list.querySelector(".page-prev")!.addEventListener("click", () => turnTo(Math.max(0, from - PAGE)));
      list.querySelector(".page-next")!.addEventListener("click", () => turnTo(from + PAGE));
      list.querySelector(".page-top")?.addEventListener("click", () => turnTo(0));
      // Around me: the page your place is on, as paging there would show it (place 103: 101–110)
      list.querySelector(".page-me")?.addEventListener("click", () => turnTo(Math.floor((data.me!.rank - 1) / PAGE) * PAGE));
      // (on every leaderboard: a name, and on Across the Board the medals too, open the player's
      // medals, with Report there; a name you hid: show it again)
      const shown = [...data.entries, ...(data.me ? [data.me] : [])];
      for (const button of list.querySelectorAll<HTMLButtonElement>("button.medal-button")) {
        button.addEventListener("click", () => showMedals(shown.find((e) => e.rank === Number(button.dataset.rank))!, board, () => void show()));
      }
      for (const button of list.querySelectorAll<HTMLButtonElement>("button.name")) {
        button.addEventListener("click", () => {
          const id = button.dataset.id!;
          if (isReported(id)) confirmReveal(id, () => void show());
          else showMedals(shown.find((e) => e.id === id)!, board, () => void show());
        });
      }
      // When the server last worked the leaderboards out (in the phone's own time; another day: with
      // the date), and offline, that this is the page as last seen
      if (data.updated) {
        const at = new Date(data.updated);
        const time = at.toDateString() === new Date().toDateString()
          ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          : at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        list.insertAdjacentHTML("beforeend", `<p class="ranked-label leaderboard-updated">${offline ? "Offline · " : ""}Last updated ${time}</p>`);
      }
    };
    if (saved) render(saved);
    else list.innerHTML = `<p class="ranked-label">Loading…</p>`;
    try {
      const data = await fetchLeaderboard(board, { offset: from, limit: PAGE });
      if (shownBoard !== board || offset !== from || !element.isConnected) return;
      render(data);
    } catch {
      if (shownBoard !== board || offset !== from || !element.isConnected) return;
      if (saved) render(saved, true);
      else list.innerHTML = `<p class="ranked-label">The leaderboards need a connection. Your games are kept and sent later.</p>`;
    }
  };
  const turnTo = (to: number) => {
    offset = to;
    void show();
  };
  select.addEventListener("change", () => {
    shownBoard = select.value as BoardId;
    turnTo(0);
  });

  // Joining: the name is asked of the server first (each name only once: claimName)
  element.querySelector(".join-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const name = (new FormData(form).get("name") as string).trim();
    if (!name) return;
    const error = element.querySelector<HTMLElement>(".name-error")!;
    const fail = (text: string) => {
      error.textContent = text;
      error.hidden = false;
    };
    if (isOffensive(name)) return fail(NAME_REFUSED);
    const button = form.querySelector<HTMLButtonElement>("button")!;
    button.disabled = true;
    try {
      const answer = await claimName(name);
      if (answer !== "ok") return fail(answer === "taken" ? NAME_TAKEN : NAME_REFUSED);
      rerender();
    } catch {
      fail(NAME_OFFLINE);
    } finally {
      button.disabled = false;
    }
  });
  element.querySelector(".leave-leaderboards")?.addEventListener("click", () => confirmLeave(rerender));
  // The ranked lesson, when it led here (not when the player came by the home screen's trophy)
  const lesson = lessonLeadsTo(shownBoard);
  select.disabled = lesson; // (it is about this leaderboard)
  void show().then(() => {
    if (lesson && element.isConnected) boardLesson(list);
  });
  return element;
}
