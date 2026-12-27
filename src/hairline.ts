// A thin line's thickness in whole screen pixels (--hairline, about 1.4 CSS px): a line of 1.4px
// covers 1 or 2 of the screen's pixels depending on where it lands (its edges are rounded to the
// pixels), so the same line looks thicker in one row than in the next. A whole number of the
// screen's own pixels is the same everywhere. (A tester's underline, ranked.css.) Again when the
// pixel density changes (zoom, another screen).
const THICKNESS = 1.4; // CSS px, about

export function setHairline() {
  const dpr = window.devicePixelRatio || 1;
  const pixels = Math.max(1, Math.round(THICKNESS * dpr));
  document.documentElement.style.setProperty("--hairline", `${pixels / dpr}px`);
  matchMedia(`(resolution: ${dpr}dppx)`).addEventListener("change", setHairline, { once: true });
}
