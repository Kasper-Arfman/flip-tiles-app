// The gaps of a ranked board in dark mode (skins.ts gapDarknessOf): how dark, per skin
import { describe, expect, it } from "vitest";
import { SKINS, findSkin, gapDarknessOf, lightGapOf, type Skin } from "../../src/skins";

describe("gap darkness", () => {
  it("Classic sets its own: the page's dark", () => {
    expect(gapDarknessOf(findSkin("classic"))).toBe(100);
  });

  it("every skin between white and the page's dark; mid colors dark, near-black skins lighter", () => {
    for (const skin of SKINS) {
      const darkness = gapDarknessOf(skin);
      expect(darkness).toBeGreaterThanOrEqual(0);
      expect(darkness).toBeLessThanOrEqual(100);
    }
    expect(gapDarknessOf(findSkin("lagoon"))).toBe(100); // (its dark color well above the page's)
    expect(gapDarknessOf(findSkin("venom"))).toBeLessThan(100); // (near-black: the gaps lighter)
    for (const skin of SKINS.filter((s) => s.group === "dark")) {
      expect(gapDarknessOf(skin), skin.name).toBeLessThan(100); // (all their near-blacks one lightness)
    }
  });
});

describe("light-page gaps", () => {
  it("a skin with a white gets gaps darker than the page; one without, none", () => {
    expect(lightGapOf({ zero: "#d4245a", one: "#ffffff" } as Skin)).toMatch(/^#[0-9a-f]{6}$/);
    expect(lightGapOf({ zero: "#d4245a", one: "#ffffff" } as Skin)).not.toBe("#f5f4ef");
    expect(lightGapOf(findSkin("radish"))).not.toBe("transparent");
    for (const skin of SKINS.filter((s) => s.id !== "radish")) {
      expect(lightGapOf(skin), skin.name).toBe("transparent"); // (the other skins: as before)
    }
  });
});

// The contrast of a skin's two colors with each other, and with the light page (tokens.css --paper).
// Ratios as WCAG's: (lighter + 0.05) / (darker + 0.05) of the relative luminances
const LIGHT_PAGE = "#f5f4ef";
const MIN_CONTRAST = 1.4; // one color against the light page
const MIN_PAIR_CONTRAST = 2.5; // a skin's two colors, zero against one
const MIN_PAIR_OVERRIDE: Record<string, number> = { honey: 1.3, tangerine: 2.1, sweetheart: 2.1 }; // (Honey: a yellow stays yellow at a lower contrast; Marigold, Sakura: lighter, brighter)
// The skins whose pale color may be lighter than that (Sakura: a very light pink; Honey: a yellow, which is bright)
const MIN_ONE_CONTRAST: Record<string, number> = { sweetheart: 1.25, honey: 1.25 };

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// The Monochrome skins (the dark ones are dark by design, on the dark page as on the light one)
describe("monochrome contrast", () => {
  it.each(SKINS.filter((s) => s.group === "mono").map((s) => [s.name, s] as const))("%s: its colors stand apart from each other and from the light page", (_, skin) => {
    expect(contrast(skin.zero, skin.one), "zero vs one").toBeGreaterThanOrEqual(MIN_PAIR_OVERRIDE[skin.id] ?? MIN_PAIR_CONTRAST);
    expect(contrast(skin.one, LIGHT_PAGE), "one vs light page").toBeGreaterThanOrEqual(MIN_ONE_CONTRAST[skin.id] ?? MIN_CONTRAST);
  });
});
