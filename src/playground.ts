// The animation playground (playground.html; npm run dev, then open /playground.html): a scene of
// the game's animations, played by itself on a board with the game's own code and styles, again on
// every Replay (or every few seconds), to design and check animations without playing the game.
//
//   - Scene: which animation (a solve by one flip, by several, single flips)
//   - Slow motion: all animations on the page at 1/2, 1/4 or 1/10 speed
//   - Skin: the board in another color set
//   - Frames: the frames that came late while it played (a stutter): 0 is smooth. On a phone,
//     open the dev server's Network address (npm run dev -- --host) to see how it does there.
//
// A new scene: add it to SCENES (a name, and what it does on a fresh board).
import "@fontsource/lilita-one/latin-400.css";
import "./game/flip-tiles.css";
import "./styles/index.css";
import { createFlipTiles } from "./game/createFlipTiles";
import "./game/FlipTilesElement";
import { wireClock } from "./game/wires";
import { SKINS, SQUARE, applySkin } from "./skins";

// The tiles a flip of tile k changes (itself and its 4 neighbours), as bits
function flipBits(k: number) {
  const r = Math.floor(k / 5), c = k % 5;
  let bits = 1 << k;
  if (r > 0) bits |= 1 << (k - 5);
  if (r < 4) bits |= 1 << (k + 5);
  if (c > 0) bits |= 1 << (k - 1);
  if (c < 4) bits |= 1 << (k + 1);
  return bits;
}
const randomTile = () => Math.floor(Math.random() * 25);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Scene {
  name: string;
  start: () => { board: number; presses: number[] };
  gap: number; // ms between presses
}
const SCENES: Scene[] = [
  { name: "Solve: one flip", gap: 0, start: () => { const k = randomTile(); return { board: flipBits(k), presses: [k] }; } },
  {
    name: "Solve: three flips", gap: 700, start: () => {
      const presses = [randomTile(), randomTile(), randomTile()].filter((k, i, all) => all.indexOf(k) === i);
      return { board: presses.reduce((b, k) => b ^ flipBits(k), 0), presses };
    },
  },
  {
    name: "Flips (no solve)", gap: 900, start: () => {
      const keep = 1 << 0 | 1 << 24; // (two tiles apart from the flips, so it never solves)
      return { board: keep, presses: [12, 6, 18, 12] };
    },
  },
];

// Parts of the solve animation that can be switched off, to find the one that costs the frames
// (unchecked: the stage gets the class pg-no-<id>, and the rule here hides that part)
const PARTS = [
  { id: "wires", name: "Wires", hide: ".runes" },
  { id: "flash", name: "Flash", hide: ".tile::before" },
  { id: "lit", name: "Lit sheet", hide: ".tile::after" },
  { id: "stamp", name: "Solved!", hide: ".solved" },
];

const root = document.querySelector<HTMLElement>("#playground")!;
root.innerHTML = `
  <style>
    ${PARTS.map((p) => `.pg-no-${p.id} ${p.hide} { display: none !important; animation: none !important; }`).join("\n")}
    body { margin: 0; padding: 1rem; }
    .pg-bar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: center; margin-bottom: 1rem; font-size: 0.9rem; }
    .pg-stage { max-width: 420px; margin: 0 auto; }
    .pg-frames { min-width: 9ch; font-variant-numeric: tabular-nums; }
    .pg-frames.bad { color: #c0392b; font-weight: 700; }
  </style>
  <div class="pg-bar">
    <select class="pg-scene">${SCENES.map((s, i) => `<option value="${i}">${s.name}</option>`).join("")}</select>
    <button type="button" class="pg-replay">Replay</button>
    <label><input type="checkbox" class="pg-loop" checked> Loop</label>
    <select class="pg-speed">
      <option value="1">Speed 1×</option><option value="0.5">½×</option><option value="0.25">¼×</option><option value="0.1">⅒×</option>
    </select>
    <select class="pg-skin">${SKINS.map((s) => `<option value="${s.id}">${s.name}</option>`).join("")}</select>
    <span class="pg-frames">Frames: -</span>
  </div>
  <div class="pg-bar pg-parts">Parts:
    ${PARTS.map((p) => `<label><input type="checkbox" value="${p.id}" checked> ${p.name}</label>`).join("")}
  </div>
  <div class="pg-stage"></div>`;

const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const stage = $(".pg-stage");
const sceneSelect = $<HTMLSelectElement>(".pg-scene");
const speedSelect = $<HTMLSelectElement>(".pg-speed");
const skinSelect = $<HTMLSelectElement>(".pg-skin");
const loop = $<HTMLInputElement>(".pg-loop");
const frames = $(".pg-frames");

// The scene and its settings are kept in the address (#scene=1&speed=0.25&skin=lagoon), so a
// refresh plays the same again
const params = new URLSearchParams(location.hash.slice(1));
sceneSelect.value = params.get("scene") ?? "0";
speedSelect.value = params.get("speed") ?? "1";
skinSelect.value = params.get("skin") ?? SKINS[0].id;
const partBoxes = [...root.querySelectorAll<HTMLInputElement>(".pg-parts input")];
const off = (params.get("off") ?? "").split(",");
for (const box of partBoxes) box.checked = !off.includes(box.value);
function applyParts() {
  for (const box of partBoxes) stage.classList.toggle(`pg-no-${box.value}`, !box.checked);
}
applyParts();
const remember = () => {
  const offNow = partBoxes.filter((b) => !b.checked).map((b) => b.value).join(",");
  location.hash = new URLSearchParams({ scene: sceneSelect.value, speed: speedSelect.value, skin: skinSelect.value, off: offNow }).toString();
};

// Slow motion: every animation running on the page, at the chosen speed
const speed = () => Number(speedSelect.value);
function applySpeed() {
  wireClock.speed = speed(); // (the wires: a canvas, wires.ts)
  for (const animation of document.getAnimations()) animation.playbackRate = speed();
}

// Late frames: a frame more than 1.5 frames after the one before (a frame the phone missed)
let late = 0;
let watching = 0;
function watchFrames(ms: number) {
  late = 0;
  const id = ++watching;
  let last = performance.now();
  const until = last + ms;
  const tick = (now: number) => {
    if (id !== watching) return;
    if (now - last > 25) late++;
    last = now;
    frames.textContent = `Frames: ${late} late`;
    frames.classList.toggle("bad", late > 2);
    applySpeed(); // (animations that started since)
    if (now < until) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let run = 0;
async function play() {
  const id = ++run;
  applySkin({ skin: skinSelect.value, shape: SQUARE });
  const scene = SCENES[Number(sceneSelect.value)];
  const { board, presses } = scene.start();
  // (as a string, tile k its k-th digit: a number's first binary digit would be the top-left tile)
  const start = Array.from({ length: 25 }, (_, k) => (board >>> k) & 1).join("");
  const element = createFlipTiles({ start, solver: false, newGame: false, maxMoves: 10 });
  stage.replaceChildren(element);
  const total = (presses.length * scene.gap + 3500) / speed();
  watchFrames(total);
  await wait(400);
  for (const k of presses) {
    if (id !== run) return;
    element.querySelector<HTMLElement>(`.tile[data-tile="${k}"]`)!.click();
    applySpeed();
    await wait(scene.gap / speed());
  }
  await wait(total - presses.length * scene.gap / speed());
  if (id === run && loop.checked) void play();
}

for (const select of [sceneSelect, speedSelect, skinSelect]) select.addEventListener("change", () => { remember(); void play(); });
for (const box of partBoxes) box.addEventListener("change", () => { applyParts(); remember(); void play(); });
$(".pg-replay").addEventListener("click", () => void play());
loop.addEventListener("change", () => { if (loop.checked) void play(); });
void play();
