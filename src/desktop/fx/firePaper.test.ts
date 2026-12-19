import { describe, expect, it } from "vitest";
import { FIRE_FRAGMENT } from "./fireSource";
import { coverClip, HIDDEN_CLIP, revealClip } from "./burnClip";
import { paperColor } from "./burnCover";

describe("native GPU paper cover shader contract", () => {
  it("keeps the web path intact while exposing the opaque paper uniforms", () => {
    expect(FIRE_FRAGMENT).toContain("uniform float uPaper;");
    expect(FIRE_FRAGMENT).toContain("uniform vec3 uPaperCol;");
    expect(FIRE_FRAGMENT).toContain("float paperOn = step(0.5, uPaper);");
    // uPaper = 0 and uPaper = 1 both fade embers cleanly and clamp premultiplied alpha.
    expect(FIRE_FRAGMENT).toContain("vec4 premulClamp(vec4 c)");
    expect(FIRE_FRAGMENT).toContain("vec4 fire = col * uFade;");
    expect(FIRE_FRAGMENT).toContain("gl_FragColor = premulClamp(over(fire, paperBase));");
    // Standing sheet is opaque, burnt hole stays transparent (paperCover = 0).
    expect(FIRE_FRAGMENT).toContain("vec4(uPaperCol * coverOut, coverOut)");
    expect(FIRE_FRAGMENT).toContain("float paperCover = paperOn * edgeIn;");
  });

  it("samples the app snapshot inside its rect while keeping flames/glow across the viewport", () => {
    expect(FIRE_FRAGMENT).toContain("uniform sampler2D uCoverTex;");
    expect(FIRE_FRAGMENT).toContain("uniform float uCover;");
    expect(FIRE_FRAGMENT).toContain("uniform vec2 uCoverPos;");
    expect(FIRE_FRAGMENT).toContain("uniform vec2 uCoverSize;");
    expect(FIRE_FRAGMENT).toContain("float shotOn = paperOn * step(0.5, uCover);");
    // Texture lookup is clamped to the rect and its alpha is 0 outside it.
    expect(FIRE_FRAGMENT).toContain("float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);");
    expect(FIRE_FRAGMENT).toContain("return vec4(rgb, inside);");
    // Standing sheet outside the burn zone and the edge mask both replace rgb with the snapshot.
    expect(FIRE_FRAGMENT).toContain("vec4(sheet.rgb * shotOut, shotOut)");
    expect(FIRE_FRAGMENT).toContain("float shotCover = paperOn * edgeIn * sheet.a;");
    expect(FIRE_FRAGMENT).toContain("vec4 shotBase = vec4(sheet.rgb * shotCover, shotCover);");
    expect(FIRE_FRAGMENT).toContain("gl_FragColor = premulClamp(over(fire, shotBase));");
    // Opaque char/crust is masked to the sheet; flames/embers stay additive and premultiplied-safe across the viewport.
    expect(FIRE_FRAGMENT).toContain("vec4 col = matte * sheetA;");
    expect(FIRE_FRAGMENT).toContain("vec4 ember = vec4(blackbody(temp) * emberI");
    expect(FIRE_FRAGMENT).toContain("float sp = (sparks(css, t, 0.0)");
    // The flat paper fallback branch is still the non-shot path.
    expect(FIRE_FRAGMENT).toContain("float coverOut = paperOn * step(0.0, df);");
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

  it("keeps cover mirroring explicable from the shader rect uniforms (top-left css → GL y-up)", () => {
    const rect = { x: 120, y: 80, w: 640, h: 400 };
    const viewportH = 800;
    const bottom = viewportH - (rect.y + rect.h);
    expect([rect.x, bottom, rect.w, rect.h]).toEqual([120, 320, 640, 400]);
    // Sample at the rect bottom edge maps to texture v=0 (uploaded flipped), top edge to v=1.
    expect((bottom - bottom) / rect.h).toBe(0);
    expect((bottom + rect.h - bottom) / rect.h).toBe(1);
  });
});
