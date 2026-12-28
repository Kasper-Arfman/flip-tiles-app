// What the player has, and that it is kept: stars, unlocking, coins, purchases, the Codex, hints,
// replays, and saves from older versions of the game. Each test starts the app on a save (see
// helpers.ts), as a phone does.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readSaved, restartApp, saved, startApp } from "./helpers";

const ALL = 7; // all three stars (STAR_SOLVED | STAR_FLIPS | STAR_MOVES)
const AD_REWARD = 10; // coins for one video (monetization.ts)
// Videos a perfect player (no hints, nothing from the shop) watches to play everything: the bonus
// levels cost 1,235 in all and pay nothing back, the stages pay 600 (progress.ts), so 635 short
const VIDEOS_SOON = 64;
const VIDEOS_LATE = 64;

describe("a new player", () => {
  it("starts with no coins, no stars, the tutorial, and only Alpha open", async () => {
    const app = await startApp();
    expect(app.coins()).toBe(app.STARTING_COINS);
    expect(app.totalStars()).toBe(0);
    expect(app.tutorialStep()).toBe(app.TIERS[0].levels[0]);
    expect(app.starsToUnlock(app.TIERS[0])).toBe(0);
    expect(app.starsToUnlock(app.TIERS[1])).toBe(app.BETA_STARS);
    expect(app.activeLook()).toEqual({ skin: "classic", shape: "square" });
  });

  it("an unreadable save starts afresh instead of crashing", async () => {
    const app = await startApp({ "progress-v1": "{broken", "wallet-v1": "not json" });
    expect(app.totalStars()).toBe(0);
    expect(app.coins()).toBe(app.STARTING_COINS);
  });
});

describe("stars", () => {
  it("are added to the best, saved, and kept when the app restarts", async () => {
    let app = await startApp();
    const level = app.TIERS[0].levels[0];
    expect(app.award(level, app.STAR_SOLVED)).toBe(app.STAR_SOLVED);
    expect(app.award(level, app.STAR_SOLVED | app.STAR_MOVES)).toBe(app.STAR_MOVES); // only the new one
    expect(app.award(level, app.STAR_SOLVED)).toBe(0);
    expect(readSaved("progress-v1")[level.key]).toBe(app.STAR_SOLVED | app.STAR_MOVES);
    app = await restartApp();
    expect(app.starsOf(app.TIERS[0].levels[0])).toBe(app.STAR_SOLVED | app.STAR_MOVES);
  });

  it("the tutorial: Alpha, Beta, home for Beta's coins, then Gamma 1", async () => {
    let app = await startApp();
    const [tap, hold] = app.TIERS[0].levels;
    app.award(tap, ALL);
    expect(app.tutorialStep()).toBe(hold);
    app.award(hold, app.STAR_SOLVED | app.STAR_MOVES);
    app = await restartApp(); // (closed halfway: goes on where it was)
    // (Beta is opened by the player: home, its screen, its first level)
    expect(app.tutorialScreen()).toBe("home");
    app.openTutorialStage();
    expect(app.tutorialScreen()).toBe("tier");
    app.pickTutorialLevel();
    for (const level of app.TIERS[1].levels) {
      expect(app.tutorialStep()).toBe(level);
      expect(app.tutorialScreen()).toBe("level");
      app.award(level, ALL);
    }
    const last = app.TIERS[2].levels[0];
    expect(app.tutorialStep()).toBe(last); // (Gamma is open with these stars)
    app.payStageRewards();
    app = await restartApp();
    expect(app.coins()).toBe(app.STAGE_REWARD);
    expect(app.tutorialScreen()).toBe("home"); // (Gamma, to open)
    expect(app.tutorialStep()!.id).toBe(last.id);
    app.award(app.TIERS[2].levels[0], app.STAR_SOLVED | app.STAR_MOVES); // (with forces; then with flips)
    expect(app.tutorialStep()!.id).toBe(last.id);
    app.award(app.TIERS[2].levels[0], app.STAR_FLIPS);
    expect(app.hintLessonDue()).toBe(true); // (last: Alpha 2 again, for a hint)
    expect(app.tutorialScreen()).toBe("home");
    app.pickTutorialLevel();
    expect(app.tutorialScreen()).toBe("level");
    app.finishTutorial();
    expect(app.tutorialStep()).toBeNull();
    expect(app.codexOpen()).toBe(false); // (the Codex comes later, with Alpha 2's flips-only star)
    expect(app.codexLessonDue()).toBe(false);
  });

  it("the tutorial never leads to Beta while it is closed, nor a player with stars elsewhere", async () => {
    const app = await startApp();
    for (const level of app.TIERS[0].levels) app.award(level, app.STAR_SOLVED);
    expect(app.tutorialStep()).toBeNull(); // (2 stars: Beta needs 5)
    for (const level of app.TIERS[0].levels) app.award(level, ALL);
    app.award(app.TIERS[2].levels[1], app.STAR_SOLVED);
    expect(app.tutorialStep()).toBeNull();
  });

  it("Beta's stars from 1.0.9: the level that came has those of the one that left, the others stay", async () => {
    const old = JSON.parse(readFileSync("tests/e2e/saves/levels-1.0.5.json", "utf8")).tiers[1].levels as { board: string }[];
    const { standardForm } = await import("../../src/levels/levels");
    const keys = old.map((l) => standardForm(l.board));
    let app = await startApp({ "tutorial-done-v1": true, "progress-v1": { [keys[0]]: 7, [keys[1]]: 5, [keys[2]]: 1, [keys[3]]: 3 } });
    const bits = () => app.TIERS[1].levels.map((l) => app.starsOf(l));
    expect(bits()).toEqual([3, 5, 7, 1]);
    app = await restartApp();
    expect(bits()).toEqual([3, 5, 7, 1]);
    expect(readSaved("progress-v1")[keys[3]]).toBe(3); // (kept, for a rollback to 1.0.9)
  });
});

describe("unlocking", () => {
  // Give `count` stars, level by level, in the tiers before `tier`
  const giveStars = (app: Awaited<ReturnType<typeof startApp>>, before: number, count: number) => {
    for (const level of app.TIERS.slice(0, before).flatMap((t) => t.levels)) {
      const n = Math.min(3, count);
      if (n <= 0) break;
      app.award(level, [0, 1, 3, 7][n]);
      count -= n;
    }
  };

  it("Beta opens at 5 stars", async () => {
    const app = await startApp();
    giveStars(app, 1, 4);
    expect(app.starsToUnlock(app.TIERS[1])).toBe(1);
    giveStars(app, 1, 5);
    expect(app.starsToUnlock(app.TIERS[1])).toBe(0);
  });

  it("later stages open at UNLOCK_SHARE of the stars before them", async () => {
    for (const i of [2, 3]) {
      saved.clear();
      const app = await startApp();
      const total = app.TIERS.slice(0, i).reduce((n, t) => n + app.maxStars(t), 0);
      const needed = Math.ceil(app.UNLOCK_SHARE * total - 1e-9);
      expect(app.unlockStars(i)).toBe(needed);
      giveStars(app, i, needed - 1);
      expect(app.starsToUnlock(app.TIERS[i])).toBe(1);
      giveStars(app, i, needed);
      expect(app.starsToUnlock(app.TIERS[i])).toBe(0);
    }
  });

  it("a stage can be bought with coins, only with enough of them", async () => {
    const app = await startApp({ "wallet-v1": { coins: 100 } });
    const beta = app.TIERS[1];
    expect(app.buyTier(beta)).toBe(true);
    expect(app.coins()).toBe(100 - app.UNLOCK_COST);
    expect(app.starsToUnlock(beta)).toBe(0);
    expect(app.buyTier(app.TIERS[2])).toBe(false); // (0 coins left)
    expect((await restartApp()).starsToUnlock((await restartApp()).TIERS[1])).toBe(0);
  });

  it("a stage's bonus levels can be bought once it is complete, all groups at once; completing them pays nothing back", async () => {
    const app = await startApp({ "wallet-v1": { coins: 1_000 } });
    const bonus = app.BONUS_TIERS.find((b) => b.stage === "Eta")!; // (a full-size one: 150)
    const main = bonus.main!;
    // (bonus levels are in the game once Theta is cleared: see "bonus levels only from Kappa on")
    for (const level of app.TIERS[9].levels) app.award(level, ALL);
    // Not before the stage is complete, and not as a stage (buyTier)
    expect(app.starsToUnlock(bonus)).toBe(app.maxStars(main));
    expect(app.canBuyBonus(bonus)).toBe(false);
    expect(app.buyBonus(bonus)).toBe(false);
    expect(app.buyTier(bonus)).toBe(false);
    expect(app.coins()).toBe(1_000);
    for (const level of main.levels.slice(1)) app.award(level, ALL);
    expect(app.starsToUnlock(bonus)).toBe(3); // (one level of the stage left)
    app.award(main.levels[0], ALL);
    // Complete: for sale, still closed until bought
    expect(app.starsToUnlock(bonus)).toBe(0);
    expect(app.isTierOpen(bonus)).toBe(false);
    app.payStageRewards(); // (the stage's own reward: tested under coins)
    const coins = app.coins();
    expect(app.buyBonus(bonus)).toBe(true);
    expect(app.coins()).toBe(coins - app.BONUS_UNLOCK_COST);
    expect(app.isTierOpen(bonus)).toBe(true);
    expect(app.canBuyBonus(bonus)).toBe(false); // (once)
    expect(bonus.levels.every((l) => app.isLevelOpen(bonus, l))).toBe(true);
    // Their stars: in the total, not towards the next stage
    const next = app.TIERS[app.TIERS.indexOf(main) + 1];
    const needed = app.starsToUnlock(next);
    const total = app.totalStars();
    app.award(bonus.levels[0], ALL);
    expect(app.totalStars()).toBe(total + 3);
    expect(app.starsToUnlock(next)).toBe(needed);
    // Every bonus star: no coins back (the stars are the reward), also after a restart
    expect(app.payStageRewards()).toEqual([]);
    for (const level of bonus.levels) app.award(level, ALL);
    const before = app.coins();
    expect(app.payStageRewards()).toEqual([]);
    expect(app.coins()).toBe(before);
    expect((await restartApp()).payStageRewards()).toEqual([]);
  });

  it("bonus levels cost by their size: Alpha 10, Beta 25, Gamma to Epsilon 50, Zeta 100, Mu 200, the others 150", async () => {
    const app = await startApp();
    const prices: Record<string, number> = { Alpha: 10, Beta: 25, Gamma: 50, Delta: 50, Epsilon: 50, Zeta: 100, Mu: 200 };
    for (const bonus of app.BONUS_TIERS) {
      const cost = prices[bonus.stage] ?? 150;
      expect(app.bonusCostOf(bonus)).toBe(cost);
    }
  });

  // Nearly free to play: a perfect player (no hints, nothing from the shop) reaches every level,
  // every bonus level and the final challenge with the coins the game pays for completing stages
  // and bonus levels, plus a few videos (AD_REWARD each, watched only when a bonus stage can't be
  // paid for), whether the bonus levels are bought as soon as they can be or only after every
  // stage. A change to prices or rewards shows up here.
  for (const [order, videos] of [["bonus levels as soon as possible", VIDEOS_SOON], ["every stage first, then the bonus levels", VIDEOS_LATE]] as const) {
    it(`the whole game takes ${videos} videos without hints (${order})`, async () => {
      const app = await startApp();
      let watched = 0;
      const pay = (cost: number) => {
        while (app.coins() < cost) {
          app.earnCoins(AD_REWARD);
          watched++;
        }
      };
      const complete = (tier: (typeof app.TIERS)[number]) => {
        for (const level of tier.levels) {
          expect(app.isLevelOpen(tier, level)).toBe(true); // (opened by stars alone)
          app.award(level, ALL);
        }
        app.payStageRewards();
      };
      const playBonus = (bonus: (typeof app.BONUS_TIERS)[number]) => {
        pay(app.bonusCostOf(bonus));
        expect(app.buyBonus(bonus)).toBe(true);
        complete(bonus);
      };
      for (const stage of app.TIERS) {
        complete(stage);
        // (as soon as possible: every bonus stage that can be bought now; none before Kappa is
        // cleared, then the ones of every stage cleared so far)
        if (order.startsWith("bonus")) app.BONUS_TIERS.filter(app.canBuyBonus).forEach(playBonus);
      }
      if (!order.startsWith("bonus")) app.BONUS_TIERS.forEach(playBonus);
      expect(app.isFinalOpen()).toBe(true);
      expect(app.isFinalGoalOpen("flips")).toBe(true);
      expect(watched).toBe(videos);
    });
  }

  it("bonus levels only from Kappa on: none offered before it is cleared, then every cleared stage's", async () => {
    const app = await startApp({ "wallet-v1": { coins: 1_000 } });
    for (const stage of app.TIERS.slice(0, 9)) for (const level of stage.levels) app.award(level, ALL);
    expect(app.bonusesShown()).toBe(false);
    expect(app.BONUS_TIERS.filter(app.canBuyBonus)).toEqual([]);
    expect(app.buyBonus(app.BONUS_TIERS[0])).toBe(false);
    for (const level of app.TIERS[9].levels) app.award(level, ALL);
    expect(app.bonusesShown()).toBe(true);
    expect(app.bonusIntroDue()).toBe(true);
    expect(app.bonusLessonTier().stage).toBe("Beta"); // (the first to buy)
    expect(app.BONUS_TIERS.filter(app.canBuyBonus).map((b) => b.stage)).toEqual(app.TIERS.slice(0, 10).map((t) => t.stage));
  });

  it("a player who already knows bonus levels (they used to come with Epsilon) keeps them before Kappa", async () => {
    const app = await startApp({ "wallet-v1": { coins: 1_000 }, "bonus-intro-v1": true });
    for (const level of app.TIERS[4].levels) app.award(level, ALL);
    expect(app.bonusIntroDue()).toBe(false);
    expect(app.BONUS_TIERS.filter(app.canBuyBonus).map((b) => b.stage)).toEqual(["Epsilon"]);
  });

  it("the shop lesson: after Delta's coins, a color then a shape, once", async () => {
    const app = await startApp({ "discoveries-v1": { 1: 1 << 18 } }); // (the Codex lesson done: it comes first)
    for (const stage of app.TIERS.slice(0, 4)) for (const level of stage.levels) app.award(level, ALL);
    expect(app.shopLessonStep()).toBe(null); // (Delta's coins not paid yet: the home screen pays them)
    app.payStageRewards();
    expect(app.shopLessonStep()).toBe("skin");
    app.buyMysterySkins(1);
    app.advanceShopLesson();
    expect(app.shopLessonStep()).toBe("shape");
    app.buyMysteryShapes(1);
    app.advanceShopLesson();
    expect(app.shopLessonStep()).toBe(null);
    expect((await restartApp()).shopLessonStep()).toBe(null);
  });

  it("the shop lesson goes on with the shape when the app was closed after buying the color", async () => {
    let app = await startApp({ "discoveries-v1": { 1: 1 << 18 } });
    for (const stage of app.TIERS.slice(0, 4)) for (const level of stage.levels) app.award(level, ALL);
    app.payStageRewards();
    app.buyMysterySkins(1);
    app.advanceShopLesson();
    app = await restartApp();
    expect(app.shopLessonStep()).toBe("shape");
    app = await restartApp(); // (and again)
    expect(app.shopLessonStep()).toBe("shape");
    app.buyMysteryShapes(1);
    app.advanceShopLesson();
    expect((await restartApp()).shopLessonStep()).toBe(null);
  });

  it("the bonus levels' lesson goes on when the app was closed after buying them", async () => {
    let app = await startApp({ "discoveries-v1": { 1: 1 << 18 }, "shop-lesson-v1": 2, "ranked-announced-v1": true });
    for (const stage of app.TIERS.slice(0, 10)) for (const level of stage.levels) app.award(level, ALL);
    app.payStageRewards();
    const bonus = app.bonusLessonTier();
    app.coverLessonCost(app.bonusCostOf(bonus));
    expect(app.buyBonus(bonus)).toBe(true);
    app = await restartApp();
    expect(app.nextLesson()).toBe("bonus");
    expect(app.isTierOpen(app.bonusLessonTier())).toBe(true); // (its second step: the bonus stars)
    app.markBonusIntroduced();
    expect((await restartApp()).nextLesson()).toBe(null);
  });

  it("a player from before the lessons, past Delta with no Codex entry: the Codex lesson first, not both (main.ts would send them back and forth forever)", async () => {
    const app = await startApp({ "wallet-v1": { version: 3, coins: 300, unlocked: [], rewarded: [1, 2, 3, 4] } });
    for (const stage of app.TIERS.slice(0, 4)) for (const level of stage.levels) app.award(level, ALL);
    expect(app.codexLessonDue()).toBe(true);
    expect(app.shopLessonStep()).toBe(null);
  });

  it("lessons due at once come one by one: the Codex, the shop, ranked, bonus levels, the final challenge", async () => {
    const app = await startApp();
    for (const stage of app.TIERS) for (const level of stage.levels) app.award(level, ALL);
    app.payStageRewards();
    expect(app.nextLesson()).toBe("codex");
    expect(app.discover(app.TIERS[0], app.fixedEntryPattern())).toBe(true);
    expect(app.nextLesson()).toBe("shop");
    app.advanceShopLesson();
    expect(app.nextLesson()).toBe("shop");
    app.advanceShopLesson();
    expect(app.nextLesson()).toBe("ranked");
    app.finishRankedLesson();
    expect(app.nextLesson()).toBe("bonus");
    app.markBonusIntroduced();
    expect(app.nextLesson()).toBe("final");
    app.markFinalRevealed();
    expect(app.nextLesson()).toBe(null);
  });

  it("every combination of lessons due at once: each once, in the fixed order", async () => {
    const probe = await startApp();
    const stars = Object.fromEntries(probe.TIERS.flatMap((t) => t.levels).map((l) => [l.key, ALL]));
    const order = ["codex", "shop", "ranked", "bonus", "final"] as const;
    const pattern = probe.fixedEntryPattern();
    // (what is saved once a lesson is done)
    const done = {
      codex: ["discoveries-v1", { 1: pattern }], shop: ["shop-lesson-v1", 2],
      ranked: ["ranked-announced-v1", true], bonus: ["bonus-intro-v1", true], final: ["final-revealed-v1", true],
    } as const;
    for (let due = 0; due < 32; due++) {
      saved.clear();
      const left = order.filter((_, i) => (due >> i) & 1);
      const app = await startApp({
        "tutorial-done-v1": true, "progress-v1": stars,
        "wallet-v1": { version: 3, coins: 400, unlocked: [], rewarded: probe.TIERS.map((t) => t.id) },
        ...Object.fromEntries(order.filter((l) => !left.includes(l)).map((l) => done[l])),
      });
      const finish = {
        codex: () => app.discover(app.TIERS[0], pattern),
        shop: () => { app.advanceShopLesson(); app.advanceShopLesson(); },
        ranked: app.finishRankedLesson, bonus: app.markBonusIntroduced, final: app.markFinalRevealed,
      };
      for (const lesson of left) {
        expect(app.nextLesson(), left.join()).toBe(lesson);
        finish[lesson]();
      }
      expect(app.nextLesson(), left.join()).toBe(null);
    }
  }, 20_000);

  it("the tutorial comes before every other lesson (ranked bought open meanwhile)", async () => {
    const app = await startApp({ "wallet-v1": { version: 3, coins: 0, unlocked: [4], rewarded: [] } });
    expect(app.rankedLessonDue()).toBe(true);
    expect(app.nextLesson()).toBe("tutorial");
  });

  it("a player who already owns a color skips the shop lesson (the wallet read first)", async () => {
    const app = await startApp({ "wallet-v1": { version: 3, coins: 300, unlocked: [], rewarded: [1, 2, 3, 4], skins: ["classic", "x"] } });
    for (const stage of app.TIERS.slice(0, 4)) for (const level of stage.levels) app.award(level, ALL);
    expect(app.shopLessonStep()).toBe(null);
  });

  it("bonus levels added in an update: open to whoever bought them, and their reward isn't paid twice", async () => {
    // A player who bought Gamma's bonus levels and was paid for completing them, before more were
    // added: now some of them have no stars yet (here: none of the last one), then they get them
    const probe = await startApp();
    const bonus = probe.BONUS_TIERS.find((b) => b.stage === "Gamma")!;
    const stars = Object.fromEntries([...bonus.main!.levels, ...bonus.levels.slice(0, -1)].map((l) => [l.key, ALL]));
    const app = await startApp({
      "progress-v1": stars,
      "wallet-v1": { coins: 0, unlocked: [bonus.id], rewarded: [bonus.main!.id, bonus.id] },
    });
    const gamma = app.BONUS_TIERS.find((b) => b.id === bonus.id)!;
    const added = gamma.levels.at(-1)!;
    expect(app.isLevelOpen(gamma, added)).toBe(true); // (no need to buy again)
    app.award(added, ALL);
    expect(app.isTierComplete(gamma)).toBe(true);
    expect(app.payStageRewards()).toEqual([]);
    expect(app.coins()).toBe(0);
  });

});

describe("coins", () => {
  it("a completed stage pays its reward once, also after a restart", async () => {
    let app = await startApp();
    for (const level of app.TIERS[0].levels) app.award(level, ALL);
    expect(app.payStageRewards().map((t) => t.name)).toEqual(["Alpha"]);
    expect(app.coins()).toBe(app.STARTING_COINS + app.STAGE_REWARD);
    expect(app.payStageRewards()).toEqual([]);
    app = await restartApp();
    expect(app.payStageRewards()).toEqual([]);
    expect(app.coins()).toBe(app.STARTING_COINS + app.STAGE_REWARD);
  });

  it("hints come in a random order, the same every time: no kind of move and no place on the board first", async () => {
    const app = await startApp();
    let forces = 0, expectedForces = 0, rows = 0, expectedRows = 0, count = 0;
    for (const level of app.ALL_TIERS.flatMap((t) => t.levels)) {
      for (const goal of ["flips", "moves"] as const) {
        const hints = app.solutionFor(level, goal);
        expect(app.solutionFor(level, goal)).toEqual(hints);
        expect(hints.map((m) => m.tile).sort((a, b) => a - b)).toEqual((goal === "flips" ? level.solutionFlips
          : [...level.solutionMoves.flips, ...level.solutionMoves.forces]).slice().sort((a, b) => a - b));
        // (the first hint, against the average of all its moves)
        rows += hints[0].tile;
        expectedRows += hints.reduce((n, m) => n + m.tile, 0) / hints.length;
        if (hints[0].kind === "force") forces++;
        expectedForces += hints.filter((m) => m.kind === "force").length / hints.length;
        count++;
      }
    }
    expect(Math.abs(forces - expectedForces) / count).toBeLessThan(0.02);
    expect(Math.abs(rows - expectedRows) / count).toBeLessThan(0.5); // (in tiles, of 0 to 24)
  });

  it("a hint costs 5 coins, and there are no more hints than moves in the solution", async () => {
    const app = await startApp({ "wallet-v1": { coins: 100 } });
    const level = app.TIERS[0].levels[0];
    const moves = app.solutionFor(level, "moves").length;
    for (let i = 0; i < moves; i++) expect(app.buyHint(level, "moves")).toBe(true);
    expect(app.buyHint(level, "moves")).toBe(false);
    expect(app.coins()).toBe(100 - moves * app.HINT_COST);
  });
});

describe("purchases (coins bought with real money)", () => {
  it("a purchase adds its coins once, even when the store hands it over again", async () => {
    let app = await startApp();
    expect(app.creditPurchase("GPA.1234", 100)).toBe(true);
    expect(app.creditPurchase("GPA.1234", 100)).toBe(false);
    expect(app.coins()).toBe(app.STARTING_COINS + 100);
    app = await restartApp(); // (the store hands it over again at the next start)
    expect(app.creditPurchase("GPA.1234", 100)).toBe(false);
    expect(app.coins()).toBe(app.STARTING_COINS + 100);
  });

  it("Reset progress gives bought coins back, and still knows the purchases", async () => {
    const app = await startApp();
    app.creditPurchase("t1", 100);
    app.creditPurchase("t2", 100);
    app.buyTier(app.TIERS[1]);
    app.award(app.TIERS[0].levels[0], ALL);
    await app.resetProgress();
    expect(app.totalStars()).toBe(0);
    expect(app.coins()).toBe(app.STARTING_COINS + 200);
    expect(app.creditPurchase("t1", 100)).toBe(false);
    const again = await restartApp();
    expect(again.coins()).toBe(again.STARTING_COINS + 200);
    expect(again.starsToUnlock(again.TIERS[1])).toBeGreaterThan(0); // (the bought stage is closed again)
  });
});

describe("the coins of a promo code", () => {
  it("are given once, also after a restart, and come back with Reset progress", async () => {
    const app = await startApp({ "wallet-v1": { coins: 30 } }); // (a save from before there were any)
    expect(app.creditGift("tester", 200)).toBe(true);
    expect(app.creditGift("tester", 200)).toBe(false);
    expect(app.coins()).toBe(230);
    await app.loadProgress();
    expect(app.creditGift("tester", 200)).toBe(false);
    app.devSetCoins(5); // (spent)
    await app.resetProgress();
    expect(app.coins()).toBe(app.STARTING_COINS + 200);
    expect(app.creditGift("tester", 200)).toBe(false);
    expect(app.hasPurchased()).toBe(false);
  });
});

describe("saves from older versions", () => {
  it("1.0.9 to 1.1.0: the levels that were replaced give their stars to the new ones, and keep them for a rollback", async () => {
    const old109 = JSON.parse(readFileSync("tests/e2e/saves/levels-1.0.9.json", "utf8")) as { tiers: { levels: { board: string }[] }[] };
    const probe = await startApp();
    const stars = Object.fromEntries(old109.tiers.flatMap((t) => t.levels).map((l) => [probe.standardForm(l.board), ALL]));
    let app = await startApp({ "tutorial-done-v1": true, "progress-v1": stars });
    for (const tier of app.TIERS) expect(app.isTierComplete(tier), tier.name).toBe(true);
    expect(app.isFinalOpen()).toBe(true);
    const total = app.totalStars();
    expect(readSaved("progress-v1")).toMatchObject(stars); // (1.0.9 still finds every star)
    // (the old ones saved, but never counted: 666 is the most there is, 700 with the final challenge)
    expect(Object.keys(readSaved("progress-v1")).length).toBeGreaterThan(app.TIERS.flatMap((t) => t.levels).length);
    expect(app.stageStars()).toBe(666);
    expect(app.bonusStars()).toBe(0);
    app.awardFinalStar("solve");
    expect(app.stageStars()).toBe(700);
    app = await restartApp();
    expect(app.totalStars()).toBe(total);
  });

  it("version 1: bought groups of levels by place become groups by minMoves", async () => {
    const app = await startApp({ "wallet-v1": { coins: 30, grades: ["5:1"] } });
    expect(readSaved("wallet-v1").grades).toEqual(["5/4"]);
    expect(readSaved("wallet-v1").version).toBe(3);
    expect(app.coins()).toBe(30);
  });

  it("version 2: the lists of opened stages and groups start over", async () => {
    await startApp({ "wallet-v1": { version: 2, coins: 40, unlocked: [2, 3], grades: ["3/4"] } });
    expect(readSaved("wallet-v1")).toMatchObject({ version: 3, coins: 40, unlocked: [], grades: [] });
  });

  it("a skin taken out of the game is swapped for Classic", async () => {
    const app = await startApp({ "wallet-v1": { version: 3, skins: ["classic", "gone"], skin: "gone" } });
    expect(app.activeLook().skin).toBe("classic");
  });

  it("a moves star earned with more forces than the level now allows is taken back", async () => {
    const { TIERS } = await startApp();
    const levels = TIERS.flatMap((t) => t.levels);
    const over = levels.find((l) => l.maxForces >= 1)!;
    const exact = levels.find((l) => l.maxForces >= 1 && l !== over)!;
    const none = levels.find((l) => l.maxForces === 0 && l.minMoves > 1)!;
    const forces = (n: number) => Array.from({ length: n }, (_, i) => 32 + i); // (a force is tile + 32)
    saved.clear();
    const app = await startApp({
      "progress-v1": { [over.key]: ALL, [exact.key]: ALL, [none.key]: ALL },
      "replays-v1": {
        [over.board]: { moves: forces(over.maxForces + 1), flips: [1, 2] },
        [exact.board]: { moves: forces(exact.maxForces) },
        [none.board]: { moves: [...forces(1), 3] },
      },
    });
    const find = (id: string) => app.TIERS.flatMap((t) => t.levels).find((l) => l.id === id)!;
    expect(app.starsOf(find(over.id))).toBe(ALL & ~app.STAR_MOVES);
    expect(readSaved("replays-v1")[over.board]).toEqual({ flips: [1, 2] }); // (the flips replay stays)
    expect(app.starsOf(find(exact.id))).toBe(ALL);
    expect(app.starsOf(find(none.id))).toBe(ALL & ~app.STAR_MOVES);
    // Once is enough: a second start changes nothing
    const before = saved.get("progress-v1");
    await restartApp();
    expect(saved.get("progress-v1")).toBe(before);
  });
});

describe("ranked difficulties", () => {
  it("each opens with a stage, once it is open: flips d with stage d, moves m with stage 2m - 4", async () => {
    const app = await startApp();
    const { isDifficultyOpen, unlockStage } = await import("../../src/ranked/unlock");
    expect([4, 5, 6, 7, 8].map((m) => unlockStage("moves", m)?.name)).toEqual(["Delta", "Zeta", "Theta", "Kappa", "Mu"]);
    expect([4, 12].map((d) => unlockStage("flips", d)?.name)).toEqual(["Delta", "Mu"]);
    expect(isDifficultyOpen("flips", 4)).toBe(false);
    expect(isDifficultyOpen("moves", 4)).toBe(false);
    // Every star before a stage: that stage open (none of its own stars needed)
    const openUpTo = (difficulty: number) => {
      for (const tier of app.TIERS.filter((t) => t.difficulty < difficulty)) {
        for (const level of tier.levels) app.award(level, app.ALL_STARS);
      }
    };
    openUpTo(4); // Delta
    expect(isDifficultyOpen("flips", 4)).toBe(true);
    expect(isDifficultyOpen("moves", 4)).toBe(true);
    expect(isDifficultyOpen("flips", 5)).toBe(false);
    expect(isDifficultyOpen("moves", 5)).toBe(false);
    openUpTo(6); // Zeta
    expect(isDifficultyOpen("flips", 6)).toBe(true);
    expect(isDifficultyOpen("moves", 5)).toBe(true);
    expect(isDifficultyOpen("moves", 6)).toBe(false);
  });
});

describe("the Codex", () => {
  it("allows Alpha 1 force, the last three stages 3, the others 2", async () => {
    const app = await startApp();
    const forces = app.TIERS.map((t) => app.entryForces(t));
    expect(forces[0]).toBe(1);
    expect(forces.slice(-3)).toEqual([3, 3, 3]);
    expect(forces.slice(1, -3).every((n) => n === 2)).toBe(true);
  });

  it("a completed stage earns one entry, of 1 up to its number of forces, that flips can solve", async () => {
    const app = await startApp({ "tutorial-done-v1": true });
    const beta = app.TIERS[1];
    expect(app.discover(beta, 1)).toBe(false); // (not completed yet)
    for (const level of beta.levels) app.award(level, ALL);
    expect(app.entriesToClaim()).toBe(1);
    expect(app.codexOpen()).toBe(false); // (it waits there: Alpha's opens the Codex)
    expect(app.discover(beta, 0)).toBe(false); // (no forces)
    expect(app.discover(beta, 0b111)).toBe(false); // (Beta: at most 2)
    const tile = [...Array(25).keys()].find((k) => app.discover(beta, 1 << k));
    expect(tile).toBeDefined();
    expect(app.entryOf(beta)).toBe(1 << tile!);
    expect(app.entriesToClaim()).toBe(0);
    expect((await restartApp()).entryOf((await restartApp()).TIERS[1])).toBe(1 << tile!);
  });

  it("Alpha's entry opens the Codex: earned with Alpha 2's flips-only star, only its own board", async () => {
    let app = await startApp({ "tutorial-done-v1": true });
    const [one, two] = app.TIERS[0].levels;
    app.award(one, ALL);
    app.award(two, app.STAR_SOLVED | app.STAR_MOVES);
    expect(app.codexOpen()).toBe(false);
    expect(app.discover(app.TIERS[0], 1 << 18)).toBe(false);
    app.award(two, app.STAR_FLIPS);
    app = await restartApp(); // (closed before it was made: still due)
    const alpha = app.TIERS[0];
    expect(app.codexOpen()).toBe(true);
    expect(app.codexLessonDue()).toBe(true);
    expect(app.discover(alpha, 1)).toBe(false); // (another pattern)
    expect(app.discover(alpha, 1 << 18)).toBe(true); // (Alpha 2: the solved board with tile 18 forced)
    expect(app.codexLessonDue()).toBe(false);
    expect(app.resetEntry(alpha)).toBe(false); // (can't be reset)
  });

  it("a player who made an entry before that rule keeps the Codex", async () => {
    const app = await startApp({ "tutorial-done-v1": true, "discoveries-v1": { 2: 1 } });
    expect(app.codexOpen()).toBe(true);
    expect(app.codexLessonDue()).toBe(false);
  });
});

describe("the game mastered", () => {
  it("every bonus star and the final challenge's five blue ones: told once", async () => {
    let app = await startApp();
    app.giveAllStars();
    expect(app.hasMastered()).toBe(false); // (the final challenge's blue ones are missing)
    for (const goal of ["flips", "moves", "solve7", "flips7"] as const) app.awardFinalStar(goal);
    expect(app.masteryDue()).toBe(false);
    app.awardFinalStar("moves7");
    expect(app.masteryDue()).toBe(true);
    app.markMasteryShown();
    app = await restartApp();
    expect(app.hasMastered()).toBe(true);
    expect(app.masteryDue()).toBe(false);
    app.giveMastery(); // (the test tool: told again)
    expect(app.masteryDue()).toBe(true);
  });
});

describe("replays", () => {
  it("only solves that earned the flips or the moves star are kept", async () => {
    const app = await startApp();
    const level = app.TIERS[0].levels[0];
    app.recordSolve(level, [{ kind: "flip", tile: 3 }], app.STAR_SOLVED);
    expect(app.hasRecordedSolves(level)).toBe(false);
    app.recordSolve(level, [{ kind: "force", tile: 3 }], app.STAR_MOVES);
    expect(app.recordedSolves(level)).toEqual({ moves: [{ kind: "force", tile: 3 }] });
    expect(readSaved("replays-v1")[level.board]).toEqual({ moves: [35] });
  });
});

describe("the debug screen's save tools", () => {
  it("a copied save loads back the same, on a fresh phone", async () => {
    let app = await startApp();
    app.award(app.TIERS[0].levels[0], ALL);
    app.creditPurchase("t1", 100);
    const text = await app.exportSave();
    saved.clear();
    app = await startApp();
    expect(app.totalStars()).toBe(0);
    await app.importSave(text);
    expect(app.totalStars()).toBe(3);
    expect(app.coins()).toBe(app.STARTING_COINS + 100);
    await expect(app.importSave('{"something": "else"}')).rejects.toThrow();
  });
});
