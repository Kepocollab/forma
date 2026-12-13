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

describe("Encres: distinguish the working surfaces from the data", () => {
  const [light, dark] = tokens.split(":root.dark,");
  it("uses opaque, contrasted neutrals for the controls in either theme", () => {
    expect(light).toContain("--bg-canvas: var(--forma-ink)");
    expect(light).toContain("--fg: var(--forma-graphite)");
    expect(dark).toContain("--bg-canvas: #000000");
    expect(dark).toContain("--fg: var(--forma-ink)");
    expect(light).toContain("--accent: var(--fg);");
    expect(light).toContain("--accent-fg: var(--bg-canvas);");
    expect(tokens).not.toMatch(/--(?:accent|signal|fg|positive|warning|surface)[\w-]*:\s*var\(--(?:forma-amber|ink-)/);
  });

  it.each([["light", light!, "forma-ink", "forma-graphite"], ["dark", dark!, "bg-canvas", "forma-ink"]] as const)(
    "%s keeps text at 4.5:1 and control edges and ink silhouettes at 3:1 on every surface",
    (_theme, rule, canvas, foreground) => {
      const table = new Map<string, number>([
        ["forma-ink", luminance(tokens, "forma-ink")],
        ["forma-graphite", luminance(tokens, "forma-graphite")],
      ] as const);
      const lum = (name:string) => table.get(name) ?? luminance(rule, name);
      for (const plane of [canvas, "surface", "surface-alt", "surface-hover"]) {
        for (const name of [foreground, "fg-muted", "control-edge", "ink-steel", "ink-amber", "ink-iris", "ink-teal"]) {
          const a = lum(plane), b = lum(name);
          const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          expect(ratio, name+" on "+plane).toBeGreaterThanOrEqual(name === foreground || name === "fg-muted" ? 4.5 : 3);
        }
      }
      expect(new Set([canvas, "surface", "surface-alt", "surface-hover"].map(lum)).size).toBe(4);
    },
  );
});
