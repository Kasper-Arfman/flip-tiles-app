// The color lab (index.html beside it; npm run colors, or /src/dev/colors/ on the dev server): pick a skin's two
// colors and see them live, with the game's own code and styles, where players see them:
//
//   - a 5 x 5 board in light mode (on the light page) and in dark mode (as a level in dark mode)
//   - the shop's 3 x 3 preview
//   - the home screen (the app itself, in a frame, given the same colors)
//
// Start from a skin (the list), then change either color. Save keeps the two colors under a name (a
// new one: not a skin's, nor one saved before), in this browser; they come back in the list. The contrast numbers are the ones of
// tests/unit/skins.test.ts (the Monochrome rules); copy the two hex values into src/skins.ts.
import "@fontsource/lilita-one/latin-400.css";
import "../../game/flip-tiles.css";
import "../../styles/index.css";
import { createFlipTiles } from "../../game/createFlipTiles";
import "../../game/FlipTilesElement";
import { SKINS, findSkin, gapDarknessOf, lightGapOf, type Skin } from "../../skins";
import { TIERS } from "../../levels/levels";

const LIGHT_PAGE = "#f5f4ef"; // tokens.css --paper
const DARK_PAGE = "#22252b"; // tokens.css --night

// A board with both colors well mixed (tile k its k-th digit)
const START = "1010001010101010101010101".split("").map((d, k) => (k % 3 === 0 ? 1 - Number(d) : d)).join("");
// The shop's 3 x 3 preview (shop.ts BOARD)
const PREVIEW = `<div class="skin-preview" aria-hidden="true">${
  [...Array(9)].map((_, k) => `<span class="${k % 2 ? "zero" : "one"}"></span>`).join("")}</div>`;

// The colors saved in the lab (Save): in this browser, read before the home screen's player is put in
const PRESETS_KEY = "color-lab-presets-v1";
interface Preset { name: string; zero: string; one: string }
const presets: Preset[] = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? "[]");

const root = document.querySelector<HTMLElement>("#color-lab")!;
root.innerHTML = `
  <style>
    html.color-lab { background: #e4e3de !important; }
    body { margin: 0; padding: 1rem; font-family: system-ui, sans-serif; color: #13294d; }
    .cl-bar { display: flex; flex-wrap: wrap; gap: 0.8rem; align-items: center; justify-content: center; margin-bottom: 1rem; }
    .cl-bar label { display: inline-flex; gap: 0.4rem; align-items: center; font-weight: 600; }
    .cl-bar input[type="color"] { width: 3rem; height: 2rem; padding: 0; border: 0; background: none; }
    .cl-hex { width: 8ch; font-family: ui-monospace, monospace; }
    .cl-contrast { font-size: 0.85rem; font-variant-numeric: tabular-nums; }
    .cl-contrast b.bad { color: #c0392b; }
    .cl-name { width: 12ch; }
    .cl-message { font-size: 0.85rem; min-width: 14ch; }
    .cl-message.bad { color: #c0392b; }
    .cl-grid { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: center; align-items: flex-start; }
    .cl-panel { border-radius: 12px; padding: 1rem; width: 320px; box-sizing: border-box; }
    .cl-panel h2 { margin: 0 0 0.6rem; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.7; }
    .cl-panel .flip-tiles { margin: 0 auto; }
    .cl-panel .move-number, .cl-panel .hint { display: none; }
    .cl-light { background: var(--paper); }
    /* (dark: a level's dark mode, tokens.css and ranked.css: the dark page, the gaps per skin) */
    .cl-dark.level-screen { display: block; min-height: 0; background: var(--night); color: var(--light-ink); }
    .cl-preview { background: var(--paper); }
    .cl-preview .skin-preview { width: 140px; margin: 0 auto; }
    .cl-home { padding: 0.6rem; background: #fff; }
    .cl-home .cl-frame { width: 300px; height: 650px; overflow: hidden; border-radius: 8px; }
    .cl-home iframe { width: 390px; height: 844px; border: 0; transform: scale(0.769); transform-origin: 0 0; }
  </style>
  <div class="cl-bar">
    <select class="cl-skin"></select>
    <label>Zero <input type="color" class="cl-zero"><input class="cl-hex cl-zero-hex"></label>
    <label>One <input type="color" class="cl-one"><input class="cl-hex cl-one-hex"></label>
    <span class="cl-contrast"></span>
  </div>
  <div class="cl-bar">
    <input class="cl-name" placeholder="Name">
    <button type="button" class="cl-save">Save</button>
    <span class="cl-message"></span>
  </div>
  <div class="cl-grid">
    <section class="cl-panel cl-light"><h2>Light mode</h2><div class="cl-board-light"></div></section>
    <section class="cl-panel cl-dark level-screen"><h2>Dark mode</h2><div class="cl-board-dark"></div></section>
    <section class="cl-panel cl-preview"><h2>Shop preview</h2>${PREVIEW}</section>
    <section class="cl-panel cl-home"><h2>Home screen</h2><div class="cl-frame"><iframe title="Home screen"></iframe></div></section>
  </div>`;

const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const skinSelect = $<HTMLSelectElement>(".cl-skin");
const zeroPicker = $<HTMLInputElement>(".cl-zero");
const onePicker = $<HTMLInputElement>(".cl-one");
const zeroHex = $<HTMLInputElement>(".cl-zero-hex");
const oneHex = $<HTMLInputElement>(".cl-one-hex");
const frame = root.querySelector("iframe")!;

$(".cl-board-light").append(createFlipTiles({ start: START, solver: false, newGame: false, maxMoves: 50 }));
$(".cl-board-dark").append(createFlipTiles({ start: START, solver: false, newGame: false, maxMoves: 50 }));

// The relative luminance and the contrast ratio (as tests/unit/skins.test.ts)
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
const ratio = (label: string, value: number, min: number) =>
  `${label} <b class="${value < min ? "bad" : ""}">${value.toFixed(2)}</b>`;

// The colors on this page and in the home screen's frame: the skin's variables (skins.ts
// skinVariables), the shape left as the square
function show(zero: string, one: string) {
  const vars = {
    "--skin-zero": zero,
    "--skin-one": one,
    "--skin-gap-darkness": `${gapDarknessOf({ ...findSkin(skinSelect.value), zero, one, gapDarkness: undefined } as Skin)}%`,
    "--skin-light-gap": lightGapOf({ zero, one } as Skin),
  };
  const docs = [document, frame.contentDocument].filter((d): d is Document => !!d);
  for (const doc of docs) for (const [name, value] of Object.entries(vars)) doc.documentElement.style.setProperty(name, value);
  zeroPicker.value = zeroHex.value = zero;
  onePicker.value = oneHex.value = one;
  $(".cl-contrast").innerHTML = [ratio("zero/one", contrast(zero, one), 2.5),
    ratio("one/light page", contrast(one, LIGHT_PAGE), 1.4), ratio("zero/dark page", contrast(zero, DARK_PAGE), 1.5)].join(" · ");
}

const current = () => [zeroPicker.value, onePicker.value] as const;
const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);
// The list: the game's skins, then the saved colors ("saved:" and the name)
function fillList(chosen: string) {
  skinSelect.innerHTML = SKINS.filter((s) => !s.cursed).map((s) => `<option value="${s.id}">${s.name}</option>`).join("") +
    (presets.length ? `<optgroup label="Saved">${presets.map((p) => `<option value="saved:${p.name}">${p.name}</option>`).join("")}</optgroup>` : "");
  skinSelect.value = chosen;
}
function fromSkin() {
  const preset = presets.find((p) => `saved:${p.name}` === skinSelect.value);
  const skin = preset ?? findSkin(skinSelect.value);
  show(skin.zero, skin.one);
}
fillList(SKINS[0].id);

// Save: the two colors under a new name
const nameInput = $<HTMLInputElement>(".cl-name");
const message = $(".cl-message");
function say(text: string, bad = false) {
  message.textContent = text;
  message.classList.toggle("bad", bad);
}
$(".cl-save").addEventListener("click", () => {
  const name = nameInput.value.trim();
  const same = (other: string) => other.toLowerCase() === name.toLowerCase();
  if (!name) return say("Give it a name", true);
  if (SKINS.some((s) => same(s.name) || same(s.id))) return say(`"${name}" is already a skin`, true);
  if (presets.some((p) => same(p.name))) return say(`"${name}" is already saved`, true);
  const [zero, one] = current();
  presets.push({ name, zero, one });
  // (into the browser's own saved data: now, if it is back already, and when it comes back)
  saved[PRESETS_KEY] = JSON.stringify(presets);
  if (restored) localStorage.setItem(PRESETS_KEY, saved[PRESETS_KEY]);
  fillList(`saved:${name}`);
  nameInput.value = "";
  say(`Saved "${name}": ${zero} / ${one}`);
});
skinSelect.addEventListener("change", fromSkin);
zeroPicker.addEventListener("input", () => show(zeroPicker.value, onePicker.value));
onePicker.addEventListener("input", () => show(zeroPicker.value, onePicker.value));
zeroHex.addEventListener("change", () => { if (isHex(zeroHex.value)) show(zeroHex.value.toLowerCase(), onePicker.value); });
oneHex.addEventListener("change", () => { if (isHex(oneHex.value)) show(zeroPicker.value, oneHex.value.toLowerCase()); });
// The home screen's player, the same every time: every tutorial and announcement seen, the first
// half of the stages complete (every star), Classic on. The frame shares this browser's saved game
// with the app on the dev server, so that is put aside while the frame starts, and back after.
const half = TIERS.slice(0, Math.ceil(TIERS.length / 2));
const DEMO: Record<string, unknown> = {
  "tutorial-done-v1": true,
  "discoveries-v1": { 1: 1 << 18 }, // (past the Codex lesson)
  "ranked-announced-v1": true,
  "shop-lesson-v1": 2,
  "bonus-intro-v1": true,
  "hint-nudged-v1": true,
  "progress-v1": Object.fromEntries(half.flatMap((t) => t.levels).map((l) => [l.key, 7])),
  "wallet-v1": { coins: 600, skins: ["classic"], skin: "classic", shapes: ["square"], shape: "square", version: 3 },
};
const saved = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)!]));
localStorage.clear();
for (const [key, value] of Object.entries(DEMO)) localStorage.setItem(`CapacitorStorage.${key}`, JSON.stringify(value));
let restored = false;
function restore() {
  if (restored) return; // (once: later, the app may have saved more of its own)
  restored = true;
  localStorage.clear();
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
}
addEventListener("pagehide", restore); // (also if the lab is closed before the frame has read it)
frame.src = "/#/";

// (the app in the frame sets its own skin as it starts, and again as it draws a screen: ours again
// after it loaded, and a moment later; by then it has read its player, so this browser's own back)
frame.addEventListener("load", () => {
  setTimeout(restore, 1500);
  // (no popups in the frame: the app's announcements, such as "Ranked is open", over the screen)
  const style = frame.contentDocument!.createElement("style");
  style.textContent = "dialog, dialog::backdrop { display: none !important; }";
  frame.contentDocument!.head.append(style);
  show(...current());
  setTimeout(() => show(...current()), 800);
});
fromSkin();
