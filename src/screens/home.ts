// The home screen: the title, the stars and coins, and the tiers, each one a card with its
// progress. A tier that is still locked says what opens it: more stars in all, or coins.
import { BONUS_TIERS, TIERS, bonusOf, findTier, type Tier } from "../levels/levels";
import {
  FINAL_GOALS, UNLOCK_COST, activeLook, hasMastered, markMasteryShown, masteryDue, devilLookDue, markDevilLookShown, bonusCostOf, hasFinalStar, isFinalOpen, bonusStars, buyTier, canBuyBonus, codexOpen, coins, entriesToClaim, isTierOpen, maxStars, payStageRewards, resetProgress,
  isRankedOpen, shopLessonStep, tutorialScreen, tutorialStep, openTutorialStage, hintLessonDue, bonusIntroDue, markBonusIntroduced, bonusLessonTier, coverLessonCost, buyBonus, nextLesson, rankedStage, finalRevealDue, markMasteredShown, newlyMastered,
  rewardOf, stageStars, starsToUnlock, tierSolved, tierStars, totalStars, curseActive, PICK_COST,
} from "../progress";
import { TEST_BUILD } from "../buildFlags";
import { adsAvailable, privacyOptionsRequired, showPrivacyOptions } from "../ads";
import { adOffer } from "../adRewards";
import { CLAPPER, canTopUp, openAdOffer, openTopUp } from "./topUp";
import { go } from "../nav";
import { applySkin, masteredFaces } from "../skins";
import { setSoundOn, sound, soundOn } from "../sound";
import { darkMode, setDarkMode } from "../theme";
import { homeArt } from "./homeArt";
import { fetchTopPlayer, knownTopPlayer, sendGames } from "../ranked/online";
import { ALL_BONUS_STARS } from "../ranked/rules";
import { STOPWATCH, TROPHY, showLeaderboard } from "./ranked";
import { BULB, LOCK, coin, difficultyMarks, plural, screen, stageTitle, star } from "./ui";
import { offerBonus } from "./tier";
import { RIM_LIGHTS, runAllRimLights } from "./rimLights";
import { DIGAMMA } from "./final";
import { onlyButtonsClose, pointAt, popup } from "./codex";
import { revealFinal } from "./finalReveal";
import { turnMastered } from "./masterAnim";
import { markReviewAsked, openStorePage, reviewDue } from "../review";

// The game's title: every letter on a tile of the puzzle, green and gold in turn (`first` is
// the place of the first letter in the whole title, so the colors run on to the second row).
// The tiles flip in one after the other when the screen opens.
const titleTiles = (word: string, first: number) =>
  [...word].map((letter, i) => {
    const k = first + i;
    return `<span class="title-tile flip-in${k % 2 ? " gold" : ""}" style="--i: ${k}" aria-hidden="true">${letter}</span>`;
  }).join("");

// The Mastered color's faceted faces, dark and light (skins.ts), for the title's tiles once the game
// is mastered (home.css, .mastered-home .title-tile), and the leaderboard button's: on them, as
// variables of their own
const gemFaces = () => {
  const faces = masteredFaces();
  return `--gem-zero: ${faces.zero}; --gem-one: ${faces.one}`.replace(/"/g, "&quot;");
};

// The shop's button: a shopping bag
const BAG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2z" />` +
  `<path d="M9 10V6.5a3 3 0 0 1 6 0V10" fill="none" /></svg>`;

// The settings button: a gear
const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" />` +
  `<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>`;

// Settings (the gear): the sound on or off (sound.ts), and dark or light mode (theme.ts), each a switch
function openSettings() {
  const row = (name: string, className: string, on: boolean) =>
    `<button type="button" role="switch" class="setting ${className}" aria-checked="${on}"><span>${name}</span>` +
    `<span class="switch" aria-hidden="true"></span></button>`;
  const dialog = popup("settings-dialog", `<h2>Settings</h2>`, `<div class="settings-list">
    ${row("Sound", "sound-switch", soundOn())}
    ${row("Dark mode", "dark-switch", darkMode())}
  </div>`);
  const flip = (selector: string, set: (on: boolean) => void, get: () => boolean) => {
    const button = dialog.querySelector<HTMLButtonElement>(selector)!;
    button.addEventListener("click", () => {
      set(!get());
      button.setAttribute("aria-checked", String(get()));
    });
  };
  flip(".sound-switch", setSoundOn, soundOn);
  flip(".dark-switch", setDarkMode, darkMode);
}

// A completed stage's crown
const CROWN = `<svg class="crown" viewBox="0 0 24 24" aria-hidden="true">` +
  `<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>`;

const escapeText =(text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// The final challenge's card: "Are you ready?" and its six stars, open or not (Solve it's gold, a
// blue one for each bonus goal)
const finalCardInner = () => {
  const blue = FINAL_GOALS.filter((g) => g !== "solve");
  const stars = `<span class="final-card-stars" aria-label="${FINAL_GOALS.filter(hasFinalStar).length} of ${FINAL_GOALS.length} stars">${
    star(hasFinalStar("solve"))}<span class="blue-stars">${blue.map((g) => star(hasFinalStar(g))).join("")}</span></span>`;
  return `<span class="final-card-eyebrow">The final challenge</span>
      <span class="final-card-title">Are you ready?</span>${stars}`;
};

// Once the game is mastered, a mastered stage's card (home.css, .tier-card.mastered): its name, and
// in place of the difficulty marks, THE FINAL CHALLENGE; a crown and Mastered; and in place of the
// bars its six stars, all alike, in ice (home.css, .digamma-mastered)
const finalCardMastered = () => `<a class="tier-card mastered digamma-mastered" href="#/final">
    <span class="tier-title">${stageTitle(DIGAMMA)}</span>
    <span class="final-phrase">The final challenge</span>
    <span class="tier-meta complete-badge mastered-badge">${CROWN} Mastered</span>
    <span class="ice-stars" aria-label="${FINAL_GOALS.length} of ${FINAL_GOALS.length} stars">
      <svg class="ice-defs" aria-hidden="true"><defs><linearGradient id="ice-star" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#b8e6ff"/><stop offset="1" stop-color="#3f9be8"/>
      </linearGradient></defs></svg>
      ${FINAL_GOALS.map(() => star(true, "ice-star")).join("")}</span>
  </a>`;

// Digamma's red and black on the home screen already shown in this run of the app (it fades in
// only the first time: .curse-in)
let curseShown = false;

export function homeScreen(rerender: () => void) {
  const total = totalStars();
  // The stars at the top: the stages' (just the number earned, not how many there are), and once a
  // stage's bonus levels are open, the bonus stars apart, in blue (the color of the bonus bars)
  const bonusOpen = BONUS_TIERS.some(isTierOpen);
  const toClaim = entriesToClaim();
  // Stages (or bonus levels) just completed: their reward is paid now, and the pouch shows the
  // coins from before until the coins have flown in (see flyCoins)
  const rewarded = payStageRewards();
  const shownCoins = coins() - rewarded.reduce((n, t) => n + rewardOf(t), 0);
  // Stages mastered since the home screen last showed them: drawn as Complete first, then turned
  // Mastered with an animation (masterAnim.ts)
  const turning = newlyMastered();
  // A stage's card (asComplete: a mastered one drawn as it was before, Complete)
  const card = (tier: Tier, asComplete = turning.includes(tier)) => {
    const max = maxStars(tier);
    const stars = tierStars(tier);
    const missing = starsToUnlock(tier);
    const head = `
      <span class="tier-title">${stageTitle(tier)}</span>
      ${difficultyMarks(TIERS.indexOf(tier) + 1)}`; // (1 for the first stage, one more per stage)
    if (missing) {
      return `<li><div class="tier-card locked">
        ${head}
        <span class="tier-meta">${LOCK} Earn ${plural(missing, "more star")} in the stages above to open</span>
        <button type="button" class="unlock-button" data-tier="${tier.id}"
          ${coins() < UNLOCK_COST ? "disabled" : ""}>Unlock for ${coin()} ${UNLOCK_COST}</button>
      </div></li>`;
    }
    // Every star of the stage earned: a gold card, with a crown and Complete
    const complete = stars === max;
    // Complete, with its bonus levels bought: a second bar right under the first, for the bonus
    // stars; their count (blue) in place of the stage's (all earned); and the card opens on the
    // bonus levels, until it is mastered. (Not bought yet: they are offered on the stage's screen, tier.ts.)
    const bonus = complete && bonusOf(tier) && isTierOpen(bonusOf(tier)!) ? bonusOf(tier) : undefined;
    // And every bonus star too (a big achievement): the card turns to ice and diamond, Mastered,
    // with no count (see .mastered in home.css)
    const mastered = bonus !== undefined && tierStars(bonus) === maxStars(bonus) && !asComplete;
    const meta = mastered
      ? `<span class="tier-meta complete-badge mastered-badge">${CROWN} Mastered</span>`
      : complete
        ? `<span class="tier-meta complete-badge">${CROWN} Completed</span>`
        : `<span class="tier-meta">${plural(tier.levels.length, "level")} · ${tierSolved(tier)} solved</span>`;
    const count = mastered
      ? ""
      : bonus
        ? `<span class="tier-stars blue-stars">${star(true)} ${tierStars(bonus)} / ${maxStars(bonus)}</span>`
        : `<span class="tier-stars">${star(stars > 0)} ${stars} / ${max}</span>`;
    const bonusBar = bonus
      ? `<span class="progress bonus-progress" style="--done: ${tierStars(bonus) / maxStars(bonus)}"></span>`
      : "";
    // Complete, its bonus levels not bought yet: offered right under the card, on a blue strip
    // joined to it, with the price (tapped: the offer, tier.ts)
    const forSale = complete && bonusOf(tier) && canBuyBonus(bonusOf(tier)!) ? bonusOf(tier) : undefined;
    const offer = forSale
      ? `<button type="button" class="bonus-strip" data-bonus="${forSale.id}">
          <span class="bonus-strip-text"><strong>${forSale.levels.length === 1 ? "Bonus level" : "Bonus levels"}</strong>
            ${plural(forSale.levels.length, "new puzzle")}</span>
          <span class="bonus-strip-price">Unlock for ${coin()} ${bonusCostOf(forSale)}</span>
        </button>`
      : "";
    // (a complete card, not mastered: the gold trim, its rim and lights on the list item, home.css)
    const trimmed = complete && !mastered;
    return `<li${trimmed ? " class=\"trimmed\"" : ""}><a class="tier-card${complete ? " complete" : ""}${mastered ? " mastered" : ""}${forSale ? " has-offer" : ""}"
      href="#/tier/${(bonus && !mastered ? bonus : tier).id}" data-tier="${tier.id}">
      ${head}
      ${meta}
      ${count}
      <span class="progress" style="--done: ${stars / max}"></span>
      ${bonusBar}
    </a>${offer}${trimmed ? RIM_LIGHTS : ""}</li>`;
  };
  const cards = TIERS.map((tier) => card(tier)).join("");

  // The final challenge just opened (666 stars): its reveal, once (finalReveal.ts); its card
  // hidden until then
  const revealing = finalRevealDue();
  // Digamma there and not beaten yet: the title and the art locked in its blood red and black, a
  // reminder (the tiles keep the player's look); only once its reveal has played (finalReveal.ts
  // turns it on there), fading in the first time in a run of the app. Every bonus star (and the home screen has shown
  // it, announceMastery): the home screen Mastered, the title saying WELL DONE!
  const locked = curseActive();
  const fadeCurse = locked && !curseShown;
  if (locked) curseShown = true;
  const masteredHome = hasMastered() && !masteryDue();
  const element = screen(`home-screen${locked ? " digamma-lock" : ""}${fadeCurse ? " curse-in" : ""}${masteredHome ? " mastered-home" : ""}`, `
    <div class="home-art">${homeArt()}</div>
    <a class="round-button shop-button" href="#/shop" aria-label="Shop">${BAG}</a>
    ${codexOpen() ? `<a class="round-button codex-button" href="#/codex"
      aria-label="Codex${toClaim ? `: ${toClaim} to claim` : ""}">${BULB}${toClaim ? `<span class="notification-bubble" aria-hidden="true">${toClaim}</span>` : ""}</a>` : ""}
    ${adsAvailable() ? (() => {
      // (its badge: how many ads are ready, 1 to 3; none when none is)
      const ready = adOffer().left;
      return `<button type="button" class="round-button ad-button"
        aria-label="Free coins: ${ready} ad${ready === 1 ? "" : "s"} ready">${CLAPPER}${ready
        ? `<span class="notification-bubble" aria-hidden="true">${ready}</span>` : ""}</button>`;
    })() : ""}
    <button type="button" class="round-button settings-button" aria-label="Settings">${GEAR}</button>
    <a class="round-button help-button${total === 0 ? " first-time" : ""}" href="#/how-to-play" aria-label="How to play">?</a>
    <header class="home-header">
      <h1 class="game-title" aria-label="Flip Tiles" style="${gemFaces()}">
        <span class="title-row">${titleTiles(masteredHome ? "WELL" : "FLIP", 0)}</span>
        <span class="title-row">${titleTiles(masteredHome ? "DONE!" : "TILES", 4)}</span>
      </h1>
      <p class="curse-note">Defeat Digamma to end the curse!</p>
      <p class="wealth">
        <span class="pill star-pill" aria-label="${stageStars()} stars">${star(true)} <span class="star-count">${stageStars()}</span></span>
        ${bonusOpen ? `<a class="pill bonus-pill blue-stars" href="#/ranked/leaderboard" aria-label="${bonusStars()} bonus stars: the leaderboard">${star(true)} ${bonusStars()}</a>` : ""}
        ${canTopUp()
          ? `<button type="button" class="pill coin-pill" aria-label="${coins()} coins: top up">${coin()}
              <span class="coin-total">${shownCoins}</span></button>`
          : `<a class="pill coin-pill" href="#/shop" aria-label="${coins()} coins: to the shop">${coin()}
              <span class="coin-total">${shownCoins}</span></a>`}
      </p>
    </header>
    <ul class="tiers">
      <li class="ranked-row">
        ${(() => {
          // (not open yet, until stage Delta opens: a card without a link, with a line under its
          // title saying so, as a locked stage's card)
          const open = isRankedOpen();
          const tag = open ? `a href="#/ranked"` : `div`;
          return `<${tag} class="tier-card ranked-entry${open ? "" : " locked ranked-locked"}">
          <span class="tier-title">${STOPWATCH} Ranked</span>
          <span class="top-player"${knownTopPlayer() ? "" : " hidden"}>#1
            <span class="top-name">${escapeText(knownTopPlayer() ?? "")}</span></span>
          ${open ? "" : `<span class="tier-meta ranked-opens">${LOCK} Unlock stage ${rankedStage().name} to open</span>`}
        </${open ? "a" : "div"}>`;
        })()}
        <a class="leaderboard-button" href="#/ranked/leaderboard" aria-label="Leaderboards" style="${gemFaces()}">${TROPHY}</a>
      </li>
      ${cards}
    </ul>
    ${!isFinalOpen() ? "" : masteredHome ? finalCardMastered()
      : `<a class="final-card${revealing ? " awaiting" : ""}" href="#/final">${finalCardInner()}</a>`}
    <footer class="home-footer">
      <button type="button" class="reset-progress">Reset progress</button>
      ${privacyOptionsRequired() ? `<button type="button" class="reset-progress privacy-settings">Privacy settings</button>` : ""}
      <button type="button" class="app-version">Version ${__APP_VERSION__}${TEST_BUILD ? " (test)" : ""}</button>
    </footer>`);

  // Tap a letter of the title: its tile flips over to the other color (just for fun)
  for (const tile of element.querySelectorAll<HTMLElement>(".title-tile")) {
    tile.addEventListener("click", () => {
      tile.classList.remove("flip-in", "flipping");
      void tile.offsetWidth; // restart the animation
      tile.classList.add("flipping");
      // the color changes halfway, when the tile is edge-on
      setTimeout(() => tile.classList.toggle("gold"), 200);
    });
  }

  // Settings: the sound, dark mode
  element.querySelector(".settings-button")!.addEventListener("click", openSettings);

  // Open a locked tier with coins
  for (const button of element.querySelectorAll<HTMLButtonElement>(".unlock-button")) {
    button.addEventListener("click", () => {
      const tier = TIERS.find((t) => t.id === Number(button.dataset.tier))!;
      if (!confirm(`Unlock ${tier.name} for ${UNLOCK_COST} coins?`)) return;
      if (buyTier(tier)) rerender();
    });
  }
  // A complete stage's bonus levels for sale (the strip under its card): the offer
  for (const strip of element.querySelectorAll<HTMLElement>(".bonus-strip")) {
    strip.addEventListener("click", () => {
      // (the lesson: a tap on the strip it points at buys at once, announceBonus)
      if (!bonusIntroDue()) offerBonus(findTier(Number(strip.dataset.bonus))!, rerender);
    });
  }

  // The reward of each stage just completed: once the screen is up (after the title's tiles
  // have flipped in), its coins burst out of the stage's card and fly into the pouch, one stage
  // after the other
  if (rewarded.length) {
    window.setTimeout(() => {
      if (!element.isConnected) return; // (the player already left)
      const pouch = element.querySelector<HTMLElement>(".coin-pill")!;
      const total = element.querySelector<HTMLElement>(".coin-total")!;
      let count = shownCoins;
      rewarded.forEach((tier, i) => {
        // (bonus levels: from their stage's card)
        const card = element.querySelector<HTMLElement>(`.tier-card[data-tier="${(tier.main ?? tier).id}"]`)!;
        window.setTimeout(() => flyCoins(card, pouch, rewardOf(tier), (amount) => {
          count += amount;
          total.textContent = String(count);
        }), i * 900);
      });
    }, 900);
  }

  // Free coins: first a popup with what a video gives (topUp.ts); the coins show when it is done
  element.querySelector(".ad-button")?.addEventListener("click", () => openAdOffer(rerender));

  // The coins: Top up (a video, coin packs; topUp.ts), where there is anything to top up with;
  // else (the web version) the coins are a link to the shop
  element.querySelector("button.coin-pill")?.addEventListener("click", () => openTopUp(rerender));
  // Where the law asks for it (Europe): the player can change their ad privacy choice (ads.ts)
  element.querySelector(".privacy-settings")?.addEventListener("click", () => void showPrivacyOptions());

  // The version: tapped 5 times in a row (within 2 seconds of each other), the debug screen
  let taps = 0;
  let lastTap = 0;
  element.querySelector(".app-version")!.addEventListener("click", () => {
    const now = Date.now();
    taps = now - lastTap < 2000 ? taps + 1 : 1;
    lastTap = now;
    if (taps >= 5) go("#/debug");
  });

  element.querySelector(".reset-progress")!.addEventListener("click", async () => {
    if (!confirm("Remove all your stars, coins, hints, solutions and Codex entries, and start over?\n\n" +
      "You get back all coins you bought or got from a promo code, including the ones you spent. " +
      "Coins from stages and ads are lost. The settings go back to their defaults.")) return;
    await resetProgress();
    // (the settings too: sound on, light mode)
    setSoundOn(true);
    setDarkMode(false);
    applySkin(activeLook()); // back to the start's look (Classic, the square)
    rerender();
  });

  // The gold button opens Across the Board
  element.querySelector(".leaderboard-button")!.addEventListener("click", () => showLeaderboard("overall"));
  // (the bonus stars: a tap opens their leaderboard)
  element.querySelector(".bonus-pill")?.addEventListener("click", () => showLeaderboard("bonus"));

  // Stages just mastered: each card turns from Complete to Mastered, one after the other, after the
  // stage rewards' coins
  let mastering = turning.length > 0; // (it scrolls to the cards and replaces them: a lesson waits for it)
  if (turning.length) {
    window.setTimeout(async () => {
      for (const tier of turning) {
        const li = element.querySelector<HTMLElement>(`.tier-card[data-tier="${tier.id}"]`)?.parentElement;
        if (!element.isConnected || !li) return;
        markMasteredShown(tier);
        await turnMastered(li, card(tier, false));
      }
      mastering = false;
    }, 1500 + rewarded.length * 900);
  }

  // The lesson due, if any (progress.ts, nextLesson): only that one, also when more are due; the next
  // one starts when the player is back here. After the stage rewards' coins have flown in.
  const lesson = nextLesson();
  const start = (begin: () => void, delay: number) => window.setTimeout(function tryStart() {
    if (!element.isConnected) return; // (the player already left)
    // (a stage still turning Mastered, or the player opened a popup meanwhile: after that)
    if (mastering || document.querySelector("dialog[open]")) window.setTimeout(tryStart, 500);
    else begin();
  }, delay);
  const coinsFly = rewarded.length * 900;
  // (the next stage, for the player to open)
  if (lesson === "tutorial" && tutorialScreen() === "home") start(() => introduceStage(element), rewarded.length ? 3000 : 900);
  if (lesson === "codex") start(announceCodex, 500 + coinsFly);
  if (lesson === "shop") start(announceShop, 1400 + coinsFly);
  if (lesson === "ranked") start(() => announceRanked(element), 1200 + coinsFly);
  // (first Beta's bonus levels bought, then the bonus stars' leaderboard opened)
  if (lesson === "bonus") {
    start(() => isTierOpen(bonusLessonTier()) ? showBonusStars(element) : announceBonus(element, rerender), 1400 + coinsFly);
  }
  if (lesson === "final") start(() => revealFinal(element, () => {
    // ("Not yet": the player stays here, and Digamma's red and black fade in)
    curseShown = true;
    element.classList.add("digamma-lock", "curse-in");
    applySkin(activeLook()); // (the tiles cursed too)
  }), 1500 + coinsFly + (rewarded.length ? 1200 : 0));

  // (the devil beaten: its look is the player's; after all lessons, before the mastery popup)
  if (!lesson && devilLookDue()) start(announceDevilLook, 1400 + coinsFly);
  // (every bonus star: after all lessons)
  else if (!lesson && masteryDue()) start(() => void announceMastery(element), 1400 + coinsFly);
  // (stage Zeta completed: an honest review, once; after all lessons, never with the mastery popup)
  else if (!lesson) void reviewDue().then((due) => due && start(askForReview, 1600 + coinsFly));

  // The world's #1, on the Ranked card (the last one known shows at once; offline it stays)
  const topPlayer = element.querySelector<HTMLElement>(".top-player")!;
  fetchTopPlayer().then((name) => {
    if (!element.isConnected) return;
    topPlayer.hidden = !name;
    topPlayer.querySelector(".top-name")!.textContent = name ?? "";
  }, () => {});
  runAllRimLights(element);
  return element;
}

// The game mastered (progress.ts, masteryDue), once: the title's tiles turn over one after the
// other, in the Mastered blue, spelling WELL DONE!; the Mastered color for sale (progress.ts,
// isSkinForSale); the Ranked card, the trophy and Digamma's card pop into Mastered; then a popup
async function announceMastery(element: HTMLElement) {
  markMasteryShown();
  const tiles = [...element.querySelectorAll<HTMLElement>(".title-tile")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  [..."WELLDONE!"].forEach((letter, i) => window.setTimeout(() => {
    const tile = tiles[i];
    tile.classList.remove("flip-in", "flipping");
    void tile.offsetWidth; // (restart the animation)
    tile.classList.add("flipping");
    sound.flip();
    // (the letter and the color change halfway, when the tile is edge-on)
    window.setTimeout(() => {
      tile.textContent = letter;
      tile.classList.add("mastered-tile");
    }, 200);
  }, reduced ? 0 : i * 140));
  await new Promise((done) => window.setTimeout(done, reduced ? 300 : 9 * 140 + 500));
  if (!element.isConnected) return;
  applySkin(activeLook());
  element.classList.add("mastered-home", "mastering");
  const card = element.querySelector<HTMLElement>(".final-card");
  if (card) card.outerHTML = finalCardMastered();
  sound.fanfare(0);
  await new Promise((done) => window.setTimeout(done, reduced ? 0 : 900));
  void sendGames(); // (the new number of bonus stars, so the name gets its look)
  const dialog = popup("reward-dialog", "<h2>You mastered Flip Tiles!</h2>", `
    <p class="hint-dialog-text">You collected all ${ALL_BONUS_STARS} bonus stars. To honor this insane
      achievement, the leaderboard now acknowledges that you are a <span class="god-glow">Flip God</span>!</p>
    <p class="hint-dialog-text">Additionally, the prestigious <b>Mastered</b> look is now available for
      purchase in the shop <span style="white-space: nowrap">(${coin()} ${PICK_COST})</span>.</p>
    <div class="dialog-buttons"><button type="button" class="not-now">Later</button>
      <button type="button" class="primary to-shop">To the shop</button></div>`);
  dialog.querySelector(".not-now")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".to-shop")!.addEventListener("click", () => {
    dialog.close();
    go("#/shop");
  });
}

// The devil beaten (progress.ts, devilLookDue): its looks are the player's, in the shop; and with
// it every star of the stages and of Digamma: a Flip Hero (progress.ts, isHero), the name gold on
// the leaderboards and the Completed color for sale. A popup, once, the next time on the home screen.
function announceDevilLook() {
  markDevilLookShown();
  void sendGames(); // (the name's gold look)
  const dialog = popup("reward-dialog", "<h2>The end of Digamma!?</h2>", `
    <p class="hint-dialog-text">You did it, you defeated Digamma! As a prize, you unlocked the
      <b>Digamma</b> and <b>Cursed</b> looks. Put them on in the shop.</p>
    <p class="hint-dialog-text">You also collected every star in the game, congratulations! On the
      leaderboards, your name now appears with a <span class="hero-glow">golden glow</span>. In addition, you can
      now buy the <b>Completed</b> color in the shop <span style="white-space: nowrap">(${coin()} ${PICK_COST})</span>.</p>
    <div class="dialog-buttons"><button type="button" class="not-now">Later</button>
      <button type="button" class="primary to-shop">To the shop</button></div>`);
  dialog.querySelector(".not-now")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".to-shop")!.addEventListener("click", () => {
    dialog.close();
    go("#/shop");
  });
}

// Stage Zeta completed (review.ts, reviewDue): an honest review in the store? Asked once, with no
// reward (the stores forbid one).
function askForReview() {
  markReviewAsked();
  const dialog = popup("reward-dialog", "<h2>Enjoying Flip Tiles?</h2>", `
    <p class="hint-dialog-text">You completed stage ${TIERS[5].name}! If you have a moment, please leave an honest
      review. It helps other players find the game, and tells me what to improve.</p>
    <div class="dialog-buttons"><button type="button" class="not-now">Not now</button>
      <button type="button" class="primary write-review">Write a review</button></div>`);
  dialog.querySelector(".not-now")!.addEventListener("click", () => dialog.close());
  dialog.querySelector(".write-review")!.addEventListener("click", () => {
    dialog.close();
    openStorePage();
  });
}

// The start of the ranked lesson (progress.ts, rankedLessonDue): a popup that ranked is open, then
// its card is the only thing to tap. The rest is in the lobby (ranked/lesson.ts, lobbyLesson).
function announceRanked(home: HTMLElement) {
  window.scrollTo(0, 0); // (the Ranked card is at the top: all of it in view)
  openLessonPopup(".ranked-entry", "Ranked is open!", `
    <p class="hint-dialog-text">Race the clock on fresh puzzles and climb the leaderboards against
      players from all over the world.</p>`, "Continue",
  () => pointAt(home.querySelector<HTMLElement>(".ranked-entry")!, "Open Ranked", "Tap it to see how it works.", () => {}), false);
  document.querySelector(".lesson-news")!.classList.add("lowered"); // (the card above it in view)
}

// The tutorial between two stages (progress.ts, tutorialScreen): popups about the stage just unlocked,
// then its card is the only thing to tap. Beta: what a stage is. Gamma: first the coins that
// completing Beta gave, and the shop, where they are spent; back from there, the stage.
function introduceStage(home: HTMLElement) {
  const stage = findTier(tutorialStep()!.tier)!;
  const selector = `.tier-card[data-tier="${stage.id}"]`;
  const open = () => pointAt(home.querySelector<HTMLElement>(selector)!, `Open ${stage.name}`,
    "Tap it to see its puzzles.", openTutorialStage);
  // (the card in the middle of the screen, the popup at the bottom, so both are seen)
  const unlocked = (text: string, then: () => void) => {
    home.querySelector(selector)!.scrollIntoView({ block: "center" });
    openLessonPopup(selector, "You unlocked the next stage!",
      `<p class="hint-dialog-text">${text}</p>`, "Continue", then, true);
  };
  // (Gamma 1 done: the last step, a hint on Alpha 2)
  if (hintLessonDue()) {
    home.querySelector(selector)!.scrollIntoView({ block: "center" });
    openLessonPopup(selector, "That's the game!", `<p class="hint-dialog-text">Just one more thing: some puzzles may
      give you a hard time!</p>`, "Show me", open, true);
    return;
  }
  if (stage === TIERS[1]) {
    unlocked(`A stage contains puzzles of a shared difficulty. Every next stage is
      harder than the one before it.`, open);
    return;
  }
  if (shopLessonStep()) {
    lessonPopup(".coin-pill", "Stage complete!",
      `<p class="hint-dialog-text">Completing a stage awards ${rewardOf(TIERS[1])} coins!</p>`, "Continue", announceShop);
    return;
  }
  unlocked(`${stage.name} is open now, with more challenging puzzles than ${TIERS[1].name}.`, open);
}

// A popup of the lessons (the tutorial's stages, ranked open, the shop, bonus levels): only its button closes it (no ×,
// no tap next to it, no Escape or back button), and the page under it can't scroll; the screen
// grayed out around what it is about (`target`), which pulses. Its button may do more (`then`)
// than close it. `top`: the page first scrolled (smoothly, so the player sees where it goes) so
// that this is at the top of the screen, then the popup, in the middle.
function lessonPopup(target: string, heading: string, body: string, button: string, then?: () => void, top?: string) {
  const anchor = top ? document.querySelector<HTMLElement>(top) : null;
  if (anchor) {
    const y = anchor.getBoundingClientRect().top + window.scrollY - 12;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
    // (the popup once there: time for the scroll, and no taps meanwhile)
    document.documentElement.classList.add("revealing");
    window.setTimeout(() => {
      // (the player left meanwhile: it comes back with the home screen)
      if (anchor.isConnected) openLessonPopup(target, heading, body, button, then, false);
      else document.documentElement.classList.remove("revealing");
    }, smooth ? 900 : 0);
    return;
  }
  openLessonPopup(target, heading, body, button, then, false);
}

function openLessonPopup(target: string, heading: string, body: string, button: string, then: (() => void) | undefined, low: boolean) {
  const anchor = low;
  const dialog = popup(`entry-new-dialog lesson-news${anchor ? " low" : ""}`, `<h2>${heading}</h2>`, `${body}
    <div class="dialog-buttons"><button type="button" class="primary got-it">${button}</button></div>`);
  document.documentElement.classList.add("revealing"); // (no scrolling: final-reveal.css)
  let pressed = false;
  dialog.querySelector(".got-it")!.addEventListener("click", () => {
    pressed = true;
    dialog.close();
  });
  onlyButtonsClose(dialog);
  const card = document.querySelector<HTMLElement>(target);
  if (!anchor) card?.scrollIntoView({ block: "nearest" });
  card?.classList.add("codex-spotlight");
  dialog.classList.toggle("spotlit", card !== null);
  dialog.addEventListener("close", () => {
    card?.classList.remove("codex-spotlight");
    document.documentElement.classList.remove("revealing");
    // (after the cleaning up: what comes next may spotlight the same card)
    if (pressed) then?.();
  });
}

// The Codex lesson's start (progress.ts, codexLessonDue): its only button goes to the Codex
function announceCodex() {
  lessonPopup(".codex-button", "You unlocked the Codex!", `
    <p class="hint-dialog-text">The Codex is a guide that records the solutions to common patterns.
      It serves as a cheat sheet when solving puzzles.</p>`, "Take me there", () => go("#/codex"));
}

// The shop lesson's start (progress.ts, shopLessonStep): Beta's coins just came in; its only
// button goes to the shop
function announceShop() {
  lessonPopup(".shop-button", "Time to go shopping!", `
    <p class="hint-dialog-text">Spend your coins in the shop on new colors and tile styles, to give
      the game your own look.</p>`, "To the shop", () => go("#/shop"));
}

// Bonus levels, once Kappa is cleared (progress.ts, bonusIntroDue), in two steps:
//   1. Beta's card at the top of the screen, its bonus strip spotlit, with a popup that says
//      what bonus levels are; then a tip points at the strip, the only thing to tap: that buys
//      them (the coins made up if short), and the home screen is drawn again, now with the
//      bonus stars' count at the top (0);
//   2. that count spotlit (showBonusStars), and only it can be tapped: it opens their leaderboard,
//      and the lesson is done.
function announceBonus(home: HTMLElement, rerender: () => void) {
  const bonus = bonusLessonTier();
  const strip = `.bonus-strip[data-bonus="${bonus.id}"]`;
  lessonPopup(strip, "Bonus levels!", `
    <p class="hint-dialog-text">Every completed stage now has bonus levels: additional puzzles that
      award bonus stars.</p>`, "Got it",
  () => pointAt(home.querySelector<HTMLElement>(strip)!, `Unlock ${bonus.main!.name}'s bonus levels now.`, "", () => {
    coverLessonCost(bonusCostOf(bonus));
    if (buyBonus(bonus)) rerender();
  }), `.tier-card[data-tier="${bonus.main!.id}"]`);
}

// Step 2: the bonus stars' count, the only thing to tap: their leaderboard opens (the count's own
// link) and the lesson is done
function showBonusStars(home: HTMLElement) {
  const pill = home.querySelector<HTMLElement>(".bonus-pill");
  if (!pill) return;
  pointAt(pill, "Your bonus stars", `Stars from bonus levels are counted apart, in blue, and have a
    leaderboard of their own. Tap them to see it.`, markBonusIntroduced);
}

// A reward on its way: "+50" (or what it is) rises from the card, and its coins burst out of the card's
// middle in all directions, hang a moment, then fly into the pouch one after the other. Each
// coin that lands adds its share to the count (`add`), and the pouch bumps. Without motion (the
// player asked for less), the coins are just added.
const FLYING_COINS = 10;

function flyCoins(card: HTMLElement, pouch: HTMLElement, reward: number, add: (amount: number) => void) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    add(reward);
    return;
  }
  const from = card.getBoundingClientRect();
  const icon = (pouch.querySelector(".coin") ?? pouch).getBoundingClientRect();
  // (a card below the screen's edge: the coins come up from the bottom of the screen)
  const start = { x: from.left + from.width / 2, y: Math.min(from.top + from.height / 2, window.innerHeight - 60) };
  const end = { x: icon.left + icon.width / 2, y: icon.top + icon.height / 2 };

  const plus = document.createElement("div");
  plus.className = "reward-plus";
  plus.innerHTML = `+${reward} ${coin()}`;
  plus.style.left = `${start.x}px`;
  plus.style.top = `${Math.min(from.top, window.innerHeight - 100)}px`;
  document.body.append(plus);
  plus.addEventListener("animationend", () => plus.remove());
  card.classList.remove("paying");
  void card.offsetWidth;
  card.classList.add("paying");

  let landed = 0;
  let paid = 0;
  for (let i = 0; i < FLYING_COINS; i++) {
    const flyer = document.createElement("div");
    flyer.className = "flying-coin";
    flyer.innerHTML = coin();
    flyer.style.left = `${start.x}px`;
    flyer.style.top = `${start.y}px`;
    document.body.append(flyer);
    // Out in a random direction, 50 to 90 px, then to the pouch
    const angle = (i / FLYING_COINS) * 2 * Math.PI + Math.random() * 0.5;
    const reach = 50 + Math.random() * 40;
    const out = { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach * 0.8 };
    const to = { x: end.x - start.x, y: end.y - start.y };
    const spin = Math.random() < 0.5 ? -1 : 1;
    const flight = flyer.animate([
      { transform: "translate(-50%, -50%) scale(0.3)", opacity: 0, easing: "cubic-bezier(0.15, 0.8, 0.3, 1)" },
      { transform: `translate(calc(${out.x}px - 50%), calc(${out.y}px - 50%)) scale(1.15) rotate(${spin * 90}deg)`,
        opacity: 1, offset: 0.35 },
      { transform: `translate(calc(${out.x}px - 50%), calc(${out.y + 6}px - 50%)) scale(1.1) rotate(${spin * 110}deg)`,
        opacity: 1, offset: 0.5, easing: "cubic-bezier(0.55, 0, 0.85, 0.4)" },
      { transform: `translate(calc(${to.x}px - 50%), calc(${to.y}px - 50%)) scale(0.6) rotate(${spin * 360}deg)`,
        opacity: 1 },
    ], { duration: 1300, delay: i * 55, fill: "both" });
    flight.onfinish = () => {
      flyer.remove();
      landed++;
      // Its share of the reward (the last one rounds it off)
      const share = landed === FLYING_COINS ? reward - paid : Math.round(reward / FLYING_COINS);
      paid += share;
      add(share);
      sound.coin();
      pouch.classList.remove("bump");
      void pouch.offsetWidth;
      pouch.classList.add("bump");
    };
  }
}
