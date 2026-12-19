import { describe, expect, it } from "vitest";
import { renderWall, type WallCanvasCtx } from "./introText";
import { WALL_FRAGMENT } from "./wallShader";

interface DrawCall {
  text: string;
  x: number;
  y: number;
  font: string;
  fillStyle: string;
}

function makeFakeCtx() {
  const calls: DrawCall[] = [];
  const measured: Array<{ text: string; font: string }> = [];
  const ctx: WallCanvasCtx = {
    font: "",
    fillStyle: "",
    textBaseline: "alphabetic",
    measureText(text: string) {
      measured.push({ text, font: ctx.font });
      const scale = ctx.font.startsWith("600") ? 8 : 6.5;
      return { width: text.length * scale } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      calls.push({ text, x, y, font: ctx.font, fillStyle: String(ctx.fillStyle) });
    },
  };
  return { ctx, calls, measured };
}

describe("intro wall text and timing map", () => {
  it("keeps ink pure white alpha and assigns each word a uniform timing byte with 255 background", () => {
    const W = 641;
    const H = 220;
    const { ctx, calls } = makeFakeCtx();
    const when = renderWall(ctx, W, H, "fr", "Geist Variable, sans-serif");

    expect(when.length).toBe(W * H);
    expect(calls.length).toBeGreaterThan(20);
    for (const c of calls) {
      expect(c.fillStyle).toMatch(/^rgba\(255,255,255,0\.\d+\)$/);
    }
    // Top-left corner outside all text stays sentinel 255.
    expect(when[0]).toBe(255);
    expect(when[W - 1]).toBe(255);
    // Every in-bounds word center carries a timing byte in 0..254.
    const seenValues = new Set<number>();
    let checked = 0;
    for (const c of calls) {
      const sampleX = Math.round(c.x + 2);
      const sampleY = Math.round(c.y - 4);
      if (sampleX < 0 || sampleX >= W || sampleY < 0 || sampleY >= H) continue;
      const v = when[sampleY * W + sampleX]!;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(254);
      seenValues.add(v);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(20);
    expect(seenValues.size).toBeGreaterThan(5);
  });

  it("separates regular and bold measurement caches and measures the speaker label in bold", () => {
    const { ctx, measured } = makeFakeCtx();
    renderWall(ctx, 680, 240, "fr", "Geist Variable, sans-serif");
    const youBold = measured.find((m) => m.text === "Vous —" && m.font.startsWith("600"));
    expect(youBold).toBeDefined();
    const spaceRegular = measured.find((m) => m.text === " " && m.font.startsWith("400"));
    const spaceBold = measured.find((m) => m.text === " " && m.font.startsWith("600"));
    expect(spaceRegular).toBeDefined();
    expect(spaceBold).toBeDefined();
  });

  it("covers full glyph boxes without overlap between adjacent words or lines for both languages", () => {
    for (const lang of ["fr", "en"] as const) {
      const W = 641;
      const H = 260;
      const { ctx, calls } = makeFakeCtx();
      const when = renderWall(ctx, W, H, lang, "system-ui, sans-serif");
      const size = 12.5;
      const lh = Math.round(size * 1.5);
      const asc = Math.round(lh * 0.74);
      const desc = lh - asc;
      expect(asc + desc).toBe(lh);

      // All consecutive same-line words have strictly monotone X and distinct non-overlapping baseline cells.
      const byY = new Map<number, DrawCall[]>();
      for (const c of calls) {
        expect(Number.isInteger(c.y)).toBe(true);
        const list = byY.get(c.y) ?? [];
        list.push(c);
        byY.set(c.y, list);
      }
      for (const [y, row] of byY) {
        const sorted = [...row].sort((a, b) => a.x - b.x);
        for (const w of sorted) {
          const wScale = w.font.startsWith("600") ? 8 : 6.5;
          const xStart = Math.max(0, Math.round(w.x));
          const xEnd = Math.min(W - 1, Math.round(w.x + w.text.length * wScale - 1));
          if (xEnd <= xStart || y - asc < 0 || y + desc - 1 >= H) continue;
          const val = when[Math.round(y - 2) * W + xStart]!;
          expect(val).toBeLessThan(255);
          // Uniform value across the whole word's vertical & horizontal span.
          expect(when[(y - asc) * W + xStart]).toBe(val);
          expect(when[(y + desc - 1) * W + xStart]).toBe(val);
          expect(when[Math.round(y - 2) * W + xEnd]).toBe(val);
        }
      }
    }
  });

  it("samples uTex alpha and separate uWhen timing in the wall fragment shader", () => {
    expect(WALL_FRAGMENT).toContain("uniform sampler2D uWhen;");
    expect(WALL_FRAGMENT).toContain("texture2D(uTex, t).a");
    expect(WALL_FRAGMENT).toContain("texture2D(uWhen, t).r");
    expect(WALL_FRAGMENT).not.toContain("c.r * 0.9");
  });
});
