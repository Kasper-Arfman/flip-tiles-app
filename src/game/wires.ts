// The wires over a solved board: golden lines that light up from start to end, as if a signal
// runs through them, with a bright pulse at the front, over-bright at first, and then settle into
// a faint steady line (like the writing on the ring in Lord of the Rings). A wire starts when the
// light wave reaches the row where it begins.
//
// Drawn on a <canvas>, frame by frame. They used to be SVG lines with an animated dash, but a
// phone repaints the whole SVG on the main thread for every frame of that, and the animation
// stuttered (about 40 late frames on the Solved animation page, for the wires alone and for the glow alone).
// A canvas costs a few dozen line strokes per frame: nothing.

// The pattern that emerges in a solved board: plus signs, the shape of a flip, tiling the plane.
// Pluses fit together without gaps when their centers are the cells (x, y) with x + 2y a
// multiple of 5. The board is 10 x 10 cells (a cell is half a tile). The borders between the
// pluses are drawn as wires: long lines that start at the board's edge, as high up as possible,
// and run on, preferably down or to the right, towards the other side.
const CELLS = 10;
type Point = [number, number];
const WIRES: Point[][] = (() => {
  const mod = (a: number, m: number) => ((a % m) + m) % m;
  const plusOf = (x: number, y: number) => {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (mod(x - dx + 2 * (y - dy), 5) === 0) return `${x - dx},${y - dy}`;
    }
    throw new Error("every cell belongs to a plus");
  };
  const edgeKey = (a: Point, b: Point) => [a.join(","), b.join(",")].sort().join("|");
  // The unit edges between cells of different pluses, inside the board (not on its rim)
  const edges = new Set<string>();
  for (let x = 0; x < CELLS; x++) {
    for (let y = 0; y < CELLS; y++) {
      if (x + 1 < CELLS && plusOf(x, y) !== plusOf(x + 1, y)) edges.add(edgeKey([x + 1, y], [x + 1, y + 1]));
      if (y + 1 < CELLS && plusOf(x, y) !== plusOf(x, y + 1)) edges.add(edgeKey([x, y + 1], [x + 1, y + 1]));
    }
  }
  const used = new Set<string>();
  const freeSteps = (p: Point): Point[] => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Point[])
    .map(([dx, dy]): Point => [p[0] + dx, p[1] + dy])
    .filter((q) => edges.has(edgeKey(p, q)) && !used.has(edgeKey(p, q)));
  const onRim = (p: Point) => p[0] === 0 || p[1] === 0 || p[0] === CELLS || p[1] === CELLS;
  const corners: Point[] = [];
  for (let x = 0; x <= CELLS; x++) for (let y = 0; y <= CELLS; y++) corners.push([x, y]);
  const wires: Point[][] = [];
  while (used.size < edges.size) {
    // Start on the rim if possible, as high up (then as far left) as possible
    const start = corners.filter((c) => freeSteps(c).length)
      .sort((a, b) => Number(onRim(b)) - Number(onRim(a)) || a[1] - b[1] || a[0] - b[0])[0];
    const wire: Point[] = [start];
    let at = start;
    let dir: Point | null = null;
    for (let steps = freeSteps(at); steps.length; steps = freeSteps(at)) {
      // Down or to the right first, then straight on rather than turning
      const score = (q: Point) => 2 * (q[0] - at[0] + q[1] - at[1]) +
        (dir && q[0] - at[0] === dir[0] && q[1] - at[1] === dir[1] ? 1 : 0);
      const next = steps.sort((a, b) => score(b) - score(a))[0];
      used.add(edgeKey(at, next));
      dir = [next[0] - at[0], next[1] - at[1]];
      wire.push(next);
      at = next;
    }
    wires.push(wire);
  }
  return wires;
})();

// Signals travel at the same speed in every wire, one cell edge every WIRE_STEP
const WIRE_STEP = 110; // ms
const PULSE = 0.04; // the pulse's length, as a share of its wire
const BRIGHT = 0.9; // a wire's opacity while its signal runs...
const FAINT = 0.35; // ...and once it has settled

// The look (widths in cells, half a tile; a cell is about 40px on a 400px board). The glow is each
// line again, under it, wide and faint in orange.
const WIRE = { color: "255, 243, 196", width: 0.04 };
const WIRE_GLOW = { color: "255, 170, 60", alpha: 0.45, width: 0.16 };
const PULSE_LINE = { color: "255, 255, 255", width: 0.09 };
const PULSE_GLOW = { color: "255, 170, 60", alpha: 0.6, width: 0.22 };

// Slow motion for the animation pages (src/dev/animations/harness.ts): the wires at this speed
export const wireClock = { speed: 1 };

export interface WireTiming {
  delay: number; // ms until the light wave starts (the tiles have turned over)
  waveLength: number; // ms the wave takes from the top row to the bottom one
  lightTime: number; // ms one tile's flash takes; a wire starts halfway through it
  settleTime: number; // ms a wire takes to cool from over-bright to faint
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => x * x * (3 - 2 * x);

// The part of the wire from share a to share b of its length (every step is one cell long)
function trace(ctx: CanvasRenderingContext2D, wire: Point[], a: number, b: number) {
  const steps = wire.length - 1;
  const at = (s: number): Point => {
    const d = s * steps, i = Math.min(Math.floor(d), steps - 1), f = d - i;
    return [wire[i][0] + (wire[i + 1][0] - wire[i][0]) * f, wire[i][1] + (wire[i + 1][1] - wire[i][1]) * f];
  };
  ctx.beginPath();
  ctx.moveTo(...at(a));
  for (let i = Math.floor(a * steps) + 1; i < b * steps; i++) ctx.lineTo(...wire[i]);
  ctx.lineTo(...at(b));
}

function stroke(ctx: CanvasRenderingContext2D, look: { color: string; width: number; alpha?: number }, opacity: number) {
  ctx.strokeStyle = `rgba(${look.color}, ${(look.alpha ?? 1) * opacity})`;
  ctx.lineWidth = look.width;
  ctx.stroke();
}

// Plays the wires on the canvas; returns a function that stops them and clears the canvas
export function playWires(canvas: HTMLCanvasElement, timing: WireTiming): () => void {
  const ctx = canvas.getContext("2d")!;
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(canvas.width / CELLS, 0, 0, canvas.height / CELLS, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const wires = WIRES.map((wire) => ({
    wire,
    start: timing.delay + timing.lightTime / 2 + (wire[0][1] / CELLS) * timing.waveLength,
    time: (wire.length - 1) * WIRE_STEP,
  }));
  const end = Math.max(...wires.map((w) => w.start + w.time)) + timing.settleTime;

  // One frame, `t` ms after the board was solved
  const frame = (t: number) => {
    ctx.clearRect(0, 0, CELLS, CELLS);
    for (const { wire, start, time } of wires) {
      const since = t - start;
      if (since <= 0) continue;
      const drawn = clamp(since / time);
      const opacity = since <= time ? BRIGHT : BRIGHT + (FAINT - BRIGHT) * easeInOut(clamp((since - time) / timing.settleTime));
      trace(ctx, wire, 0, drawn);
      stroke(ctx, WIRE_GLOW, opacity);
      stroke(ctx, WIRE, opacity);
      if (since < time) {
        // The pulse: its front runs a pulse's length past the end, so it slides off; it goes out
        // over the last tenth
        const front = drawn * (1 + PULSE);
        const p = drawn < 0.9 ? 1 : 1 - (drawn - 0.9) / 0.1;
        trace(ctx, wire, clamp(front - PULSE), clamp(front));
        stroke(ctx, PULSE_GLOW, p);
        stroke(ctx, PULSE_LINE, p);
      }
    }
  };

  // Without animations: the settled wires at once
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    frame(Infinity);
    return () => ctx.clearRect(0, 0, CELLS, CELLS);
  }

  let t = 0;
  let last = performance.now();
  let id = 0;
  const tick = (now: number) => {
    t += (now - last) * wireClock.speed;
    last = now;
    frame(t);
    if (t < end) id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(id);
    ctx.clearRect(0, 0, CELLS, CELLS);
  };
}
