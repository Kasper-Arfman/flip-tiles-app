// What every animation page (the .html pages in this folder) shares: a bar to pick the scene, Replay, Loop,
// slow motion and the skin, a count of late frames, and the stage the scene plays on. A page gives
// its scenes (and, if it has them, parts that can be switched off); this plays the chosen one again
// and again, with the game's own code and styles.
//
//   - Slow motion: all animations on the page at 1/2, 1/4 or 1/10 speed
//   - Frames: the frames that came late while it played (a stutter): 0 is smooth. On a phone, open
//     the dev server's Network address (npm run animations prints it) to see how it does there.
//   - The choices are kept in the address (#scene=1&speed=0.25&skin=lagoon): a refresh plays the
//     same again.
import "@fontsource/lilita-one/latin-400.css";
import "../../game/flip-tiles.css";
import "../../styles/index.css";
import { wireClock } from "../../game/wires";
import { SKINS, SQUARE, applySkin } from "../../skins";

export interface Play {
  stage: HTMLElement;
  // Wait this long (ms at full speed: slowed with the page); false once another play has begun,
  // and the scene should stop
  wait: (ms: number) => Promise<boolean>;
  // Put the slow motion on animations that just started (after a tap, say)
  slow: () => void;
}

export interface Scene {
  name: string;
  length: number; // ms at full speed, from the start until it plays again
  play: (p: Play) => Promise<void> | void;
}

// A part of the animation that can be switched off, to find the one that costs the frames
// (unchecked: the stage gets the class pg-no-<id>, and `hide` is hidden in it)
export interface Part {
  id: string;
  name: string;
  hide: string;
}

export function animationPage(title: string, scenes: Scene[], parts: Part[] = []) {
  document.title = `Animations: ${title}`;
  const root = document.body.appendChild(document.createElement("div"));
  root.innerHTML = `
    <style>
      ${parts.map((p) => `.pg-no-${p.id} ${p.hide} { display: none !important; animation: none !important; }`).join("\n")}
      body { margin: 0; padding: 1rem; }
      .pg-bar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: center; margin-bottom: 1rem; font-size: 0.9rem; }
      .pg-bar a { margin-right: 0.5rem; }
      .pg-stage { max-width: 420px; margin: 0 auto; }
      .pg-frames { min-width: 9ch; font-variant-numeric: tabular-nums; }
      .pg-frames.bad { color: #c0392b; font-weight: 700; }
    </style>
    <div class="pg-bar">
      <a href="./">All animations</a>
      <select class="pg-scene">${scenes.map((s, i) => `<option value="${i}">${s.name}</option>`).join("")}</select>
      <button type="button" class="pg-replay">Replay</button>
      <label><input type="checkbox" class="pg-loop" checked> Loop</label>
      <select class="pg-speed">
        <option value="1">Speed 1×</option><option value="0.5">½×</option><option value="0.25">¼×</option><option value="0.1">⅒×</option>
      </select>
      <select class="pg-skin">${SKINS.map((s) => `<option value="${s.id}">${s.name}</option>`).join("")}</select>
      <span class="pg-frames">Frames: -</span>
    </div>
    ${parts.length ? `<div class="pg-bar pg-parts">Parts:
      ${parts.map((p) => `<label><input type="checkbox" value="${p.id}" checked> ${p.name}</label>`).join("")}
    </div>` : ""}
    <div class="pg-stage"></div>`;

  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const stage = $(".pg-stage");
  const sceneSelect = $<HTMLSelectElement>(".pg-scene");
  const speedSelect = $<HTMLSelectElement>(".pg-speed");
  const skinSelect = $<HTMLSelectElement>(".pg-skin");
  const loop = $<HTMLInputElement>(".pg-loop");
  const frames = $(".pg-frames");

  const params = new URLSearchParams(location.hash.slice(1));
  sceneSelect.value = params.get("scene") ?? "0";
  speedSelect.value = params.get("speed") ?? "1";
  skinSelect.value = params.get("skin") ?? SKINS[0].id;
  const partBoxes = [...root.querySelectorAll<HTMLInputElement>(".pg-parts input")];
  const off = (params.get("off") ?? "").split(",");
  for (const box of partBoxes) box.checked = !off.includes(box.value);
  const applyParts = () => {
    for (const box of partBoxes) stage.classList.toggle(`pg-no-${box.value}`, !box.checked);
  };
  applyParts();
  const remember = () => {
    const offNow = partBoxes.filter((b) => !b.checked).map((b) => b.value).join(",");
    location.hash = new URLSearchParams({ scene: sceneSelect.value, speed: speedSelect.value, skin: skinSelect.value, off: offNow }).toString();
  };

  // Slow motion: every animation running on the page, at the chosen speed
  const speed = () => Number(speedSelect.value);
  const slow = () => {
    wireClock.speed = speed(); // (the wires: a canvas, wires.ts)
    for (const animation of document.getAnimations()) animation.playbackRate = speed();
  };

  // Late frames: a frame more than 1.5 frames after the one before (a frame the phone missed)
  let watching = 0;
  const watchFrames = (ms: number) => {
    let late = 0;
    const id = ++watching;
    let last = performance.now();
    const until = last + ms;
    const tick = (now: number) => {
      if (id !== watching) return;
      if (now - last > 25) late++;
      last = now;
      frames.textContent = `Frames: ${late} late`;
      frames.classList.toggle("bad", late > 2);
      slow(); // (animations that started since)
      if (now < until) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  let run = 0;
  const play = async () => {
    const id = ++run;
    applySkin({ skin: skinSelect.value, shape: SQUARE });
    const scene = scenes[Number(sceneSelect.value)];
    stage.replaceChildren();
    const started = performance.now();
    const total = scene.length / speed();
    watchFrames(total);
    const wait = (ms: number) => new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(id === run), ms / speed()));
    await scene.play({ stage, wait, slow });
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, total - (performance.now() - started))));
    if (id === run && loop.checked) void play();
  };

  for (const select of [sceneSelect, speedSelect, skinSelect]) select.addEventListener("change", () => { remember(); void play(); });
  for (const box of partBoxes) box.addEventListener("change", () => { applyParts(); remember(); void play(); });
  $(".pg-replay").addEventListener("click", () => void play());
  loop.addEventListener("change", () => { if (loop.checked) void play(); });
  void play();
}
