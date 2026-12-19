import { describe, expect, it } from "vitest";
import { hexToRgb, lookAt, lookInkRgb, themeLookId, WALL_LOOKS } from "./palettes";
import { VERTEX_SRC, wallpaperFragment } from "./shaderSource";
import { basaltStrataY } from "./wallpaperArtDark";
import { velinFoldY } from "./wallpaperArtLight";

const EXPECTED_UNIFORMS = [
  "uRes",
  "uTime",
  "uFocus",
  "uInk",
  "uWThink",
  "uWWork",
  "uWLinked",
  "uDone",
  "uDoneProg",
];

describe("desktop wallpapers (4 light + 4 distinct dark)", () => {
  it("defines 4 unique light looks and 4 unique dark looks with valid hex tokens", () => {
    expect(WALL_LOOKS).toHaveLength(4);
    const lightIds = new Set<string>(WALL_LOOKS.map((l) => l.id));
    const darkIds = new Set<string>(WALL_LOOKS.map((l) => l.darkId));
    expect(lightIds.size).toBe(4);
    expect(darkIds.size).toBe(4);
    for (const id of darkIds) {
      expect(lightIds.has(id)).toBe(false);
    }

    const hexRe = /^#[0-9a-fA-F]{6}$/;
    WALL_LOOKS.forEach((look, i) => {
      expect(look.tint.light).toMatch(hexRe);
      expect(look.tint.dark).toMatch(hexRe);
      expect(look.accent.light).toMatch(hexRe);
      expect(look.accent.dark).toMatch(hexRe);
      expect(look.ink.light).toMatch(hexRe);
      expect(look.ink.dark).toMatch(hexRe);
      expect(themeLookId(i, "light")).toBe(look.id);
      expect(themeLookId(i, "dark")).toBe(look.darkId);
      expect(lookInkRgb(look, "light")).toHaveLength(3);
      expect(lookInkRgb(look, "dark")).toHaveLength(3);
    });

    expect(hexToRgb("#FFFFFF")).toEqual([1, 1, 1]);
    expect(lookAt(-1).id).toBe("table");
    expect(lookAt(4).id).toBe("velin");
  });

  it("keeps VERTEX_SRC exported and produces pow()-free GLSL ES 1.0 for all 8 scenes", () => {
    expect(VERTEX_SRC).toContain("attribute vec2 aPos");
    expect(VERTEX_SRC).toContain("gl_Position");

    for (const look of WALL_LOOKS) {
      for (const theme of ["light", "dark"] as const) {
        const src = wallpaperFragment(look.id, theme);
        expect(src).toContain("precision highp float;");
        expect(src).not.toMatch(/\bpow\s*\(/);
        for (const uniform of EXPECTED_UNIFORMS) {
          expect(src).toContain(`uniform ${uniform === "uRes" || uniform === "uFocus" ? "vec2" : uniform === "uInk" ? "vec3" : "float"} ${uniform};`);
        }
      }
      // Dark scenes are distinct designs, not identical shader bodies.
      expect(wallpaperFragment(look.id, "dark")).not.toBe(wallpaperFragment(look.id, "light"));
    }
  });

  it("provides smooth fold and basalt strata curves matching GLSL ranges", () => {
    expect(velinFoldY(0, 0, 0)).toBeGreaterThan(velinFoldY(0, 1, 0));
    expect(velinFoldY(0, 1, 0)).toBeGreaterThan(velinFoldY(0, 2, 0));
    for (let i = 0; i < 4; i += 1) {
      expect(basaltStrataY(0, i, 0)).toBeGreaterThan(basaltStrataY(0, i + 1, 0));
    }
  });
});
