// A stage's card turning from Completed (gold) to Mastered (ice and diamond), on the home screen,
// the first time it shows after the stage's last bonus star (progress.ts: newlyMastered). On the
// Completed card itself, step by step (styles: home.css, "a stage turning Mastered"):
//   1. the bars' laser pulse runs from left to right and turns them into rods of energy (done at
//      FORM_MS), and just after it (TAU later, also done TAU later) the deep blue fades in, the
//      diagonal stripes of its lattice crawling in one by one;
//   2. then the gold Greek letter, difficulty stars and rim fade into blue;
//   3. a brief flash, under which it becomes the mastered card: Mastered and the sparkles pop in.
// With less motion asked for (the phone's setting): the card just changes.
import { sound } from "../sound";

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));

// The lattice: its stripes 15px apart (as .tier-card.mastered's). Each takes STRIPE_MS to draw
// (stripe-crawl in home.css); they start within CRAWL_MS after TAU, so the last is done TAU after
// FORM_MS, when the rods are formed (rod-reveal in home.css: 0.3 s to 1.5 s): the lattice follows
// the rods a moment behind
const STRIPES = 15;
const FORM_MS = 1500;
const TAU = 700;
const STRIPE_MS = 600;
const CRAWL_MS = FORM_MS - STRIPE_MS;

// li: the card's list item, as Completed; mastered: the list item's new HTML, as Mastered
export async function turnMastered(li: HTMLElement, mastered: string) {
  const swap = () => {
    const next = document.createElement("template");
    next.innerHTML = mastered.trim();
    const fresh = next.content.firstElementChild as HTMLElement;
    li.replaceWith(fresh);
    return fresh;
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    swap();
    return;
  }

  const card = li.querySelector<HTMLElement>(".tier-card")!;
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  await wait(800);

  // 1. The laser pulse through the bars, and at the same time the lattice crawling in: its
  // diagonal stripes, both ways, each drawn from one end to the other, one after another in a
  // random-looking order (roughly from left to right), over the deep blue fading in
  card.classList.add("m-rods");
  sound.laser(0.3);
  const { width, height } = card.getBoundingClientRect();
  const lines: string[] = [];
  const step = STRIPES * Math.SQRT2; // (the lattice's 15px apart, measured across: along the edge, x √2)
  for (let x = -height; x < width; x += step) {
    for (const up of [true, false]) {
      // (a stripe from the bottom edge up to the right, or from the top edge down to the right;
      // drawn from either of its ends)
      let [x1, y1, x2, y2] = up ? [x, height, x + height, 0] : [x, 0, x + height, height];
      if (Math.random() < 0.5) [x1, y1, x2, y2] = [x2, y2, x1, y1];
      const order = 0.55 * ((x + height) / (width + height)) + 0.45 * Math.random();
      const len = Math.round(height * Math.SQRT2);
      lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"
        style="--len: ${len}; --delay: ${Math.round(TAU + order * CRAWL_MS)}ms" />`);
    }
  }
  const layer = document.createElement("span");
  layer.className = "lattice-layer";
  layer.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${lines.join("")}</svg>`;
  card.classList.add("m-lattice");
  card.append(layer);

  // 2. Gold into blue (from about halfway: done just after the rods and the lattice)
  await wait(FORM_MS * 0.6);
  card.classList.add("m-blue");
  // (then the pop, right as the last stripe is drawn)
  await wait(FORM_MS * 0.4 + TAU);

  // 3. The pop: a flash, and the mastered card under it
  sound.chime();
  const fresh = swap();
  const newCard = fresh.querySelector<HTMLElement>(".tier-card")!;
  newCard.classList.add("just-mastered");
  const flash = document.createElement("span");
  flash.className = "master-flash";
  newCard.append(flash);
  await wait(600);
  flash.remove();
  await wait(400);
  newCard.classList.remove("just-mastered");
}
