import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLOT_B, PLOT_T, buildProjectionGeometry, computeDomain } from "./components/blocks/projectionMath";
import { rankCandidates, type WeightedCandidate } from "./components/interactive/weightedContext";
import { PatchHighlightProvider, patchAttrs, usePatchHighlight } from "./patchHighlight";
function PatchProbe({ symbol }: { symbol: string }) {
  const { bind, isPatched, pulseKey } = usePatchHighlight(() => ({ "data-openui-source": symbol }));
  return createElement("div", { ...bind, ...patchAttrs(isPatched, pulseKey) });
}
const candidate = (id: string, scores: number[]): WeightedCandidate => ({ id, name: id, meta: "", scores, highlight: "", tradeoff: "" });

describe("Slow Burn craft math", () => {
  it("keeps dynamic chart ticks tight without jumping to 100k", () => {
    const domain = computeDomain([0, 82434]);
    expect(domain.max).toBeLessThanOrEqual(90000);
    expect(computeDomain([0, 84953]).max).toBeLessThanOrEqual(95000);
    expect(computeDomain([0, 49460]).yTicks).toEqual([0, 20000, 40000, 60000]);
    expect(domain.max).toBeGreaterThanOrEqual(82434);
    expect(domain.yTicks.length).toBeGreaterThanOrEqual(3); expect(domain.yTicks[0]).toBe(domain.min);
    expect(domain.yTicks.at(-1)).toBe(domain.max);
  });
  it("detects exact interpolated break-even and shifts it earlier as the primary rises", () => {
    const zeros = [0, 0, 0, 0, 0];
    const early = buildProjectionGeometry({ rawPoints: [-24000, -16000, -8000, 4000, 12000], rawBaseline: zeros });
    expect(early.breakEven?.index).toBeCloseTo(2 + 2 / 3, 10);
    expect(early.breakEven?.fraction).toBeCloseTo(2 / 3, 10);
    expect(early.breakEven?.value).toBeCloseTo(0, 8);
    expect(early.zeroY).not.toBeNull(); expect(early.zeroY!).toBeGreaterThanOrEqual(PLOT_T); expect(early.zeroY!).toBeLessThanOrEqual(PLOT_B);
    expect(computeDomain([-24000, 48000]).zeroY).not.toBeNull();
    const risen = buildProjectionGeometry({ rawPoints: [-24000, -8000, 8000, 16000, 24000], rawBaseline: zeros });
    expect(risen.breakEven?.fraction).toBeCloseTo(0.375, 10); expect(risen.breakEven!.fraction).toBeLessThan(early.breakEven!.fraction);
    expect(buildProjectionGeometry({ rawPoints: [1, 2, 3] }).breakEven).toBeNull();
  });
  it("reorders candidates live as weights shift", () => {
    const list = [candidate("alpha", [90, 40]), candidate("beta", [40, 95])];
    expect(rankCandidates(list, [0.7, 0.3]).map((entry) => entry.id)).toEqual(["alpha", "beta"]);
    expect(rankCandidates(list, [0.2, 0.8]).map((entry) => entry.id)).toEqual(["beta", "alpha"]);
  });
  it("marks only patched symbols through the provider", () => {
    const html = renderToStaticMarkup(
      createElement(PatchHighlightProvider, {
        patchedSymbols: new Set(["chart"]), pulseKey: 3,
        children: ["chart", "idle"].map((symbol) => createElement(PatchProbe, { key: symbol, symbol })),
      }),
    );
    expect(html).toContain('data-openui-source="chart"');
    expect(html).toContain('data-forma-patched="true"');
    expect(html).toContain('data-patch-key="3"');
    expect(html).not.toMatch(/data-openui-source="idle"[^>]*data-forma-patched/);
  });
});
