// The look of the tiles, in two separate parts, both found in the shop's mystery boxes, which go
// together in any combination:
//   - a skin: the tiles' two colors
//   - a shape: the outline of every tile (a heart, a paw, a flower, a strawberry, ...; or the
//     plain square)
// Together they set CSS variables on the page: --skin-zero and --skin-one (the colors), which the
// board, the level grid's mini boards and the home screen's art take their colors from, and
// --skin-shape (the shape, as a mask image, or none), which the board's tiles and the shop's
// previews take their outline from (see styles/skin.css). The other side of a tile, the "gold" one,
// is the same, mirrored left to right (--skin-shape-one; its detail and finish too), as a card
// turned over is: so a flip shows the tile turned over. Stars and the logo keep their gold and green.
//
// The hint and move marks (blue and red diamonds) have a dark edge and the replay's move badges a white
// one, so they show on any color; still, avoid a red or light blue tile color. They sit in the
// middle of the tile, so every shape covers the middle.
//
// Classic and the square are every player's from the start; the others are what the coins of the
// game buy, except the special ones (`special`, the shop's Special section): prizes, not sold and
// not in boxes (progress.ts gives them). For every star of every stage: the Completed color and
// shape; for beating Digamma (the final challenge's Solve it): the Digamma color and pattern, and
// the Cursed color and shape (`cursed`: a different one at random on every screen); for
// every bonus star: the Mastered color and shape. Completed and Mastered have a finish of their own
// (`finish`), drawn over the tiles. (A skin taken out of the game is taken out of a player's
// wallet too, when it loads: see loadProgress.)

import FINAL_TEXTURE from "./styles/screens/final-texture-red.svg?raw";

export interface Skin {
  id: string;
  name: string;
  zero: string; // the "green" tiles
  one: string; // the "gold" tiles
  group: SkinGroup; // its section in the shop
  special?: Special; // a prize: what wins it (not in boxes, not sold)
  // Drawn over the tiles of each color, under a shape's detail: SVG shapes in the 24 x 24 box
  finish?: { zero?: string; one?: string };
  // The finish drawn once, as a picture, not again for every tile at every redraw: for a finish too
  // rich to draw fast (Mastered's hundred facets). Still only: a picture doesn't animate.
  raster?: true;
  // Cursed: no colors of its own; on every screen another color at random (resolveLook)
  cursed?: true;
  // Its "gold" tiles alive, as polished metal: light turning over them, and now and then a sheen
  // (styles/skin.css, .skin-shine): in gold (Completed) or in the mastered name's blues (Mastered)
  shine?: "gold" | "blue";
  // In dark mode (theme.ts), a ranked game's board: how dark the gaps between its tiles and the band
  // round it are (ranked.css), in percent: 0 pure white, 100 the page's own dark (--night: no band
  // to see). Left out: worked out from the skin's colors, gapDarknessOf.
  gapDarkness?: number;
}

// The gaps' darkness for a skin that doesn't set it: as dark as it can be (the closer to the page,
// the calmer), while still standing apart from the darker of the skin's two colors by at least
// GAP_CONTRAST in lightness (L*, 0 black to 100 white). A skin with mid colors gets the page's own
// dark; a near-black one lighter gaps, to tell them from its dark tiles.
const NIGHT = "#22252b"; // (tokens.css --night: the dark pages' background)
const GAP_CONTRAST = 20;

function lightness(hex: string) {
  const linear = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

// (the gap's color at a darkness: the page's dark mixed into white, as ranked.css does it)
const gapColor = (darkness: number) => "#" + [1, 3, 5].map((i) => Math.round(
  (parseInt(NIGHT.slice(i, i + 2), 16) * darkness + 255 * (100 - darkness)) / 100).toString(16).padStart(2, "0")).join("");

export function gapDarknessOf(skin: Skin) {
  if (skin.gapDarkness !== undefined) return skin.gapDarkness;
  const dark = Math.min(lightness(skin.zero), lightness(skin.one));
  let darkness = 100;
  while (darkness > 0 && Math.abs(lightness(gapColor(darkness)) - dark) < GAP_CONTRAST) darkness--;
  return darkness;
}

export interface Shape {
  id: string;
  name: string;
  // The tile's outline: SVG shapes in a 24 x 24 box (what they cover is the tile, the rest is cut
  // away; holes with fill-rule evenodd). None: the square tile.
  outline?: string;
  // A two-color shape: a detail drawn over the tile in its other color (a daisy's core, a
  // strawberry's leaves, ...), SVG shapes in the same box, in `currentColor`
  detail?: string;
  special?: Special; // a prize: what wins it (not in boxes, not sold)
  // The square tile in a finished level's rim, its glimmers circling it, and now and then a sheen
  // crossing it (styles/skin.css, .rim and .sheen), in any color: a regular level's gold (the
  // Completed shape) or a bonus level's ice (the Mastered shape)
  rim?: "gold" | "ice";
  // Cursed: no outline of its own; on every screen another shape at random (resolveLook)
  cursed?: true;
}

// The prizes: what wins each (progress.ts gives them), and how the shop says so
export type Special = "complete" | "digamma" | "master";
export const SPECIAL_WON_BY: Record<Special, string> = { complete: "Every star", digamma: "Beat Digamma", master: "All bonus stars" };

export type SkinGroup = "rich" | "bright" | "dark" | "special";
export const SKIN_GROUPS: { group: SkinGroup; title: string }[] = [
  { group: "bright", title: "Colors: light & bright" },
  { group: "rich", title: "Colors: rich & sweet" },
  { group: "dark", title: "Colors: dark" },
  { group: "special", title: "Special" },
];

// --- the special colors' finishes (SVG in the 24 x 24 box) -------------------------------------
// Gold: the whole tile as a finished level's gold rim (tier.css, .level-tile.perfect): polished
// metal, light at the top left, deep further on, and light again at the far corner
// (and the same in the mastered name's blues: ranked.css, .master)
const BLUE = `<defs><linearGradient id="bl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fd6ff"/>
  <stop offset=".25" stop-color="#2a9be8"/><stop offset=".55" stop-color="#0a6fcf"/><stop offset=".8" stop-color="#0a4db0"/>
  <stop offset="1" stop-color="#1a86dc"/></linearGradient></defs><rect width="24" height="24" fill="url(#bl)"/>`;
const GOLD = `<defs><linearGradient id="au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/>
  <stop offset=".2" stop-color="#ffd24a"/><stop offset=".45" stop-color="#e3a21a"/><stop offset=".7" stop-color="#c98a12"/>
  <stop offset=".9" stop-color="#ffd24a"/><stop offset="1" stop-color="#e3a21a"/></linearGradient></defs>
  <rect width="24" height="24" fill="url(#au)"/>`;
// Mastered: a faceted face, subtle, as a diamond play button's: an irregular mesh of triangles, big and
// small, every one tilted its own way, so each catches the light differently: some near white,
// some deep, in no order, as polished metal or crystal does (no lines between them). Every facet is
// a gradient of its own, a piece of the mastered name's gradient (ranked.css, .master: #0a4db0,
// #0a86dc, #8fd6ff), running in a direction of its own, as a polished face reflects: the dark tile
// takes its pieces from the darker part of that gradient (`from` to `to`, 0 the darkest, 1 the
// lightest), the light tile from the lighter part, so each keeps one blue on the whole. Each facet
// tinted a little, towards cyan or indigo, as cut crystal splits the light. And as the name at
// rest, the stone runs from darker on the left to lighter on the right. Still: drawn once, as a
// picture (`raster`); its sheen is CSS (styles/skin.css, .sheen). (Points by hand,
// in the 24 x 24 box; light: where the facet's middle sits, -.5 at `from`, +.5 at `to`; a facet's
// gradient runs on past them, so the tiles' pieces overlap a little and reach the ends of the name's.)
const MASTER_GRADIENT: [number, string][] = [[0, "#0a4db0"], [0.5, "#0a86dc"], [1, "#8fd6ff"]];
// (the mastered name's color at t, 0 to 1)
const masterColor = (t: number) => {
  const at = Math.min(1, Math.max(0, t));
  const k = MASTER_GRADIENT.findIndex(([offset]) => offset >= at);
  if (k <= 0) return MASTER_GRADIENT[0][1];
  const [[o0, c0], [o1, c1]] = [MASTER_GRADIENT[k - 1], MASTER_GRADIENT[k]];
  const u = (at - o0) / (o1 - o0);
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [rgb(c0), rgb(c1)];
  return `#${a.map((x, i) => Math.round(x + (b[i] - x) * u).toString(16).padStart(2, "0")).join("")}`;
};
const gem = (from: number, to: number) => {
  type Point = [number, number];
  const cuts: [Point[], number][] = [
    [[[1, 1], [8, 1], [6, 6]], 0.5], [[[8, 1], [13, 4.5], [6, 6]], 0.15], [[[8, 1], [15.5, 1], [13, 4.5]], 0.35],
    [[[15.5, 1], [23, 1], [19, 8.5]], -0.1], [[[15.5, 1], [19, 8.5], [13, 4.5]], 0.45], [[[23, 1], [23, 7], [19, 8.5]], 0.2],
    [[[1, 1], [6, 6], [1, 9]], 0.05], [[[1, 9], [6, 6], [4.5, 14.5]], -0.3], [[[6, 6], [10.5, 11], [4.5, 14.5]], 0.3],
    [[[6, 6], [13, 4.5], [10.5, 11]], -0.15], [[[13, 4.5], [19, 8.5], [10.5, 11]], 0.55], [[[10.5, 11], [19, 8.5], [16, 14]], -0.05],
    [[[19, 8.5], [23, 7], [23, 16]], -0.35], [[[19, 8.5], [23, 16], [16, 14]], 0.25], [[[1, 9], [4.5, 14.5], [1, 17]], 0.4],
    [[[4.5, 14.5], [10.5, 11], [11, 19]], -0.2], [[[10.5, 11], [16, 14], [11, 19]], 0.2], [[[16, 14], [23, 16], [19.5, 19]], 0.45],
    [[[16, 14], [19.5, 19], [11, 19]], -0.4], [[[1, 17], [4.5, 14.5], [6.5, 23]], 0.1], [[[4.5, 14.5], [11, 19], [6.5, 23]], 0.5],
    [[[1, 17], [6.5, 23], [1, 23]], -0.25], [[[6.5, 23], [11, 19], [17, 23]], 0.05], [[[11, 19], [19.5, 19], [17, 23]], -0.3],
    [[[19.5, 19], [23, 16], [23, 23]], 0.15], [[[19.5, 19], [23, 23], [17, 23]], -0.45],
  ];
  // (finer: each cut split in four at its edges' middles, each middle moved a little, the same way
  // for both triangles on the edge so no gap opens, and along the edge only at the box's border;
  // each piece's light near its cut's, a little off it its own way)
  const JITTER = 0.8; // (how far a middle moves, either way)
  const VARIATION = 0.1; // (how far a piece's light lies off its cut's, either way)
  const noise = (x: number, y: number, seed: number) => {
    const h = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1;
  };
  const middle = ([ax, ay]: Point, [bx, by]: Point): Point => {
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    const onBorder = (v: number) => v === 1 || v === 23;
    return [onBorder(x) ? x : x + noise(x, y, 1) * JITTER, onBorder(y) ? y : y + noise(x, y, 2) * JITTER];
  };
  const facets: [Point[], number][] = cuts.flatMap(([[a, b, c], light]) => {
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as Point[][];
  }).map((pts, j) => [pts, cuts[Math.floor(j / 4)][1] + (((j * 0.618034) % 1) * 2 - 1) * VARIATION]);
  const HUE_STRENGTH = 0.22; // (the most a facet is tinted)
  const TEXTURE = 0.4; // (the facets over the tile's even blue: a texture, not a mosaic)
  const CONTRAST = 0.4; // (how far apart the facets' own places in the gradient lie)
  const SPREAD = 0.25; // (how far the gradient runs across one facet, either way of its own light)
  const path = (pts: Point[]) => `M${pts.map((p) => p.join(" ")).join("L")}z`;
  // (a stop of light v: -.5 at `from`, +.5 at `to`, and on past them)
  const at = (v: number) => masterColor(from + (to - from) * (0.5 + v));
  const stop = (offset: number, v: number) => `<stop offset="${offset}" stop-color="${at(v)}"/>`;
  // (each facet's direction: the golden angle on from the one before, so no two neighbours agree)
  const gradients = facets.map(([, light], i) => {
    const angle = (i * 137.5 * Math.PI) / 180;
    const [dx, dy] = [Math.cos(angle) / 2, Math.sin(angle) / 2];
    return `<linearGradient id="f${i}" x1="${(0.5 - dx).toFixed(3)}" y1="${(0.5 - dy).toFixed(3)}" x2="${(0.5 + dx).toFixed(3)}" y2="${(0.5 + dy).toFixed(3)}">
      ${stop(0, light * CONTRAST + SPREAD)}${stop(0.55, light * CONTRAST)}${stop(1, light * CONTRAST - SPREAD)}</linearGradient>`;
  }).join("");
  return `<defs>${gradients}
    <linearGradient id="run" x1="0" x2="1"><stop offset="0" stop-color="${at(-0.5)}" stop-opacity=".3"/>
      <stop offset=".5" stop-color="${at(-0.5)}" stop-opacity="0"/><stop offset=".5" stop-color="${at(0.5)}" stop-opacity="0"/>
      <stop offset="1" stop-color="${at(0.5)}" stop-opacity=".3"/></linearGradient></defs>
    <rect width="24" height="24" fill="${at(0)}"/><g opacity="${TEXTURE}">
    ${facets.map(([pts], i) => `<path d="${path(pts)}" fill="url(#f${i})"/>`).join("")}</g>
    ${facets.map(([pts], i) => {
      // (and its hue: a tint of its own, towards cyan or towards indigo, as cut crystal splits the
      // light; in no order: the golden ratio's steps. Over the texture's fade, so the hue shows more
      // than the light does)
      const t = ((i * 0.618) % 1) * 2 - 1;
      return `<path d="${path(pts)}" fill="${t > 0 ? "#00c8e0" : "#4a3cd8"}" fill-opacity="${(Math.abs(t) * HUE_STRENGTH).toFixed(3)}"/>`;
    }).join("")}
    <rect width="24" height="24" fill="url(#run)"/>`;
};

export const DEFAULT_SKIN = "classic";
export const SQUARE = "square";

export const SKINS: Skin[] = [
  { id: "classic", name: "Classic", zero: "#2e9e4f", one: "#e3a21a", group: "bright", gapDarkness: 100 },


  // Light & bright: two colors
  { id: "lagoon", name: "Lagoon", zero: "#13838f", one: "#e9c46a", group: "bright" },
  { id: "berry", name: "Berry", zero: "#7d3c98", one: "#f4a259", group: "bright" },
  { id: "graphite", name: "Graphite", zero: "#3b3f46", one: "#e8e2d6", group: "bright" },
  { id: "cocoa", name: "Cocoa", zero: "#6b4226", one: "#f1d3a1", group: "bright" },
  { id: "blossom", name: "Blossom", zero: "#3d7a5c", one: "#f5b8c8", group: "bright" },


  // Rich & sweet
  { id: "kitty", name: "Lilac", zero: "#4a3b6b", one: "#ffc2d9", group: "rich" },
  { id: "puppy", name: "Denim", zero: "#3e6fb0", one: "#ffd9a8", group: "rich" },
  { id: "sakura", name: "Plum", zero: "#5e3550", one: "#ffb7c9", group: "rich" },
  { id: "sweetheart", name: "Raspberry", zero: "#c2185b", one: "#ffe1ec", group: "rich" },
  { id: "starry", name: "Starlight", zero: "#1b2352", one: "#ffd75e", group: "rich" },
  { id: "galaxy", name: "Nebula", zero: "#24124a", one: "#b9a4ff", group: "rich" },
  { id: "frost", name: "Ice", zero: "#1f4e79", one: "#e3f2ff", group: "rich" },
  { id: "forest", name: "Moss", zero: "#1e4d2b", one: "#a8d672", group: "rich" },
  { id: "spooky", name: "Pumpkin", zero: "#2a1a3a", one: "#ff7a1a", group: "rich" },
  // { id: "aquarium", name: "Reef", zero: "#0b5d8a", one: "#7fe3d6", group: "rich" },
  { id: "watermelon", name: "Melon", zero: "#2e8b3d", one: "#ff5d73", group: "rich" },


  // Dark: a near-black, tinted a little towards its partner, with one strong color
  { id: "carbon", name: "Bumblebee", zero: "#17191d", one: "#ffd21f", group: "dark" }, // (black and yellow)
  { id: "venom", name: "Venom", zero: "#111612", one: "#39d67a", group: "dark" },
  { id: "amethyst", name: "Amethyst", zero: "#16131c", one: "#9d6bff", group: "dark" },
  // { id: "abyss", name: "Abyss", zero: "#10171a", one: "#22b8b0", group: "dark" },
  { id: "blaze", name: "Blaze", zero: "#161412", one: "#ff8a1f", group: "dark" },
  { id: "cyber", name: "Cyber", zero: "#130f19", one: "#e040b0", group: "dark" },
  { id: "commando", name: "Commando", zero: "#171a14", one: "#8f9d3f", group: "dark" },
  { id: "steel", name: "Steel", zero: "#15181c", one: "#8796a8", group: "dark" },

  // Special: prizes. Cursed (its own colors never show; the shop shows nine colors in its place);
  // the final challenge's own: blood red and black (styles/screens/final.css, .final-tiles);
  // Completed (Gold Rush once, still its id): black, and gold flowing; Mastered: the same in blue:
  // blue-black, and the mastered name's blues flowing (ranked.css, .master), the same lights
  // drifting over them
  { id: "cursed", name: "Cursed", zero: "#2a1a33", one: "#7d3c98", group: "special", special: "digamma", cursed: true },
  { id: "devil", name: "Digamma", zero: "#161013", one: "#b3121f", group: "special", special: "digamma" },
  { id: "gold-rush", name: "Completed", zero: "#141414", one: "#e3a21a", group: "special", special: "complete",
    finish: { one: GOLD }, shine: "gold" },
  { id: "mastered", name: "Mastered", zero: "#0a1124", one: "#0a7fd6", group: "special", special: "master",
    finish: { one: BLUE }, shine: "blue" },
];

// The mastered name's faceted blues (gem): not a color to put on, but the home screen's, once the
// game is mastered (home.ts: the title's tiles, the leaderboard button), dark and light, the light
// one mirrored as a tile's other side; as pictures, drawn once (raster)
export const masteredFaces = () => ({
  zero: rasterImage(gem(-0.12, 0.62), "#8fd6ff"),
  one: rasterImage(turned(gem(0.55, 1)), "#0a4db0"),
});

// The final challenge's cobblestones (scripts/make-final-texture.mjs, its 100 x 100 tile), faint,
// in the tile's other color: darker on a light tile, tinted on a dark one, as on the final's board
const COBBLES = `<g transform="scale(0.24)"><path d="${FINAL_TEXTURE.match(/ d="([^"]+)"/)![1]}" fill="none"
  stroke="currentColor" stroke-opacity="0.12" stroke-width="2.4" stroke-linejoin="round"/></g>`;

// --- the shapes -----------------------------------------------------------------------------
// Each fills most of its 24 x 24 box, so the tile stays easy to tap, and covers the middle,
// where the marks go.

const circle = (cx: number, cy: number, r: number) =>
  `<circle cx="${+cx.toFixed(2)}" cy="${+cy.toFixed(2)}" r="${r}"/>`;

// n round petals at distance d around the middle, with a heart of radius `heart`
const petals = (n: number, d: number, r: number, heart: number) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2;
    return circle(12 + d * Math.cos(a), 12 + d * Math.sin(a), r);
  }).join("") + circle(12, 12, heart);

// A hole for an eye or a seed: an ellipse, drawn the other way round (for fill-rule evenodd)
const hole = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;

// n narrow pointed petals around the middle, from distance `from` out to the edge of the box
// (each petal: from inside the core up to its tip at the top, out along one curve and back along
// its mirror image, then turned into place)
const rays = (n: number, from: number) => {
  const base = 13 - from; // (a little inside the core, so petal and core join)
  const bulge = 10 - from; // (how high the petal is widest)
  return Array.from({ length: n }, (_, i) =>
    `<path d="M12 ${base}C10 ${bulge} 10.6 2 12 .4C13.4 2 14 ${bulge} 12 ${base}z"
      transform="rotate(${(360 / n) * i} 12 12)"/>`).join("");
};

// The heart, in the 24 x 24 box
const HEART = "M12 22.6S.6 15.8.6 8.3A5.8 5.8 0 0 1 12 5.5a5.8 5.8 0 0 1 11.4 2.8c0 7.5-11.4 14.3-11.4 14.3z";

// (the strawberry's leaves: part of its outline, and its detail, so they are in the other color)
const STRAWBERRY_LEAVES = "M12 7.2L8.6.8 12 3.6 15.4.8zM12 6.6L3.2 3.4l6.6.4zM12 6.6l8.8-3.2-6.6.4z";

export const SHAPES: Shape[] = [
  { id: SQUARE, name: "Square" },
  // (a shine at the top left)
  { id: "round", name: "Bubble", outline: circle(12, 12, 11.5),
    detail: `<ellipse cx="6.8" cy="6.8" rx="2.6" ry="1.6" transform="rotate(-45 6.8 6.8)" fill="currentColor"/>` },
  // (a smaller heart inside, as a line)
  { id: "heart", name: "Heart",
    outline: `<path d="${HEART}"/>`,
    detail: `<path d="${HEART}" transform="translate(12 13) scale(0.56) translate(-12 -13)" stroke="currentColor"
      stroke-width="2.3" stroke-linejoin="round" fill="none"/>` },
  { id: "paw", name: "Paw",
    outline: `<ellipse cx="12" cy="15.6" rx="7" ry="6.4"/>` +
      circle(3.9, 8.6, 2.9) + circle(8.9, 3.6, 3.1) + circle(15.1, 3.6, 3.1) + circle(20.1, 8.6, 2.9) },
  // Two flowers, told apart by their petals: five big round ones and a small core, or twelve
  // narrow pointed ones around a big core
  { id: "flower", name: "Flower", outline: petals(5, 6.4, 5.4, 6), detail: `<circle cx="12" cy="12" r="3" fill="currentColor"/>` },
  { id: "daisy", name: "Daisy", outline: rays(12, 5.4) + circle(12, 12, 5.4),
    detail: `<circle cx="12" cy="12" r="4.6" fill="currentColor"/>` },
  { id: "star", name: "Star",
    outline: `<path d="M12 .6l3.5 7.2 7.9 1.1-5.7 5.6 1.4 7.9L12 18.6l-7.1 3.8 1.4-7.9L.6 8.9l7.9-1.1z"/>` },
  // (its seeds are little holes; its leaves, a crown on top, in the other color)
  { id: "strawberry", name: "Strawberry",
    outline: `<path fill-rule="evenodd" d="M12 23.4C6.6 21 1.6 15.3 1.6 10.2c0-3 2.4-4.6 5-4.6 2.1 0 3.6.8 5.4.8s3.3-.8 5.4-.8c2.6 0 5 1.6 5 4.6 0 5.1-5 10.8-10.4 13.2z
      ${hole(7.9, 10.2, 0.8, 1.1)}${hole(16.1, 10.2, 0.8, 1.1)}${hole(8.5, 15.6, 0.8, 1.1)}${hole(15.5, 15.6, 0.8, 1.1)}
      ${hole(12, 19, 0.8, 1.1)}"/><path d="${STRAWBERRY_LEAVES}"/>`,
    detail: `<path d="${STRAWBERRY_LEAVES}" fill="currentColor"/>` },
  // (its eyes are holes; the inside of its ears and its nose in the other color)
  { id: "kitty", name: "Kitty",
    outline: `<path fill-rule="evenodd" d="M2.8 9.2L4.6 1.6l5 4.4h4.8l5-4.4 1.8 7.6c1.2 1.8 1.8 3.6 1.8 5.4 0 5.4-4.8 8.4-11 8.4S1 20 1 14.6c0-1.8.6-3.6 1.8-5.4z
      ${hole(7.6, 13.4, 1.5, 1.7)}${hole(16.4, 13.4, 1.5, 1.7)}"/>`,
    detail: `<path d="M4.6 7.4l.9-3.6 2.6 2.4zM19.4 7.4l-.9-3.6-2.6 2.4zM10.6 16.4h2.8L12 18z" fill="currentColor"/>` },
  { id: "ghost", name: "Ghost",
    outline: `<path fill-rule="evenodd" d="M3.2 23V11.2a8.8 8.8 0 0 1 17.6 0V23l-2.9-2.2-2.9 2.2-3-2.2-3 2.2-2.9-2.2z
      ${hole(8.8, 11.2, 1.7, 2)}${hole(15.2, 11.2, 1.7, 2)}"/>` },
  // (its vein in the other color)
  { id: "leaf", name: "Leaf", outline: `<path d="M1.5 22.5C1.5 9.5 9.5 1.5 22.5 1.5c0 13-8 21-21 21z"/>`,
    detail: `<path d="M3.5 20.5L18.5 5.5M8 16v-4.6M12 12V7.4M8 16h4.6M12 12h4.6" stroke="currentColor" stroke-width="1.2"
      stroke-linecap="round" fill="none"/>` },
  // (three jewels on its band)
  { id: "crown", name: "Crown", outline: `<path d="M.8 6.5l6 5.4L12 2l5.2 9.9 6-5.4-2.4 15.4H3.2z"/>`,
    detail: circle(7, 17.6, 1.5).replace("/>", ` fill="currentColor"/>`) +
      `<path d="M12 15.6l1.8 2-1.8 2-1.8-2z" fill="currentColor"/>` + circle(17, 17.6, 1.5).replace("/>", ` fill="currentColor"/>`) },
  // (a smaller hexagon inside, as a line)
  { id: "hexagon", name: "Honeycomb", outline: `<path d="M12 .5l10 5.75v11.5L12 23.5 2 17.75V6.25z"/>`,
    detail: `<path d="M12 4.6l6.4 3.7v7.4L12 19.4l-6.4-3.7V8.3z" stroke="currentColor" stroke-width="1.3" fill="none"
      stroke-linejoin="round"/>` },
  // (Cursed: another shape on every screen; the shop shows nine shapes in its place)
  { id: "cursed", name: "Cursed", special: "digamma", cursed: true },
  // (the square tile, with the final's cobblestones on it)
  { id: "devil", name: "Digamma", detail: COBBLES, special: "digamma" },
];

// Taken out of the game (not in SHAPES: not in the shop, never won; a save that had one on shows
// the square, findShape), kept for later: the square tile in a finished level's rim, its glimmers
// circling, and its sheen (styles/skin.css, .skin-rim): gold, for every star of every stage; ice,
// for every bonus star. To bring them back: put them at the end of SHAPES.
export const RETIRED_SHAPES: Shape[] = [
  { id: "completed", name: "Completed", rim: "gold", special: "complete" },
  { id: "mastered", name: "Mastered", rim: "ice", special: "master" },
];

export const findSkin = (id: string) => SKINS.find((s) => s.id === id) ?? SKINS[0];
export const findShape = (id: string) => SHAPES.find((s) => s.id === id) ?? SHAPES[0];

// SVG shapes in the 24 x 24 box as a CSS image, `currentColor` being `color`
const svgImage = (shapes: string, color: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" color="${color}" fill="${color}">${shapes}</svg>`
      .replace(/\s+/g, " "),
  ).replace(/'/g, "%27")}")`;

// A shape as a CSS mask image (black where the tile is)
const shapeImage = (outline: string) => svgImage(outline, "#000");

// A whole look: a skin and a shape (by id)
export interface Look { skin: string; shape: string }

// (a tile's other side: mirrored left to right, the tile turned over)
const turned = (shapes: string) => `<g transform="matrix(-1 0 0 1 24 0)">${shapes}</g>`;

// A finish as a picture (Skin.raster): drawn from its SVG once, on a canvas, RASTER_SIZE pixels a
// side (sharp on the biggest tiles: about 100 CSS pixels on a tablet, at 2 to 3 pixels each). Until
// it is drawn, the SVG itself; when it is, the page's look is put on again, now with the picture.
const RASTER_SIZE = 288;
const rasters = new Map<string, string | null>(); // (SVG → the picture's CSS image; null: being drawn)
let applied: Look | undefined; // (the page's look, applySkin)

const rasterImage = (shapes: string, color: string) => {
  const svg = svgImage(shapes, color);
  const done = rasters.get(svg);
  if (done) return done;
  if (done === undefined) {
    rasters.set(svg, null);
    void drawRaster(shapes, color).then((picture) => {
      rasters.set(svg, picture);
      if (applied) applySkin(applied);
    });
  }
  return svg;
};

async function drawRaster(shapes: string, color: string) {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${RASTER_SIZE}" height="${RASTER_SIZE}" color="${color}" fill="${color}">${shapes}</svg>`,
  )}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = RASTER_SIZE;
  canvas.getContext("2d")!.drawImage(image, 0, 0, RASTER_SIZE, RASTER_SIZE);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("a finish couldn't be drawn as a picture"))), "image/png"));
  return `url("${URL.createObjectURL(blob)}")`;
}

// The CSS variables of a look: the skin's colors, the shape (none for the square), and over the
// tiles of each color (none if nothing): a two-color shape's detail, in the other color, on top of
// a special color's finish
export function skinVariables(look: Look): Record<string, string> {
  // (Cursed: what the page has on now, so the shop's previews agree with it; one at random only
  // where the page has nothing yet)
  const real = resolveLook(look, applied);
  const skin = findSkin(real.skin);
  const shape = findShape(real.shape);
  // (the "gold" side: all of it mirrored left to right, the tile turned over)
  const over = (detailColor: string, finish: string | undefined, side: (shapes: string) => string) =>
    [shape.detail && svgImage(side(shape.detail), detailColor),
      finish && (skin.raster ? rasterImage(side(finish), detailColor) : svgImage(side(finish), detailColor))]
      .filter(Boolean).join(", ") || "none";
  const same = (shapes: string) => shapes;
  return {
    "--skin-zero": skin.zero,
    "--skin-one": skin.one,
    "--skin-gap-darkness": `${gapDarknessOf(skin)}%`,
    "--skin-shape": shape.outline ? shapeImage(shape.outline) : "none",
    "--skin-shape-one": shape.outline ? shapeImage(turned(shape.outline)) : "none",
    "--skin-detail-zero": over(skin.one, skin.finish?.zero, same),
    "--skin-detail-one": over(skin.zero, skin.finish?.one, turned),
  };
}

// The variables as a style attribute's text (for a preview in that look)
export const skinStyle = (look: Look) =>
  Object.entries(skinVariables(look)).map(([name, value]) => `${name}: ${value}`).join("; ")
    .replace(/"/g, "&quot;");

// Put the page in a look
export function applySkin(look: Look) {
  applied = resolveLook(look); // (so the same look stays, when its picture is ready)
  for (const [name, value] of Object.entries(skinVariables(applied))) {
    document.documentElement.style.setProperty(name, value);
  }
  // (a shape with a rim: its tiles show it, styles/skin.css)
  const rim = findShape(applied.shape).rim;
  document.documentElement.classList.toggle("skin-rim", rim !== undefined);
  document.documentElement.classList.toggle("rim-gold", rim === "gold");
  // (a skin whose "gold" tiles shine: styles/skin.css)
  const shine = findSkin(applied.skin).shine;
  document.documentElement.classList.toggle("skin-shine", shine !== undefined);
  document.documentElement.classList.toggle("shine-blue", shine === "blue");
}

// A look with Cursed in it (Skin.cursed, Shape.cursed): a color, or a shape, picked at random in
// its place, from all the ones not special (as the final challenge's warm-ups do: final.ts), or
// `now`'s (the page's look), if given; the rest as it is
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
export function resolveLook(look: Look, now?: Look): Look {
  return {
    skin: findSkin(look.skin).cursed ? now?.skin ?? pick(SKINS.filter((k) => !k.special)).id : look.skin,
    shape: findShape(look.shape).cursed ? now?.shape ?? pick(SHAPES.filter((k) => !k.special)).id : look.shape,
  };
}
export const isCursed = (look: Look) => findSkin(look.skin).cursed === true || findShape(look.shape).cursed === true;

// The shop's preview of Cursed: nine different colors, or nine different shapes, one a tile (from
// the ones not special, spread over the list; shapes: only ones with an outline). With the other
// Cursed on too (`both`): both previews the same nine, each tile its own color and its own shape.
export function cursedPreview(kind: "skin" | "shape", both = false) {
  const spread = <T>(list: T[]) => [...Array(9)].map((_, i) => list[Math.floor((i * list.length) / 9)]);
  const style = (css: string) => css.replace(/"/g, "&quot;");
  const colors = spread(SKINS.filter((k) => !k.special)).map((k, i) => `background-color: ${i % 2 ? k.zero : k.one}; background-image: none`);
  const shapes = spread(SHAPES.filter((k) => !k.special && k.outline)).map((k, i) => {
    const mask = shapeImage(k.outline!);
    return `-webkit-mask-image: ${mask}; mask-image: ${mask}; background-color: var(${i % 2 ? "--skin-zero" : "--skin-one"}); background-image: none`;
  });
  const tiles = both ? shapes.map((s, i) => `${s}; ${colors[i]}`) : kind === "skin" ? colors : shapes;
  return `<div class="skin-preview" aria-hidden="true">${tiles.map((t) => `<span style="${style(t)}"></span>`).join("")}</div>`;
}
