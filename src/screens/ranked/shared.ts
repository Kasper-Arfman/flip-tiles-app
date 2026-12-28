// What ranked mode's screens share: the names of the modes and difficulties, the choice made in the
// lobby, the looks of a player's name, the medals, and a few icons.
import type { RankedMode } from "../../ranked/puzzles";
import { hasReward } from "../../ranked/ranked";
import type { BoardId } from "../../ranked/rules";
import { hasMastered, isHero } from "../../progress";
import { darkMode } from "../../theme";
import { plural } from "../ui";

export const MODE_NAMES: Record<RankedMode, string> = { moves: "Fewest moves", flips: "Flips only" };
export const unit = (mode: RankedMode) => (mode === "flips" ? "flip" : "move");
// "5 moves", "4 flips" (a difficulty is just its number: no stage names)
export const label = (mode: RankedMode, d: number) => plural(d, unit(mode));

// A leaderboard's title, over its table: "Flips only · 4 flips"
export function boardTitle(board: BoardId) {
  if (board === "overall") return "Top Ranked Players";
  if (board === "bonus") return "Bonus Stars";
  const [m, d] = board.split("-") as [RankedMode, string];
  return `${MODE_NAMES[m]} · ${label(m, Number(d))}`;
}

// The game mode and difficulty chosen in the lobby (from the last game played, at first: lobby.ts),
// kept while the app is open
export const choice: { mode?: RankedMode; difficulty?: number } = {};

// The question before a game is left (the back arrow: play.ts; any other way out: main.ts)
export const LEAVE_GAME = "Leave? It counts as a loss.";

export const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// The looks a name can have (ranked.css): a master's, with every bonus star, and a tester's
// (a master's blue overrules a Flip Hero's gold)
export const look = (player: { tester?: boolean; master?: boolean; hero?: boolean }) =>
  [player.master ? "master" : player.hero ? "hero" : "", player.tester ? "tester" : ""].join(" ").trim();
// (the player's own)
export const myLook = () => look({ tester: hasReward("tester"), master: hasMastered(), hero: isHero() });

// The how-to popups (How ranked works, your time, your points): in dark mode (theme.ts) dark, as the
// player popups (hiscore-dialog, ranked.css)
export const rulesClass = () => `ranked-rules${darkMode() ? " hiscore-dialog" : ""}`;

// The medals: the 1st, 2nd and 3rd places of a leaderboard (counted on Across the Board)
export const MEDALS = ["🥇", "🥈", "🥉"];
export const MEDAL_KINDS = ["gold", "silver", "bronze"]; // (the counts' colors)
export const PETER_ID = "0000000000000000"; // (the made-up player on every leaderboard: netlify/leaderboard.ts)

// A stopwatch, for the home screen's card and the lobby
export const STOPWATCH = `<svg class="stopwatch" viewBox="0 0 24 24" aria-hidden="true">` +
  `<circle cx="12" cy="13.5" r="7.5" fill="none" stroke-width="2" /><path d="M12 13.5V9.5M10 3h4M18 7l1.4-1.4" fill="none" stroke-width="2" stroke-linecap="round" /></svg>`;

// The button to Across the Board (the home screen's Ranked row, the lobby's game modes): a trophy
export const TROPHY = `<svg viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4.5a2.5 3 0 0 0 3 4M17 6h2.5a2.5 3 0 0 1-3 4" fill="none" stroke-width="1.8" />` +
  `<path d="M10.5 14h3v3h-3zM8 19.5h8v1.5H8z" /></svg>`;
