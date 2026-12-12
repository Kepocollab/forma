import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const tokens = readFileSync(new URL("../../styles/tokens.css", import.meta.url), "utf8");

// Check the opaque pairs in the source of truth. This complements the
// browser checks; transparency, clipping and focus still need real rendering.
function luminance(css: string, token: string) {
  const match = new RegExp("--" + token + ":\\s*#([0-9a-f]{6});", "i").exec(css);
  if (!match?.[1]) throw new Error("Missing opaque color --" + token);
  const channel = (offset: number) => {
    const v = Number.parseInt(match[1]!.slice(offset, offset + 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  };
  return .2126 * channel(0) + .7152 * channel(2) + .0722 * channel(4);
}

describe("Legibility on the canvas, elevated panels, wells and hover", () => {
  const [light, dark] = tokens.split(":root.dark,");
  for (const [theme, css] of [["light", light], ["dark", dark]] as const) {
    it(theme + ": text clears 4.5:1; control edges and ink marks clear 3:1", () => {
      if (!css) throw new Error("Missing theme: " + theme);
      const roles = [
        ["fg", 4.5], ["fg-muted", 4.5], ["control-edge", 3],
        ["ink-amber", 3], ["ink-iris", 3], ["ink-steel", 3], ["ink-teal", 3],
      ] as const;
      for (const bg of ["bg-canvas", "surface", "surface-alt", "surface-hover"]) {
        for (const [fg, min] of roles) {
          const a = luminance(css, fg), b = luminance(css, bg);
          const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
          expect(ratio, fg + " on " + bg).toBeGreaterThanOrEqual(min);
        }
      }
    });
  }
});
