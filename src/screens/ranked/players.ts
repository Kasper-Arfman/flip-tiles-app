// Other players, opened from a name on a leaderboard: their medals, Compare (you and them side by
// side), and reporting an offensive name (or showing a name you hid again).
import { DIFFICULTIES, RANKED_MODES, type RankedMode } from "../../ranked/puzzles";
import { cancelReport, fetchPlayer, myInfo, isReported, reportName, savedPlayer, type Medals, type PlayerInfo } from "../../ranked/online";
import type { Entry } from "../../../netlify/leaderboard";
import { boardId, formatScore, type BoardId } from "../../ranked/rules";
import { unlockStage } from "../../ranked/unlock";
import { popup } from "../codex";
import { plural, star } from "../ui";
import { label, escape, look, myLook, MEDALS, MEDAL_KINDS, PETER_ID } from "./shared";

// A player's medals (a tap on their name on any leaderboard, or their medals): each 1st, 2nd and 3rd
// place, by kind ("4 moves · 2.34s"), and Report for someone else's name. A blue name (master)
// says why, for the leaderboard it was tapped on (board): "Master of Zeta" (the stage that opens
// it), or overall and bonus stars "Flip God" (every bonus star). Someone else's:
// Compare, at the bottom (showCompare).
export function showMedals(e: Entry, board: BoardId, refresh: () => void) {
  const others = !e.me && e.id !== PETER_ID;
  const [mode, d] = board.split("-");
  const stage = d === undefined ? undefined : unlockStage(mode as RankedMode, Number(d));
  // (a blue name's why: in the title, right after the name)
  // (a gold name: "Flip Hero", Digamma beaten; else a tester's "Flip Tester", silver: the first of these only)
  const master = e.master
    ? `<span class="master-of">· <span class="master">${stage ? `Master of ${stage.name}` : "Flip God"}</span></span>`
    : e.hero ? `<span class="master-of">· <span class="hero">Flip Hero</span></span>`
    : e.tester ? `<span class="master-of">· <span class="tester-shine">Flip Tester</span></span>` : "";
  // (Report and Compare: side by side at the bottom, someone else's only)
  const dialog = popup("report-dialog medals-dialog hiscore-dialog", `<h2 class="medals-title"><span class="${look(e)}">${escape(e.name)}</span>${master}</h2>`, `
    <div class="medal-list"><p class="ranked-label">Loading…</p></div>
    ${others ? `<div class="dialog-buttons"><button type="button" class="report-name">Report</button>
      <button type="button" class="primary compare">Compare</button></div>` : ""}`);
  const list = dialog.querySelector<HTMLElement>(".medal-list")!;
  // A medal's row: the leaderboard, and the score there, each in its own column ("10 flips | 1m 11s")
  const row = (board: BoardId | "bonus", value: number) => {
    if (board === "bonus") return `<tr><td>Bonus stars</td><td>${plural(value, "star")}</td></tr>`;
    const [mode, d] = board.split("-");
    return `<tr><td>${label(mode as RankedMode, Number(d))}</td><td>${formatScore(value)}</td></tr>`;
  };
  // One table, so the leaderboards and the scores line up across the kinds; each kind under a head
  // ("🥇 Gold")
  const show = (medals: Medals) => {
    const kinds = MEDAL_KINDS.map((kind, i) => {
      // (Bonus stars first, then the leaderboards as the server lists them)
      const won = medals.filter((m) => m.place === i + 1).sort((a, b) => Number(b.board === "bonus") - Number(a.board === "bonus"));
      return won.length ? `<tbody><tr><th colspan="2">${MEDALS[i]} ${kind[0].toUpperCase()}${kind.slice(1)}</th></tr>
        ${won.map((m) => row(m.board, m.value)).join("")}</tbody>` : "";
    }).join("");
    list.innerHTML = kinds ? `<table class="medal-table">${kinds}</table>` : `<p class="ranked-label">No medals right now.</p>`;
  };
  // At once what this device saw last time (if it looked before), then the server's answer
  let info = savedPlayer(e.id);
  if (info) show(info.medals);
  fetchPlayer(e.id).then((answer) => {
    info = answer;
    show(answer.medals);
  }, () => {
    if (!info) list.innerHTML = `<p class="ranked-label">The medals need a connection.</p>`;
  });
  dialog.querySelector(".compare")?.addEventListener("click", () => {
    dialog.close();
    showCompare(e, info, () => showMedals(e, board, refresh));
  });
  dialog.querySelector(".report-name")?.addEventListener("click", () => {
    dialog.close();
    if (isReported(e.id)) confirmReveal(e.id, refresh);
    else confirmReport(e.id, e.name, refresh);
  });
}

// You and another player side by side, like a game's compare-hiscores: three columns, You |
// the leaderboard | them, every leaderboard in the game (the bonus stars under the names), and a gem
// in the middle pointing at whoever is better there (a lower time; more bonus stars; one who isn't
// on it loses). Yours from this device, theirs from the server (info: as shown in their medals
// popup, else fetched here).
// back: their medals popup again (Back, at the bottom)
function showCompare(e: Entry, info: PlayerInfo | null, back: () => void) {
  const name = escape(e.name);
  const dialog = popup("medals-dialog compare-dialog hiscore-dialog", `<h2>Compare players</h2>`, `
    <div class="compare-list"><p class="ranked-label">Loading…</p></div>
    <div class="dialog-buttons"><button type="button" class="compare-back">Back</button></div>`);
  const list = dialog.querySelector<HTMLElement>(".compare-list")!;
  dialog.querySelector(".compare-back")!.addEventListener("click", () => {
    dialog.close();
    back();
  });
  const show = (them: PlayerInfo) => {
    // (a server from before Compare sends no scores: said, not stuck on Loading)
    if (!them.scores) {
      list.innerHTML = `<p class="ranked-label">The server can't compare players yet.</p>`;
      return;
    }
    const me = myInfo();
    // [label, mine, theirs, shown as, lower is better]
    type Stat = [string, number | undefined, number | undefined, (v: number) => string, boolean];
    const stats: Stat[] = [
      ...RANKED_MODES.flatMap((mode) => DIFFICULTIES[mode].map((d): Stat => {
        const id = boardId(mode, d);
        return [label(mode, d), me.scores[id], them.scores[id], formatScore, true];
      })),
    ];
    // (every leaderboard, also the ones neither of you is on: "–" on both sides, no arrow)
    const rows = stats.map(([what, a, b, as, lower]) => {
      // (who is better: 1 you, -1 them, 0 the same or neither there)
      const better = a === undefined && b === undefined ? 0
        : a === undefined ? -1 : b === undefined ? 1 : a === b ? 0 : (a < b) === lower ? 1 : -1;
      return `<tr>
        <td class="mine">${a === undefined ? "–" : as(a)}</td>
        <td class="arrow">${better > 0 ? `<i class="win-gem"></i>` : ""}</td>
        <td class="stat"><span class="gold-shine">${what}</span></td>
        <td class="arrow">${better < 0 ? `<i class="win-gem"></i>` : ""}</td>
        <td class="theirs">${b === undefined ? "–" : as(b)}</td>
      </tr>`;
    }).join("");
    // (the names above, each with their bonus stars under it as on the home screen: a blue star and
    // the count in blue (none: 0); then the table)
    const stars = (v: number | undefined) => `<span class="bonus-value blue-stars">${star(true)}${v ?? 0}</span>`;
    list.innerHTML = `<div class="compare-names">
        <div class="mine"><span class="${myLook()}">You</span>${stars(me.bonus)}</div>
        <div class="theirs"><span class="${look(e)}">${name}</span>${stars(them.bonus)}</div>
      </div>
      <div class="compare-head"><span>Time</span><span>Game mode</span><span>Time</span></div>
      <table class="compare-table">
        <tbody>${rows}</tbody>
      </table>`;
  };
  if (info) show(info);
  else fetchPlayer(e.id).then(show, () => (list.innerHTML = `<p class="ranked-label">Comparing needs a connection.</p>`));
}

// A tap on someone's name: report it as offensive? (It is hidden for you at once: see reportName.)
function confirmReport(id: string, name: string, done: () => void) {
  const dialog = popup("report-dialog", `<h2>Report this name?</h2>`, `
    <p class="hint-dialog-text">Is “${escape(name)}” offensive? It will be hidden for you right away,
      and for everyone once it has been checked. Tap the hidden name to undo this.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">Cancel</button>
      <button type="button" class="primary report">Report</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".report")!.addEventListener("click", () => {
    dialog.close();
    void reportName(id);
    done();
  });
}

// A tap on a name you hid: show it again, and take the report back? (Not the name itself here.)
export function confirmReveal(id: string, done: () => void) {
  const dialog = popup("report-dialog", `<h2>Reveal this name again?</h2>`, `
    <p class="hint-dialog-text">It may be offensive.</p>
    <div class="dialog-buttons">
      <button type="button" class="cancel">No</button>
      <button type="button" class="primary reveal">Yes</button>
    </div>`);
  dialog.querySelector(".cancel")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".reveal")!.addEventListener("click", () => {
    dialog.close();
    void cancelReport(id);
    done();
  });
}
