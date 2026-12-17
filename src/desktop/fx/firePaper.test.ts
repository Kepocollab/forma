import { describe, expect, it } from "vitest";
import { FIRE_FRAGMENT } from "./fireSource";
import { coverClip, HIDDEN_CLIP, revealClip } from "./burnClip";
import { paperColor } from "./burnCover";

describe("native GPU paper cover shader contract", () => {
  it("keeps the web path intact while exposing the opaque paper uniforms", () => {
    expect(FIRE_FRAGMENT).toContain("uniform float uPaper;");
    expect(FIRE_FRAGMENT).toContain("uniform vec3 uPaperCol;");
    expect(FIRE_FRAGMENT).toContain("float paperOn = step(0.5, uPaper);");
    // uPaper = 0 must reduce the composite to the original col * uFade output.
    expect(FIRE_FRAGMENT).toContain("vec4 fire = col * mix(uFade, 1.0, paperOn);");
    expect(FIRE_FRAGMENT).toContain("gl_FragColor = over(fire, paperBase);");
    // Standing sheet is opaque, burnt hole stays transparent (paperCover = 0).
    expect(FIRE_FRAGMENT).toContain("vec4(uPaperCol * coverOut, coverOut)");
    expect(FIRE_FRAGMENT).toContain("float paperCover = paperOn * edgeIn;");
  });

  it("formats reveal, consume and cover fallback clips exactly as before", () => {
    expect(revealClip("")).toBe(HIDDEN_CLIP);
    expect(revealClip("M1 2L3 4Z")).toBe('path(evenodd, "M1 2L3 4Z")');
    expect(coverClip(1280, 800, "M1 2L3 4Z")).toBe('path(evenodd, "M-40 -40H1320V840H-40ZM1 2L3 4Z")');
    expect(coverClip(1280, 800, "")).toBe('path(evenodd, "M-40 -40H1320V840H-40Z")');
  });

  it("falls back to the light/dark canvas token colors when CSS is unavailable", () => {
    expect(paperColor("light")).toEqual([0.9804, 0.9686, 0.949]);
    expect(paperColor("dark")).toEqual([0.0706, 0.0667, 0.0588]);
  });
});
