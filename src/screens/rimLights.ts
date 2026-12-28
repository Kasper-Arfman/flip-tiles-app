// The glimmers on a gold trim (a completed stage's card on the home screen, the #1 row of a
// leaderboard): two soft lights, half the rim apart, running counterclockwise round it at one
// speed everywhere, the long sides and the short ends alike, so they look the same on any size or
// shape of card. (A finished level's small square tile and an earned goal on a level turn a cone
// of light instead, also counterclockwise: tier.css, .glint, and level.css, .goal.)
//
// Drawn as the rim itself: an SVG outline along the span's border (its rim), stroked a few times
// on top of each other, each stroke one dash per light, shorter and brighter towards the middle,
// so a light is bright in the middle and fades out along the rim. The dashes move by their
// offset. (Not as round lights cut to the rim by a CSS mask, as before: a masked layer is drawn
// again apart every frame, and the phone's web view, with several of them, skipped drawing parts
// of the home screen.) The span's place, radius and rim width are in the CSS (gold-trim.css,
// .rim-lights; ranked.css, .rim-glint); a light's length is --light there.
export const RIM_LIGHTS = `<span class="rim-lights" aria-hidden="true"></span>`;

const SPEED = 110; // px a second along the rim

// A light's color from its middle (0) to its ends (1)
type Stop = [at: number, rgba: [number, number, number, number]];
const WARM_WHITE: Stop[] = [
  [0, [255, 248, 220, 0.85]], [0.22, [255, 248, 220, 0.55]], [0.5, [255, 248, 220, 0.2]],
  [0.75, [255, 248, 220, 0.05]], [1, [255, 248, 220, 0]],
];

// The strokes' half lengths, as a share of the light's: the longest, faintest first
const BANDS = [1, 0.85, 0.7, 0.55, 0.42, 0.3, 0.19, 0.09];

function colorAt(stops: Stop[], t: number) {
  const i = Math.max(1, stops.findIndex(([at]) => at >= t));
  const [a, ca] = stops[i - 1];
  const [b, cb] = stops[i];
  const f = b > a ? (t - a) / (b - a) : 0;
  return ca.map((v, k) => v + (cb[k] - v) * f);
}

// Each stroke's color: over the ones under it, the light's color at that distance from the middle
function strokes(stops: Stop[]) {
  let shown = 0; // the opacity the strokes under it already give
  return BANDS.map((band, k) => {
    const [r, g, b, want] = colorAt(stops, (band + (BANDS[k + 1] ?? 0)) / 2);
    const alpha = want > shown ? 1 - (1 - want) / (1 - shown) : 0;
    shown = Math.max(shown, want);
    return { band, color: `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})` };
  });
}

const SVG = "http://www.w3.org/2000/svg";

// Start the lights of a span, drawn again when its size changes (also when it is first shown: a
// span not shown yet waits), and paused while off the screen. Not with reduced motion: the CSS
// hides them.
export function runRimLights(span: HTMLElement, { stops = WARM_WHITE, speed = SPEED } = {}) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let onScreen = true;
  let runs: Animation[] = [];
  new ResizeObserver(() => {
    const w = span.offsetWidth;
    const h = span.offsetHeight;
    if (!w || !h) return; // (not shown: taken off the page, hidden, or a page being drawn again)
    const style = getComputedStyle(span);
    const rim = parseFloat(style.borderTopWidth);
    const light = parseFloat(style.getPropertyValue("--light")) || 200;
    // the outline along the middle of the rim, and its length
    const rw = w - rim;
    const rh = h - rim;
    const radius = Math.max(0, Math.min(parseFloat(style.borderTopLeftRadius) - rim / 2, rw / 2, rh / 2));
    const half = (2 * (rw + rh) - (8 - 2 * Math.PI) * radius) / 2; // (two lights: the dashes repeat every half)
    runs.forEach((run) => run.cancel());
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    runs = strokes(stops).map(({ band, color }) => {
      const length = Math.min(band * light, half * 0.95);
      const rect = document.createElementNS(SVG, "rect");
      for (const [name, value] of Object.entries({
        x: rim / 2, y: rim / 2, width: rw, height: rh, rx: radius, fill: "none",
        stroke: color, "stroke-width": rim, "stroke-dasharray": `${length} ${half - length}`,
      })) rect.setAttribute(name, String(value));
      svg.append(rect);
      // (the outline runs clockwise from the top left; a growing offset moves its dashes back:
      // counterclockwise. Offset by half a dash, all the strokes' dashes share their middle)
      const run = rect.animate(
        [{ strokeDashoffset: `${length / 2}` }, { strokeDashoffset: `${length / 2 + half}` }],
        { duration: (half / speed) * 1000, iterations: Infinity },
      );
      if (!onScreen) run.pause();
      return run;
    });
    span.replaceChildren(svg);
  }).observe(span);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    runs.forEach((run) => (onScreen ? run.play() : run.pause()));
  }, { rootMargin: "100px" }).observe(span);
}

// Every span of lights in `root`
export function runAllRimLights(root: ParentNode) {
  root.querySelectorAll<HTMLElement>(".rim-lights").forEach((span) => runRimLights(span));
}
