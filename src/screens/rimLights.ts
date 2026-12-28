// The glimmers on a gold trim (a completed stage's card on the home screen, the #1 row of a
// leaderboard): two soft round lights, half the rim apart, running counterclockwise round it at
// one speed everywhere, the long sides and the short ends alike, so they look the same on any size
// or shape of card. (A finished level's small square tile and an earned goal on a level turn a cone
// of light instead, also counterclockwise: tier.css, .glint, and level.css, .goal.)
// The span cuts them to its rim (its border) by a mask; their size and the rim's width are in the
// CSS (gold-trim.css, .rim-lights).
export const RIM_LIGHTS = `<span class="rim-lights" aria-hidden="true"><i></i><i></i></span>`;

const SPEED = 110; // px a second along the rim

// Start the lights of a span. Each side takes its share of the loop's time by its length, worked
// out from the span's size, again when it changes (also when it is first shown: a span not shown
// yet waits). Not with reduced motion: the CSS hides them.
export function runRimLights(span: HTMLElement, speed = SPEED) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const lights = [...span.querySelectorAll<HTMLElement>("i")];
  let onScreen = true;
  new ResizeObserver(() => {
    const w = span.offsetWidth;
    const h = span.offsetHeight;
    if (!w || !h) return; // (not shown: taken off the page, hidden, or a page being drawn again)
    const rim = 2 * (w + h);
    const at = (x: number, y: number, along: number) => ({ transform: `translate(${x}px, ${y}px)`, offset: along / rim });
    const loop = [at(0, 0, 0), at(0, h, h), at(w, h, h + w), at(w, 0, 2 * h + w), at(0, 0, rim)];
    lights.forEach((light, i) => {
      light.getAnimations().forEach((a) => a.cancel());
      const run = light.animate(loop, { duration: (rim / speed) * 1000, iterations: Infinity, iterationStart: i / lights.length });
      if (!onScreen) run.pause();
    });
  }).observe(span);
  // (paused while off the screen: many masked lights running at once, also out of sight, made the
  // phone's web view skip drawing parts of the home screen while scrolling)
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    lights.forEach((light) => light.getAnimations().forEach((a) => (onScreen ? a.play() : a.pause())));
  }, { rootMargin: "100px" }).observe(span);
}

// Every span of lights in `root`
export function runAllRimLights(root: ParentNode) {
  root.querySelectorAll<HTMLElement>(".rim-lights").forEach((span) => runRimLights(span));
}
