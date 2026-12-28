// The ranked lesson, the first time in the lobby (progress.ts, rankedLessonDue; it starts on the
// home screen), one thing at a time, the rest grayed out:
//   1. the lobby: your time, the game modes, then the button to the leaderboard chosen must be tapped;
//   2. that leaderboard (boardLesson), whose button leads back to the lobby;
//   3. the lobby: the trophy must be tapped;
//   4. Across the Board (boardLesson): how its score works;
//   5. back in the lobby: the question marks of the time and the points, and the lesson is done.
import { goUp } from "../../nav";
import { hasJoined } from "../../ranked/ranked";
import { knownTopPlayer } from "../../ranked/online";
import type { BoardId } from "../../ranked/rules";
import { pointAt } from "../codex";
import { finishRankedLesson, rankedLessonDue } from "../../progress";
import { MODE_NAMES, label, choice, escape, STOPWATCH } from "./shared";

// Where it is (not saved: after closing the app it starts again):
let lessonStep: "lobby" | "board" | "global" | "help" = "lobby";

export function lobbyLesson(lobby: HTMLElement) {
  const find = (selector: string) => lobby.querySelector<HTMLElement>(selector)!;
  const explain = (selector: string, heading: string, text: string, then: () => void) =>
    pointAt(find(selector), heading, text, then, true, "Continue");
  const time = () => explain(".time-row", "Beat the clock!", `This is your time score. Solve puzzles quickly and
    it gets smaller. Get it as low as you can.`, modes);
  const modes = () => {
    // (above the numbers, only during this step: an arrow from the easy ones to the hard ones)
    const arrow = document.createElement("p");
    arrow.className = "harder-arrow";
    arrow.textContent = "Increasing difficulty";
    find(".mode-card h2").after(arrow);
    explain(".mode-card", "Select a game", `Choose the type of game you want to play.`, () => {
      arrow.remove();
      board();
    });
  };
  const board = () => {
    lessonStep = "board";
    // (the game mode it is about lit too; the tap leaves this screen, and the light with it)
    find('[data-difficulty][aria-checked="true"]').classList.add("also-lit");
    pointAt(find(".leaderboards-link"), "Climb the leaderboards", `Each game mode has its own leaderboard.
      Tap here to see the leaderboard for the selected game mode (${label(choice.mode!, choice.difficulty!)}).`, () => {}, false);
  };
  // (all three question marks lit: how ranked works, in the top bar, the time's and the points'; the tip under the points' one, or else above the time's, so that it
  // covers neither)
  const help = () => {
    const ofTime = find(".time-help:not(.points-help)");
    const ofPoints = find(".points-help");
    // (the top bar is under the gray-out, with all that is in it: a copy of its button over it, in
    // the same place)
    const ofRanked = find(".rules-button");
    const copy = ofRanked.cloneNode(true) as HTMLElement;
    copy.classList.add("lit-copy", "also-lit");
    copy.setAttribute("aria-hidden", "true");
    ofTime.classList.add("also-lit");
    pointAt(ofPoints, "Want to know more?", "These question marks explain how ranked, your time score and your points work.", () => {
      copy.remove();
      ofTime.classList.remove("also-lit");
      finishRankedLesson();
      lessonStep = "lobby";
    }, true, "Let's play!");
    const place = ofRanked.getBoundingClientRect();
    copy.style.left = `${place.left}px`;
    copy.style.top = `${place.top}px`;
    lobby.append(copy);
    const tip = document.querySelector<HTMLElement>(".lesson-tip")!;
    const below = ofPoints.getBoundingClientRect().bottom + 14;
    const fits = below + tip.offsetHeight + 8 <= window.innerHeight;
    tip.classList.remove("no-arrow");
    tip.classList.toggle("above", !fits);
    tip.style.top = fits ? `${below}px` : "auto";
    tip.style.bottom = fits ? "auto" : `${window.innerHeight - ofTime.getBoundingClientRect().top + 14}px`;
  };
  if (lessonStep === "lobby") time();
  else if (lessonStep === "help") help();
  else if (lessonStep === "board") board();
  else {
    pointAt(find(".global-link"), "One global leaderboard", `There is also one leaderboard for all game modes
      together. Tap the trophy to see it.`, () => {}, false);
  }
}

// The lesson's part on the leaderboards, once the leaderboard is loaded (or couldn't be: offline)
export function boardLesson(list: HTMLElement) {
  // (the columns' names and the rows)
  const target = list.querySelector<HTMLElement>(".leaderboard-table") ?? list;
  if (lessonStep === "board") {
    const back = () => {
      lessonStep = "global";
      goUp("#/ranked");
    };
    // (not joined yet: where to, for later; the lesson goes on without)
    const joining = () => pointAt(list.closest(".leaderboard-screen")!.querySelector<HTMLElement>(".join-card")!,
      "Join the leaderboards", "Enter a name for others to see. You don't have to join to be able to play, but your scores won't be visible until you do.",
      back, true, "Continue");
    pointAt(target, `${MODE_NAMES[choice.mode!]}, ${label(choice.mode!, choice.difficulty!)}`,
      "The lowest time score wins.", hasJoined() ? back : joining, true, "Continue");
    return;
  }
  // (the tip a bit below the middle of the screen: ranked.css)
  const leaderboards = list.closest<HTMLElement>(".leaderboard-screen")!;
  leaderboards.classList.add("tip-low");
  pointAt(target, "Across the Board", `Every leaderboard you climb earns <b>points</b>. The player with the
    most points is the best in the world!`, () => {
    leaderboards.classList.remove("tip-low");
    // (the 1st place lit; offline: what there is. With a copy of the home screen's Ranked card, the
    // name of the #1 on it, as there; without a name, no copy)
    const first = target.querySelector<HTMLElement>("li.first");
    const name = knownTopPlayer() ?? first?.querySelector(".name")?.textContent;
    const copy = name ? `<span class="ranked-row ranked-copy"><span class="tier-card ranked-entry">
      <span class="tier-title">${STOPWATCH} Ranked</span>
      <span class="top-player">#1 <span class="top-name">${escape(name)}</span></span></span></span>` : "";
    pointAt(first ?? target, "Become famous!", `${copy}The name of the highest ranked player is displayed on the
      home screen, for every player to see.`, () => {
      lessonStep = "help";
      goUp("#/ranked");
    }, true, "Continue");
  }, false, "Continue");
}

// Whether the leaderboards screen, showing `board`, is the lesson's step 2 or 4 (not when the player
// came there another way, such as the home screen's trophy)
export const lessonLeadsTo = (board: BoardId) => rankedLessonDue() &&
  (lessonStep === "global" ? board === "overall" : lessonStep === "board" && board !== "overall" && board !== "bonus");
