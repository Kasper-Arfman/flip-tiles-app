// The gaps of a ranked board in dark mode (skins.ts gapDarknessOf): how dark, per skin
import { describe, expect, it } from "vitest";
import { SKINS, findSkin, gapDarknessOf } from "../src/skins";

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
    expect(gapDarknessOf(findSkin("graphite"))).toBeLessThan(gapDarknessOf(findSkin("venom")));
  });
});
