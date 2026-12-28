// Ranked mode's screens (the rules: src/ranked/rules.ts; the games: src/ranked/ranked.ts):
//   #/ranked              the lobby: pick the mode and the difficulty, see your record, Play (lobby.ts)
//   #/ranked/play         a game: the clock, the board, the Codex (no hints) (play.ts)
//   #/ranked/leaderboard  the online leaderboards, and joining them (leaderboard.ts)
// and what they open: a player's medals and Compare (players.ts), the name and account dialogs
// (dialogs.ts), and the lesson of the first visit (lesson.ts). Leaving a game's screen while it is
// on counts as a loss: main.ts asks first.
export { rankedLobby } from "./lobby";
export { rankedPlay } from "./play";
export { rankedLeaderboard, showLeaderboard } from "./leaderboard";
export { LEAVE_GAME, STOPWATCH, TROPHY } from "./shared";
