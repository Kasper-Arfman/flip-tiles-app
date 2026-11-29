// The final challenge's reveal: the first time the home screen shows after it opens (666 stars,
// progress.ts: finalRevealDue). A short scene the player watches, with no taps and no scrolling:
//   1. the screen dims, all but the star count, which glitches: it shakes, splits into red and
//      cyan, flashes ϝϝϝ now and then with a crackle of static; a popup, "Something is
//      happening...", waits for Continue;
//   2. lightning strikes around it, each strike a flash of the screen and a crack of thunder;
//   3. the count is a seal, and it breaks: the screen goes dark, the count shakes harder and
//      harder as cracks of light run through it, then bursts open, and is gone;
//   4. the whole screen flashes white, then goes black; a howl rises, a red glow opens at
//      the bottom, and Digamma (ϝ) rises out of it, huge and burning, embers flying up, and its
//      name appears;
//   5. a popup: the final challenge is open. "Face it" goes there; "Not yet" ends the scene and
//      shows its card, at the bottom of the home screen, glowing.
// With less motion asked for (the phone's setting): only the popup.
import { go } from "../nav";
import { markFinalRevealed } from "../progress";
import { sound } from "../sound";
import { popup } from "./codex";
import { DIGAMMA } from "./final";

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));

// A lightning bolt, from the top of the screen down to (x, y), in its two phases, as lightning
// strikes: first it searches, dim feelers growing down and forking off in several directions
// (the branches, only high up, and not as many every time); then the one that reached the ground
// takes it all, the main channel blazing white (styles: final-reveal.css, .reveal-bolt).
// Its line: split again and again, each midpoint nudged sideways, so it is rough at every scale.
type Point = [number, number];
function jagged(from: Point, to: Point, roughness: number, depth: number): Point[] {
  if (depth === 0) return [from, to];
  const [x1, y1] = from;
  const [x2, y2] = to;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const shift = (Math.random() - 0.5) * length * roughness;
  // (the midpoint, moved across the line)
  const mid: Point = [(x1 + x2) / 2 + (shift * (y2 - y1)) / length, (y1 + y2) / 2 - (shift * (x2 - x1)) / length];
  return [...jagged(from, mid, roughness, depth - 1), ...jagged(mid, to, roughness, depth - 1).slice(1)];
}

function bolt(x: number, y: number) {
  const main = jagged([x + (Math.random() - 0.5) * 60, 0], [x, y], 0.38, 5);
  // (how many branches: none to three, mostly one or two; each from the upper part of the
  // channel, short, down and away to one side; now and then one forks once more)
  const r = Math.random();
  const count = r < 0.2 ? 0 : r < 0.55 ? 1 : r < 0.9 ? 2 : 3;
  const branches: Point[][] = [];
  for (let b = 0; b < count; b++) {
    const at = main[Math.floor(main.length * (0.08 + Math.random() * 0.35))];
    const side = Math.random() < 0.5 ? -1 : 1;
    const reach = y * (0.15 + Math.random() * 0.2);
    const branch = jagged(at, [at[0] + side * reach * (0.5 + Math.random() * 0.6), at[1] + reach], 0.45, 4);
    branches.push(branch);
    if (Math.random() < 0.25) {
      const from = branch[Math.floor(branch.length * (0.3 + Math.random() * 0.3))];
      branches.push(jagged(from, [from[0] + side * reach * 0.4, from[1] + reach * 0.45], 0.45, 3));
    }
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "reveal-bolt");
  svg.setAttribute("width", String(window.innerWidth));
  svg.setAttribute("height", String(window.innerHeight));
  const line = (p: Point[]) => p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
  // (pathLength 1: each path drawn over the same time, whatever its length)
  const path = (p: Point[], kind: string) =>
    `<polyline class="glow ${kind}" pathLength="1" points="${line(p)}" />` +
    `<polyline class="core ${kind}" pathLength="1" points="${line(p)}" />`;
  svg.innerHTML = branches.map((b) => path(b, "branch")).join("") + path(main, "main");
  return svg;
}

export function revealFinal(home: HTMLElement) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pill = home.querySelector<HTMLElement>(".star-pill");
  const count = pill?.querySelector<HTMLElement>(".star-count");
  const card = home.querySelector<HTMLElement>(".final-card");
  if (!pill || !count) return;

  // No taps, no scrolling: a clear layer over everything, the page held still
  const stage = document.createElement("div");
  stage.className = "reveal-stage";
  stage.innerHTML = `<div class="reveal-dark"></div><div class="reveal-flash"></div>
    <div class="reveal-pit"></div>
    <div class="reveal-rise"><span class="reveal-letter" aria-hidden="true">${DIGAMMA.symbol}</span>
      <span class="reveal-name">${DIGAMMA.name}</span></div>`;
  const stop = (e: Event) => e.preventDefault();
  const lock = () => {
    window.scrollTo(0, 0);
    document.documentElement.classList.add("revealing");
    stage.addEventListener("touchmove", stop, { passive: false });
    stage.addEventListener("wheel", stop, { passive: false });
    document.body.append(stage);
  };
  const unlock = () => {
    document.documentElement.classList.remove("revealing");
    home.classList.remove("reveal-shake");
    pill.classList.remove("reveal-glitch");
    pill.style.visibility = "";
    count.textContent = count.dataset.count ?? count.textContent;
    stage.remove();
  };

  const ending = () => {
    markFinalRevealed();
    // (dark and burning, not the game's friendly popups: final-reveal.css)
    const dialog = popup("final-reveal-dialog", `<div class="reveal-head">
        <span class="reveal-eyebrow">The lost letter</span>
        <h2><span class="reveal-sigil" aria-hidden="true">${DIGAMMA.symbol}</span> ${DIGAMMA.name} has risen</h2>
      </div>`, `
      <p class="reveal-text">For a long time, it stood between Epsilon and Zeta. Then the alphabet cast it out,
        and it was forgotten for centuries.</p>
      <p class="reveal-text">Now it has clawed its way back and awaits you in the final stage.</p>
      <p class="reveal-text reveal-warning">One board. One clock. No mercy.</p>
      <div class="dialog-buttons">
        <button type="button" class="not-yet">Not yet</button>
        <button type="button" class="face-it">Face it</button>
      </div>`);
    // (only its buttons close it: no ×, no tap next to it, no Escape or back button)
    dialog.querySelector<HTMLElement>(".dialog-head .close")!.remove();
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) e.stopImmediatePropagation();
    }, { capture: true });
    dialog.addEventListener("cancel", (e) => e.preventDefault());
    dialog.querySelector(".face-it")!.addEventListener("click", () => {
      dialog.close();
      unlock();
      go("#/final");
    });
    dialog.querySelector(".not-yet")!.addEventListener("click", () => {
      dialog.close();
      unlock();
      // (its card, at the bottom of the home screen: shown, glowing a while)
      // (none before the challenge is open: the reveal replayed from the dev console, ft.reveal)
      if (!card) return;
      card.classList.remove("awaiting");
      card.classList.add("just-revealed");
      card.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
      window.setTimeout(() => card.classList.remove("just-revealed"), 4000);
    });
  };

  if (reduced) {
    ending();
    return;
  }

  // The first popup, while the star count glitches: "Something is happening...", in the game's
  // usual popup style, which only its Continue closes; lower on the screen and without a dark
  // backdrop, so the stars stay in view
  const omen = () => new Promise<void>((done) => {
    const dialog = popup("reveal-omen", `<h2>Something is happening...</h2>`, `
      <div class="dialog-buttons"><button type="button" class="primary go-on">Continue</button></div>`);
    dialog.querySelector<HTMLElement>(".dialog-head .close")!.remove();
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) e.stopImmediatePropagation();
    }, { capture: true });
    dialog.addEventListener("cancel", (e) => e.preventDefault());
    dialog.querySelector(".go-on")!.addEventListener("click", () => {
      dialog.close();
      done();
    });
  });

  void (async () => {
    lock();
    const flash = stage.querySelector<HTMLElement>(".reveal-flash")!;
    const strike = (red: boolean) => {
      const box = pill.getBoundingClientRect();
      const x = box.left + box.width * (0.15 + Math.random() * 0.7);
      const b = bolt(x, box.top + box.height / 2);
      stage.append(b);
      window.setTimeout(() => b.remove(), 600);
      // (the flash and the thunder with the return stroke, when the channel reaches the count)
      window.setTimeout(() => {
        flash.classList.remove("on", "red");
        void flash.offsetWidth;
        flash.classList.add("on");
        flash.classList.toggle("red", red);
        sound.thunder();
      }, 130);
    };

    // 1. The star count glitches, and a popup gets the player's attention: the scene goes on
    // once they tap Continue (they may not have been looking)
    count.dataset.count = count.textContent ?? "";
    pill.classList.add("reveal-glitch");
    // The screen dims, all but the star count: a copy of it, lit, over the dark exactly where it
    // is (the dark is the scene's own layer, over the page; the popup's backdrop would cover the
    // count too). Both show the same, glitching together.
    const box = pill.getBoundingClientRect();
    const lit = pill.cloneNode(true) as HTMLElement;
    lit.classList.add("reveal-lit");
    Object.assign(lit.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    stage.append(lit);
    const litCount = lit.querySelector<HTMLElement>(".star-count")!;
    const show = (text: string) => (count.textContent = litCount.textContent = text);
    stage.classList.add("dim");
    // (mostly 666, with brief flashes of ϝϝϝ now and then, each with a crackle of static exactly
    // as long: mostly a flicker, now and then a longer one; mostly a pause between them, now and
    // then a second right after, as a bad signal does)
    let flicker = 0;
    const flashLetter = () => {
      const length = Math.random() < 0.75 ? 50 + Math.random() * 90 : 180 + Math.random() * 200;
      show("ϝϝϝ");
      sound.glitch(length / 1000);
      window.setTimeout(() => show(count.dataset.count!), length);
      const pause = Math.random() < 0.25 ? 60 + Math.random() * 90 : 250 + Math.random() * 550;
      flicker = window.setTimeout(flashLetter, length + pause);
    };
    flicker = window.setTimeout(flashLetter, 300);
    await wait(1200);
    await omen();

    // 2. Lightning strikes around it
    await wait(300);
    strike(false);
    await wait(650);
    strike(true);
    await wait(380);
    strike(false);
    await wait(600);

    // 3. The seal breaks: dark, cracks of light running through the count as it shakes harder
    // and harder, the last strike, and it bursts, its halves falling away
    stage.classList.add("dark");
    home.classList.add("reveal-shake");
    sound.rumble(0, 2.6);
    lit.classList.add("breaking");
    lit.insertAdjacentHTML("beforeend", `<svg class="seal-cracks" viewBox="0 0 100 40" preserveAspectRatio="none">
      <polyline points="50,0 46,9 53,16 47,25 52,32 49,40" />
      <polyline points="46,9 34,6 26,12 14,8" />
      <polyline points="53,16 64,13 72,20 86,15" />
      <polyline points="47,25 36,29 28,24 18,31" />
      <polyline points="52,32 63,35 74,30 90,34" /></svg>`);
    await wait(350);
    strike(true);
    await wait(250);
    window.clearTimeout(flicker);
    show("ϝϝϝ");
    home.classList.remove("reveal-shake");
    const center = (() => {
      const r = lit.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })();
    // (the burst: a flash over everything, a ring of light from the count, and the count gone)
    pill.style.visibility = "hidden";
    sound.thunder();
    sound.burst();
    const ring = document.createElement("span");
    ring.className = "seal-burst";
    Object.assign(ring.style, { left: `${center.x}px`, top: `${center.y}px` });
    stage.append(ring);
    lit.remove();

    // 4. The whole screen flashes white and goes black; then, howling, the red glow opens at the
    // bottom and Digamma rises out of it, burning, embers flying up, and its name appears
    stage.classList.add("burst");
    await wait(150); // (at full white: black under it, what it fades to)
    stage.classList.add("black");
    await wait(750);
    home.classList.add("reveal-shake");
    sound.howl(0, 4);
    await wait(500);
    stage.classList.add("pit");
    await wait(500);
    stage.classList.add("rise");
    const embers = window.setInterval(() => {
      const ember = document.createElement("span");
      ember.className = "reveal-ember";
      ember.style.left = `${10 + Math.random() * 80}%`;
      ember.style.setProperty("--drift", `${(Math.random() - 0.5) * 80}px`);
      ember.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
      stage.append(ember);
      window.setTimeout(() => ember.remove(), 3200);
    }, 70);
    await wait(2000);
    home.classList.remove("reveal-shake");
    strike(true);
    stage.classList.add("named");
    await wait(1500);
    window.clearInterval(embers);

    // 5. The popup
    ending();
  })();
}
