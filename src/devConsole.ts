// Commands for the browser's console, to test the game quickly: open stages and bonus levels,
// earn stars, change the coins. Only while developing (npm run dev / npm run serve) and in test
// builds (TEST_BUILD in buildFlags.ts): main.ts leaves this file out of a release build.
//
// In the console (F12, Console tab), type for example:
//   ft.help()               this list
//   ft.unlockAll()          every stage and every group open (no stars given)
//   ft.complete("epsilon")  every star of a stage (by name or difficulty; none: every stage)
//   ft.unlockBonus()        every stage complete and every stage's bonus levels bought
//   ft.completeBonus(5)     every bonus star of a stage (bought too; none: every stage's)
//   ft.coins(500)           +500 coins (ft.coins(-100): 100 fewer)
//   ft.setCoins(0)          exactly this many coins
//   ft.clearPurchases()     the coins bought with real money taken off, the purchases forgotten
//   ft.clear("epsilon")     a stage's stars gone (its bonus levels' too); none: every star
//   ft.status()             what is saved now
//   ft.reveal()             the final challenge's reveal, on the home screen, now (any progress)
//   ft.mastered("gamma")    a stage's turning Mastered (its stars and bonus stars given if needed)
//   ft.digamma("flips7")    a Digamma level won (its star; none: all six), as if played
// The screen is drawn again after each command, so the change shows at once.
import { ALL_TIERS, BONUS_TIERS, TIERS, bonusOf, type Tier } from "./levels/levels";
import { ALL_STARS, FINAL_GOALS, awardFinalStar, coins, devClearPurchases, devForgetMasteredShown, devOpen, devSetCoins, devSetStars, saveSummary } from "./progress";
import { revealFinal } from "./screens/finalReveal";
import { devTimeUp } from "./ranked/ranked";

export function installDevConsole(render: () => void) {
  // A stage by name ("epsilon", "Eta") or difficulty (5); none: every stage
  const stages = (which?: string | number): Tier[] => {
    if (which === undefined) return TIERS;
    const key = String(which).toLowerCase();
    const found = TIERS.find((t) => t.name.toLowerCase() === key || String(t.difficulty) === key);
    if (!found) throw new Error(`No stage "${which}". Stages: ${TIERS.map((t) => `${t.name} (${t.difficulty})`).join(", ")}`);
    return [found];
  };
  const bonusesOf = (list: Tier[]) => list.map(bonusOf).filter((t): t is Tier => t !== undefined);
  const done = (message: string) => {
    render();
    return message;
  };

  const ft = {
    help() {
      console.log([
        "Flip Tiles console commands (developing and test builds only):",
        "  ft.unlockAll()          every stage and every group open (no stars given)",
        "  ft.complete(stage?)     every star of a stage (\"epsilon\" or 5); none: every stage",
        "  ft.unlockBonus(stage?)  the stage complete and its bonus levels bought; none: every stage",
        "  ft.completeBonus(stage?) every bonus star of a stage (bought too); none: every stage's",
        "  ft.completeAll()        every star of every stage",
        "  ft.completeBonusAll()   every bonus star of every stage (bought too)",
        "  ft.coins(n)             n more coins (negative: fewer)",
        "  ft.setCoins(n)          exactly n coins",
        "  ft.clearPurchases()     bought coins taken off, purchases forgotten (first purchase again)",
        "  ft.clear(stage?)        a stage's stars gone, its bonus levels' too; none: every star",
        "  ft.status()             what is saved now",
        "  ft.reveal()             replay the final challenge's reveal (on the home screen)",
        "  ft.mastered(stage)      replay a stage's turning Mastered (\"gamma\" or 3)",
        "  ft.digamma(\"flips7\")    a Digamma level won (solve, flips, moves, solve7, flips7, moves7; none: all)",
        "  ft.timeUp()             the ranked game being played: its time up now (its solution shows)",
        "(Completed stages pay their coin reward on the home screen, as in the game.)",
      ].join("\n"));
    },
    unlockAll() {
      devOpen(TIERS);
      return done("Every stage and every group is open.");
    },
    complete(stage?: string | number) {
      devSetStars(stages(stage), ALL_STARS);
      return done(`Complete: ${stages(stage).map((t) => t.name).join(", ")}.`);
    },
    unlockBonus(stage?: string | number) {
      const list = stages(stage);
      devSetStars(list, ALL_STARS); // (bonus levels open only once their stage is complete)
      devOpen(bonusesOf(list));
      return done(`Bonus levels open: ${list.filter(bonusOf).map((t) => t.name).join(", ") || "none (this stage has none)"}.`);
    },
    completeBonus(stage?: string | number) {
      const list = stages(stage);
      devSetStars([...list, ...bonusesOf(list)], ALL_STARS);
      devOpen(bonusesOf(list));
      return done(`Every bonus star: ${list.filter(bonusOf).map((t) => t.name).join(", ") || "none (this stage has none)"}.`);
    },
    completeAll() {
      return ft.complete();
    },
    completeBonusAll() {
      return ft.completeBonus();
    },
    coins(amount: number) {
      devSetCoins(coins() + amount);
      return done(`Coins: ${coins()}.`);
    },
    setCoins(amount: number) {
      devSetCoins(amount);
      return done(`Coins: ${coins()}.`);
    },
    clearPurchases() {
      const bought = devClearPurchases();
      return done(`${bought} bought coins taken off, purchases forgotten. Coins: ${coins()}.`);
    },
    clear(stage?: string | number) {
      const list = stage === undefined ? ALL_TIERS : [...stages(stage), ...bonusesOf(stages(stage))];
      devSetStars(list, 0);
      return done(stage === undefined ? "Every star gone." : `Stars gone: ${stages(stage)[0].name} (and its bonus levels).`);
    },
    // The animations, to watch again without playing up to them
    reveal() {
      if (location.hash !== "#/" && location.hash !== "") location.hash = "#/";
      else render();
      // (once the home screen is up, its title in)
      window.setTimeout(() => {
        const home = document.querySelector<HTMLElement>(".home-screen");
        if (home) revealFinal(home);
      }, 1200);
      return "The reveal starts in a moment.";
    },
    mastered(stage: string | number = "gamma") {
      const [tier] = stages(stage);
      devSetStars([tier, ...bonusesOf([tier])], ALL_STARS);
      devOpen(bonusesOf([tier]));
      devForgetMasteredShown(tier);
      if (location.hash !== "#/" && location.hash !== "") location.hash = "#/";
      else render();
      return `${tier.name} turns Mastered in a moment.`;
    },
    // (its star, and what comes with it: the Digamma prizes with Solve it's; every one: on the home
    // screen, with every bonus star, WELL DONE!)
    digamma(goal?: string) {
      const goals = goal === undefined ? FINAL_GOALS : FINAL_GOALS.filter((g) => g === goal);
      if (!goals.length) throw new Error(`No Digamma level "${goal}". Levels: ${FINAL_GOALS.join(", ")}`);
      goals.forEach(awardFinalStar);
      return done(`Won: ${goals.join(", ")}.`);
    },
    timeUp() {
      devTimeUp();
      return "The time is up: the solution plays on the board.";
    },
    status() {
      const summary = saveSummary();
      console.table(summary);
      return `${BONUS_TIERS.length} stages have bonus levels.`;
    },
  };
  (window as unknown as { ft: typeof ft }).ft = ft;
  console.log("Flip Tiles: console commands ready. Type ft.help()");
}
