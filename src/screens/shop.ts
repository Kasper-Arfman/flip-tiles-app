// The shop: spend coins. At the top, the player's look as it is now (a small board in their skin
// and shape, with the names), and beside it Top up (more coins: a free video, coin packs; the
// popup is topUp.ts); below it, tabs, one thing at a time:
//   - Colors (in the code: skins): the tiles' two colors
//   - Shapes: the outline of every tile (a heart, a paw, a flower, ...)
//   - Extras: Unlock all (every stage, group of levels, skin and shape at once)
// Skins and shapes go together in any combination. Each tab of them starts with its mystery box
// (a random one the player doesn't have yet; gone once there is none left), then the collection,
// a card each with a small board: a skin's card shows it in the shape in use, a shape's card in
// the skin in use, so the player sees the combination they would get. One owned can be put on at
// any time; one not owned yet shows its look and name too, with Unlock (PICK_COST coins: that one,
// put on at once; a mystery box is cheaper, but random). The Extras tab is gone once there is
// nothing left in it.
import {
  BOX_BUNDLE, PICK_COST, SKIN_COST, UNLOCK_ALL_COST, activeLook, activeShape, activeSkin, advanceShopLesson, buyMysteryShapes,
  buyMysterySkins, buyShape, buySkin, buyUnlockAll, coins, coverLessonBox, ownsAll, ownsShape, ownsSkin, shapesLeft, shopLessonStep,
  curseActive, specialsShown, isShapeForSale, isSkinForSale, isShopFolded, setShopFolded, skinsLeft, tutorialScreen, useShape, useSkin,
} from "../progress";
import { SHAPES, SKINS, SKIN_GROUPS, SPECIAL_WON_BY, applySkin, cursedPreview, findShape, findSkin, skinStyle, type Shape, type Skin } from "../skins";
import { go } from "../nav";
import { onlyButtonsClose, popup } from "./codex";
import { canTopUp, openTopUp } from "./topUp";
import { LOCK, coin, screen, topbar } from "./ui";

// The board in every preview: a 3 x 3 checkerboard of tiles, in the skin's colors and the
// shape's outline (from the CSS variables of the card it is in)
const BOARD = `<div class="skin-preview" aria-hidden="true">${
  [...Array(9)].map((_, k) => `<span class="${k % 2 ? "zero" : "one"}"></span>`).join("")}</div>`;

// The mystery box: a gift box with a question mark
const BOX = `<svg class="mystery-box" viewBox="0 0 64 64" aria-hidden="true">
  <rect class="box-body" x="10" y="28" width="44" height="30" rx="4" />
  <rect class="box-ribbon" x="28" y="51" width="8" height="7.5" />
  <g class="box-lid">
    <rect class="box-body" x="6" y="18" width="52" height="12" rx="3" />
    <rect class="box-ribbon" x="28" y="18" width="8" height="8" />
    <path class="box-bow" d="M32 18c-6-10-16-8-14-2s14 2 14 2zM32 18c6-10 16-8 14-2s-14 2-14 2z" />
  </g>
  <text class="box-mark" x="32" y="48" text-anchor="middle">?</text>
</svg>`;

// An open padlock: Unlock all
const PADLOCK = `<svg class="unlock-all-icon" viewBox="0 0 64 64" aria-hidden="true">
  <path class="lock-shackle" d="M20 30V20a12 12 0 0 1 23.5-3.4" fill="none" />
  <rect class="lock-body" x="12" y="30" width="40" height="28" rx="6" />
  <circle class="lock-hole" cx="32" cy="42" r="4" /><rect class="lock-hole" x="30.5" y="43" width="3" height="8" rx="1.5" />
</svg>`;

// What the shop sells in boxes, the same way for both kinds
type Kind = "skin" | "shape";
type Tab = Kind | "extras";
interface Found { id: string; name: string }

const KINDS = {
  skin: {
    // (to players a skin is a "color": the tiles' two colors)
    noun: "color",
    title: "Mystery color",
    all: SKINS as Found[],
    owns: ownsSkin,
    forSale: isSkinForSale,
    inUse: () => activeSkin(),
    left: () => skinsLeft().length,
    buy: (count: number): Found[] => buyMysterySkins(count),
    unlock: buySkin,
    use: useSkin,
    // (a skin seen in the shape in use)
    style: (id: string) => skinStyle({ skin: id, shape: activeShape() }),
  },
  shape: {
    // (to players a shape is a "style")
    noun: "style",
    title: "Mystery style",
    all: SHAPES as Found[],
    owns: ownsShape,
    forSale: isShapeForSale,
    inUse: () => activeShape(),
    left: () => shapesLeft().length,
    buy: (count: number): Found[] => buyMysteryShapes(count),
    unlock: buyShape,
    use: useShape,
    // (a shape seen in the skin in use)
    style: (id: string) => skinStyle({ skin: activeSkin(), shape: id }),
  },
};

// The square beside Your look: Top up coins (the popup: topUp.ts), where there is anything to
// top up with (a video, or coin packs in the apps)
const TOP_UP = `<button type="button" class="top-up" aria-label="Top up coins">
    <span class="top-up-coin" aria-hidden="true">${coin()}<b>+</b></span>
    <span>Top up</span>
  </button>`;

// The tab on show: kept while the shop is drawn again (after buying or putting on), and when
// the player comes back to the shop
let tab: Tab = "skin";

export function shopScreen(rerender: () => void) {
  const hasExtras = !ownsAll();
  if (tab === "extras" && !hasExtras) tab = "skin";
  // The shop lesson (progress.ts, shopLessonStep): its tab, its box the only thing to tap, grayed
  // out around it, and no way back; its box always affordable
  const lesson = shopLessonStep();
  if (lesson) {
    tab = lesson;
    coverLessonBox();
  }

  // A card's name: Completed's in a finished stage's gold shine, Mastered's in a mastered player's
  // blue shine (shop.css, .name-shine)
  const title = (item: Skin | Shape) => item.special === "complete" || item.special === "master"
    ? `<span class="name-shine ${item.special === "complete" ? "gold" : "blue"}">${item.name}</span>` : item.name;

  // The curse on (progress.ts, curseActive): Cursed worn, with no way to take it off; every other
  // card under a splash of Digamma's black, "Cursed!" on it in its red, and nothing on it works
  const cursed = curseActive();
  // (three splashes, in turn, so that they don't all look stamped)
  const SPLASHES = [
    `<path d="M84.5 50.0C81.3 53.6 85.6 55.6 85.5 58.6C85.3 61.6 84.6 64.6 83.7 67.9C82.7 71.2 81.4 74.1 79.8 78.4C78.1 82.6 77.7 91.1 73.9 93.2C70.1 95.3 62.3 91.4 57.1 90.9C52.0 90.5 47.5 91.2 43.0 90.4C38.5 89.6 32.7 89.1 30.1 86.1C27.4 83.0 29.6 74.8 27.0 71.9C24.5 69.0 20.6 70.0 14.9 68.7C9.1 67.3 -4.5 67.1 -7.7 64.0C-10.9 60.9 -8.1 53.8 -4.4 50.0C-0.7 46.2 13.2 45.6 14.4 41.4C15.5 37.2 3.6 30.0 2.6 24.8C1.7 19.7 3.2 10.8 8.6 10.6C14.1 10.3 29.7 24.4 35.3 23.4C40.9 22.4 38.2 8.8 42.1 4.7C46.1 0.6 54.8 -3.8 58.9 -1.3C63.1 1.1 64.2 14.9 66.8 19.6C69.4 24.2 71.9 24.5 74.5 26.7C77.0 28.9 77.3 31.1 82.4 32.8C87.4 34.5 104.4 33.9 104.7 36.7C105.1 39.6 87.7 46.4 84.5 50.0Z"/><circle cx="0.1" cy="61.7" r="2.9"/><circle cx="71.5" cy="92.3" r="2.4"/><circle cx="-1.1" cy="35.4" r="3.5"/><circle cx="-2.1" cy="55.3" r="1.9"/><circle cx="76.4" cy="14.2" r="2.4"/>`,
    `<path d="M84.5 50.0C86.5 53.9 104.6 60.3 104.2 63.1C103.8 66.0 87.0 65.2 82.2 67.1C77.4 68.9 77.0 70.2 75.4 74.2C73.8 78.2 76.0 90.1 72.6 91.0C69.3 91.8 59.8 80.7 55.1 79.3C50.4 77.9 48.6 81.3 44.3 82.6C40.0 84.0 32.9 88.5 29.3 87.4C25.8 86.2 25.1 79.0 23.0 75.8C20.9 72.5 18.0 70.6 16.7 67.7C15.3 64.8 18.1 61.5 14.8 58.5C11.5 55.6 -2.7 53.0 -3.2 50.0C-3.7 47.0 7.8 43.3 11.8 40.7C15.8 38.2 19.2 37.4 20.9 34.5C22.6 31.6 19.7 25.2 22.1 23.4C24.5 21.5 31.7 24.9 35.3 23.4C38.9 21.9 40.0 18.4 43.8 14.6C47.7 10.8 54.6 0.1 58.6 0.7C62.5 1.4 62.8 16.1 67.4 18.5C72.1 20.9 83.2 13.3 86.4 15.3C89.5 17.4 85.4 26.6 86.4 30.7C87.3 34.8 92.2 36.6 91.9 39.8C91.6 43.0 82.5 46.1 84.5 50.0Z"/><circle cx="6.3" cy="68.1" r="2.7"/><circle cx="103.0" cy="57.2" r="3.2"/><circle cx="18.4" cy="88.3" r="1.2"/><circle cx="23.1" cy="8.3" r="2.5"/><circle cx="28.5" cy="9.3" r="3.2"/>`,
    `<path d="M84.5 50.0C81.8 54.0 91.5 57.1 91.2 60.0C90.8 62.9 85.2 65.0 82.5 67.3C79.8 69.5 76.6 70.1 74.8 73.6C72.9 77.2 74.5 86.6 71.4 88.7C68.3 90.8 60.8 87.3 56.3 86.2C51.8 85.2 48.8 82.2 44.4 82.4C39.9 82.5 35.4 85.9 29.5 87.1C23.6 88.2 10.4 92.8 8.8 89.3C7.3 85.7 19.8 70.7 20.4 65.7C20.9 60.7 14.0 61.8 12.1 59.2C10.3 56.6 8.7 52.9 9.4 50.0C10.1 47.1 17.2 45.9 16.3 41.8C15.5 37.8 2.8 28.3 4.2 25.7C5.7 23.1 20.2 27.2 25.1 26.3C30.0 25.4 30.6 22.4 33.7 20.5C36.8 18.6 39.8 17.3 43.9 14.7C47.9 12.2 53.8 4.7 57.8 5.1C61.8 5.6 63.2 15.8 68.0 17.5C72.8 19.2 83.7 12.9 86.4 15.3C89.1 17.7 80.6 28.4 84.1 31.9C87.6 35.4 107.1 33.1 107.1 36.1C107.2 39.2 87.2 46.0 84.5 50.0Z"/><circle cx="92.6" cy="20.4" r="2.2"/><circle cx="72.2" cy="12.9" r="1.3"/><circle cx="15.1" cy="84.7" r="1.8"/><circle cx="13.5" cy="14.5" r="1.8"/><circle cx="13.1" cy="21.6" r="2.9"/>`,
  ];
  let splashes = 0;
  const splat = () => `<span class="curse-splat" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><g transform="translate(50 50) scale(0.8) translate(-50 -50)">${
    SPLASHES[splashes++ % SPLASHES.length]}</g></svg><b>You are cursed</b></span>`;

  const card = (kind: Kind, item: Skin | Shape) => {
    const k = KINDS[kind];
    // (Cursed: nine colors, or nine shapes, in place of its own)
    // (and the other Cursed on too: the same nine, each tile its own color and shape)
    const other = kind === "skin" ? activeShape() : activeSkin();
    const PREVIEW = item.cursed ? cursedPreview(kind, (kind === "skin" ? findShape(other).cursed : findSkin(other).cursed) === true) : BOARD;
    // (a special one, not won yet: unknown, a question mark for its look and name, and what wins
    // it; the Completed color is bought, once Digamma is beaten: progress.ts, isSkinForSale)
    if (!k.owns(item.id) && !k.forSale(item.id)) {
      const wonBy = kind === "skin" && item.special === "complete" ? "Beat Digamma" : SPECIAL_WON_BY[item.special!];
      return `<li class="skin-card unknown" aria-label="A special ${k.noun}, not won yet: ${wonBy}">
          ${BOARD}
          <span class="skin-name">?</span>
          <span class="skin-tag">${wonBy}</span>
        </li>`;
    }
    if (cursed && !item.cursed) {
      return `<li class="skin-card curse-covered" style="${k.style(item.id)}" aria-label="${item.name}: you are cursed">
          ${PREVIEW}
          <span class="skin-name">${title(item)}</span>
          ${splat()}
        </li>`;
    }
    if (!k.owns(item.id)) {
      return `<li class="skin-card not-owned" style="${k.style(item.id)}">
          ${PREVIEW}
          <span class="skin-name">${LOCK}${title(item)}</span>
          <button type="button" class="skin-action unlock" data-kind="${kind}" data-unlock="${item.id}"
            aria-label="Unlock ${item.name} for ${PICK_COST} coins"${coins() < PICK_COST ? " disabled" : ""}>Unlock <span class="dot">·</span> ${coin()} ${PICK_COST}</button>
        </li>`;
    }
    const inUse = k.inUse() === item.id;
    // (the curse on: Cursed, forced on, says so, without its name)
    const forced = cursed && item.cursed;
    const button = inUse
      ? `<button type="button" class="skin-action in-use" disabled>✓ ${forced ? "Cursed" : "In use"}</button>`
      : `<button type="button" class="skin-action" data-kind="${kind}" data-use="${item.id}">Use</button>`;
    // (the card sets the look's variables on itself, so its preview board shows them)
    // (a shape with a rim: its preview's tiles in it too, styles/skin.css)
    const shapeRim = kind === "shape" ? (item as Shape).rim : undefined;
    const rim = shapeRim ? ` skin-rim${shapeRim === "gold" ? " rim-gold" : ""}` : "";
    return `<li class="skin-card${inUse ? " in-use" : ""}${rim}" style="${k.style(item.id)}">
      ${PREVIEW}
      ${forced ? "" : `<span class="skin-name">${title(item)}</span>`}
      ${button}
    </li>`;
  };

  // A mystery box: none once there is nothing left to find. Open one, or several at once: as many
  // as the coins pay for, up to BOX_BUNDLE (and the number left to find); with coins for fewer
  // than 2, Open 10, grayed out.
  const box = (kind: Kind) => {
    const k = KINDS[kind];
    const left = k.left();
    if (!left) return "";
    const most = Math.min(BOX_BUNDLE, left);
    const several = Math.min(most, Math.floor(coins() / SKIN_COST));
    const count = several >= 2 ? several : most;
    if (lesson === kind) {
      return `<section class="mystery-card lesson-box">
        <div class="mystery-side">${BOX}<p class="mystery-left">${left} left</p></div>
        <div class="mystery-text">
          <h2>${k.title}</h2>
          <p class="lesson-text">${kind === "skin"
            ? "Open a mystery box: a new color for your tiles, at random."
            : "Now a mystery style: a new look for your tiles."}</p>
          <div class="box-buttons">
            <button type="button" class="primary open-box open-one" data-kind="${kind}" data-count="1">
              <span>Open</span><small>${coin()} ${SKIN_COST}</small></button>
          </div>
        </div>
      </section>`;
    }
    return `<section class="mystery-card">
        <div class="mystery-side">${BOX}<p class="mystery-left">${left} left</p></div>
        <div class="mystery-text">
          <h2>${k.title}</h2>
          <div class="box-buttons">
            <button type="button" class="open-box open-one" data-kind="${kind}" data-count="1"
              ${coins() < SKIN_COST ? "disabled" : ""}><span>Open</span><small>${coin()} ${SKIN_COST}</small></button>
            ${count >= 2 ? `<button type="button" class="primary open-box" data-kind="${kind}" data-count="${count}"
              ${several < 2 ? "disabled" : ""}><span>Open ${count}</span><small>${coin()} ${count * SKIN_COST}</small></button>` : ""}
          </div>
        </div>
      </section>`;
  };

  // The specials: none to be seen before Digamma has risen (progress.ts, specialsShown), but the
  // ones already the player's; then all of them, the ones not won yet unknown
  const shown = <T extends Skin | Shape>(kind: Kind, list: T[]) =>
    list.filter((i) => !i.special || specialsShown() || KINDS[kind].owns(i.id));
  const owned = (kind: Kind) => KINDS[kind].all.filter((i) => KINDS[kind].owns(i.id)).length;

  // A section: its title, tapped to fold it shut or open it again (a small triangle: down open,
  // right shut; remembered, progress.ts), and its cards
  const section = (id: string, title: string, cards: string) => {
    const folded = isShopFolded(id);
    return `<h2 class="shop-section"><button type="button" class="section-toggle" data-section="${id}"
        aria-expanded="${!folded}"><span class="caret" aria-hidden="true"></span>${title}</button></h2>
      <ul class="skin-grid"${folded ? " hidden" : ""}>${cards}</ul>`;
  };

  // The content of each tab
  const panels: Record<Tab, () => string> = {
    // (Special first, when there is anything in it to see; cursed: no mystery boxes, but the shop
    // lesson's, for a player from before the lessons who is cursed already)
    skin: () => (cursed && !lesson ? "" : box("skin")) + [...SKIN_GROUPS].sort((a, b) => Number(b.group === "special") - Number(a.group === "special"))
      .map(({ group, title }) => {
        const cards = shown("skin", SKINS.filter((s) => s.group === group));
        return cards.length ? section(`skin-${group}`, title.replace(/^Colors: (.)/, (_, c: string) => c.toUpperCase()),
          cards.map((s) => card("skin", s)).join("")) : "";
      }).join(""),
    shape: () => {
      const specials = shown("shape", SHAPES.filter((s) => s.special));
      const special = specials.length ? section("shape-special", "Special", specials.map((s) => card("shape", s)).join("")) : "";
      // (the rest in two: the shapes in the tile's one color, and those with a detail in the other)
      const regular = SHAPES.filter((s) => !s.special);
      const single = section("shape-single", "Single-color", regular.filter((s) => !s.detail).map((s) => card("shape", s)).join(""));
      const dual = section("shape-dual", "Dual-color", regular.filter((s) => s.detail).map((s) => card("shape", s)).join(""));
      return (cursed && !lesson ? "" : box("shape")) + special + single + dual;
    },
    extras: () => `<section class="mystery-card unlock-all-card">
        ${PADLOCK}
        <div class="mystery-text">
          <h2>Unlock all</h2>
          <p>Every stage and level, every color and every style, right away.</p>
          <button type="button" class="primary buy-all" ${coins() < UNLOCK_ALL_COST ? "disabled" : ""}>
            Unlock · ${coin()} ${UNLOCK_ALL_COST}</button>
        </div>
      </section>`,
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "skin", label: `Colors <small>${owned("skin")}/${shown("skin", SKINS).length}</small>` },
    { id: "shape", label: `Styles <small>${owned("shape")}/${shown("shape", SHAPES).length}</small>` },
    // ...(hasExtras ? [{ id: "extras" as Tab, label: "Extras" }] : []),
  ];

  const look = activeLook();
  const element = screen(`shop-screen${lesson ? " shop-lesson" : ""}`, `
    <div class="shop-pinned">
    ${topbar("Shop", lesson ? undefined : "#/", `${coin()} ${coins()}`)}
    <div class="shop-head">
      <section class="my-look" style="${skinStyle(look)}">
        ${BOARD}
        <div class="my-look-text">
          <small>Your look</small>
          <strong>${findSkin(look.skin).name}</strong>
          <span>${findShape(look.shape).name} tiles</span>
        </div>
      </section>
      ${canTopUp() ? TOP_UP : ""}
    </div>
    <div class="shop-tabs" role="tablist">
      ${tabs.map((t) => `<button type="button" role="tab" class="shop-tab" data-tab="${t.id}"
        aria-selected="${t.id === tab}">${t.label}</button>`).join("")}
    </div>
    </div>
    <div class="shop-panel" role="tabpanel">${panels[tab]()}</div>`);

  element.addEventListener("click", (e) => {
    const target = e.target as Element;
    // (the lesson: only its box opens)
    if (lesson) {
      const open = target.closest<HTMLElement>(".lesson-box .open-box");
      if (!open) return;
      const found = KINDS[lesson].buy(1);
      if (!found.length) return;
      advanceShopLesson();
      openBox(lesson, found, rerender, lesson === "skin" ? "use" : "keep");
      return;
    }
    // (a section's title: folded shut, or open again, on the spot)
    const toggle = target.closest<HTMLElement>(".section-toggle");
    if (toggle) {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      toggle.closest(".shop-section")!.nextElementSibling!.toggleAttribute("hidden", !open);
      setShopFolded(toggle.dataset.section!, !open);
      return;
    }
    const tabButton = target.closest<HTMLElement>(".shop-tab");
    if (tabButton) {
      tab = tabButton.dataset.tab as Tab;
      rerender();
      return;
    }
    if (target.closest(".top-up")) {
      // (coins that came in show in the top bar: the shop is drawn again under the popup)
      openTopUp(rerender);
      return;
    }
    if (target.closest(".buy-all")) {
      if (!confirm(`Unlock every stage, level, color and style for ${UNLOCK_ALL_COST} coins?`)) return;
      if (buyUnlockAll()) rerender();
      return;
    }
    const open = target.closest<HTMLElement>(".open-box");
    if (open) {
      const kind = open.dataset.kind as Kind;
      const found = KINDS[kind].buy(Number(open.dataset.count));
      if (found.length) openBox(kind, found, rerender);
      return;
    }
    const unlock = target.closest<HTMLButtonElement>("button[data-unlock]");
    if (unlock) {
      const k = KINDS[unlock.dataset.kind as Kind];
      const name = k.all.find((i) => i.id === unlock.dataset.unlock)!.name;
      if (!confirm(`Unlock the ${k.noun} ${name} for ${PICK_COST} coins?`)) return;
      if (k.unlock(unlock.dataset.unlock!)) {
        k.use(unlock.dataset.unlock!);
        applySkin(activeLook());
      }
      rerender();
      return;
    }
    const button = target.closest<HTMLButtonElement>("button[data-use]");
    if (!button) return;
    KINDS[button.dataset.kind as Kind].use(button.dataset.use!);
    applySkin(activeLook());
    rerender();
  });
  return element;
}

// The box being opened, in a popup: it shakes, its lid pops off, and what was in it comes out:
// a skin in the shape in use, a shape in the skin in use. They are already the player's.
//   - One: its preview board flips in, with its name; Use it puts it on.
//   - Several (Open 2 to Open 10): the box opens once, then it goes, and they all come out:
//     the box goes, and they come out one after the other, in a grid, each with its name;
//     tapping one picks it, Use it puts the picked one on.
// Without motion (the player asked for less), they are shown right away.
// In the shop lesson (lesson): "use" only Use it closes it (a new color, put on); "keep" only
// Later (a new shape, kept for later); then the lesson goes on (and ends after the shape).
function openBox(kind: Kind, found: Found[], rerender: () => void, lesson?: "use" | "keep") {
  const k = KINDS[kind];
  const many = found.length > 1;
  const dialog = document.createElement("dialog");
  dialog.className = `app-dialog box-dialog${many ? " many" : ""}`;
  const haul = found.map((f, i) => `<button type="button" class="haul-item" data-id="${f.id}"
      style="${k.style(f.id)}; --i: ${i}" aria-pressed="false">${BOARD}<span>${f.name}</span></button>`).join("");
  dialog.innerHTML = `<div class="dialog-box">
    <div class="box-stage">
      ${BOX}
      ${many ? "" : `<div class="box-prize" style="${k.style(found[0].id)}">${BOARD}</div>`}
    </div>
    ${many ? `<div class="box-haul">${haul}</div>` : ""}
    <p class="box-result" aria-live="polite"></p>
    <div class="box-actions">
      <button type="button" class="later">${many ? "Done" : "Later"}</button>
      <button type="button" class="primary use-now"${many ? " disabled" : ""}>Use it</button>
    </div>
  </div>`;
  document.body.append(dialog);

  const stage = dialog.querySelector<HTMLElement>(".box-stage")!;
  const result = dialog.querySelector<HTMLElement>(".box-result")!;
  const useNow = dialog.querySelector<HTMLButtonElement>(".use-now")!;
  const reveal = () => {
    stage.classList.add("opened");
    result.innerHTML = many
      ? `${found.length} new ${k.noun}s! <small>Tap one to put it on.</small>`
      : `New ${k.noun}: <strong>${found[0].name}</strong>`;
    dialog.classList.add("revealed");
  };
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    reveal();
  } else {
    stage.classList.add("shaking");
    stage.addEventListener("animationend", reveal, { once: true });
  }

  // (one of several picked to put on)
  let picked: string | null = many ? null : found[0].id;
  for (const item of dialog.querySelectorAll<HTMLButtonElement>(".haul-item")) {
    item.addEventListener("click", () => {
      picked = item.dataset.id!;
      dialog.querySelectorAll(".haul-item").forEach((i) => i.setAttribute("aria-pressed", String(i === item)));
      useNow.disabled = false;
    });
  }

  let use = false;
  useNow.addEventListener("click", () => {
    use = true;
    dialog.close();
  });
  dialog.querySelector(".later")!.addEventListener("click", () => dialog.close());
  if (lesson) {
    dialog.classList.add("lesson"); // (that button pulses once the box is open: codex.css)
    // (one way out: Use it, or Later; nothing else closes it)
    dialog.querySelector<HTMLButtonElement>(lesson === "use" ? ".later" : ".use-now")!.disabled = true;
    dialog.addEventListener("cancel", (e) => e.preventDefault());
  }
  const close = () => dialog.close();
  window.addEventListener("hashchange", close, { once: true });
  dialog.addEventListener("close", () => {
    window.removeEventListener("hashchange", close);
    dialog.remove();
    if (use && picked) {
      k.use(picked);
      applySkin(activeLook());
    }
    if (lesson) {
      if (!shopLessonStep()) {
        const done = popup("entry-new-dialog shop-lesson-done", `<h2>That's the shop!</h2>`, `
          <p class="hint-dialog-text">Come back any time for more colors and styles. Everything you
            find stays yours, to put on whenever you like.</p>
          <div class="dialog-buttons"><button type="button" class="primary got-it">Continue</button></div>`);
        onlyButtonsClose(done);
        // (in the tutorial: home, where the next stage is)
        done.querySelector(".got-it")!.addEventListener("click", () => {
          done.close();
          if (tutorialScreen() === "home") go("#/", true);
        });
      }
    }
    if (location.hash.startsWith("#/shop")) rerender(); // (the coins and the collection changed)
  });
  dialog.showModal();
}
