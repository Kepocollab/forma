import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectionTip } from "./ProjectionReadout";
import { readingForKey } from "./projectionScrub";
import { chartLayout, spreadLabel } from "./projectionLayout";
import { buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";

describe("projection reading", () => {
  it.each([206, 277, 320, 390, 520, 600, 1128])("keeps chart labels readable at %i CSS px", width => {
    const model = chartLayout(width, 5);
    expect(model.size * model.scale).toBeGreaterThanOrEqual(11.999);
    expect(model.start * width).toBeGreaterThanOrEqual(47);
    expect(model.end).toBeLessThan(1);
    expect((model.end - model.start) * width).toBeGreaterThan(width / 2);
  });

  it("reveals the two comparable values and their delta at one instant", () => {
    const geo = buildProjectionGeometry({ rawPoints: [0, 100, 0], rawBaseline: [20, 40, 60] });
    const read = resolveProjectionModel(geo, 0.5);
    expect(read.baseValue).toBe(30);
    expect(read.value).toBe(62.5);
    expect(spreadLabel(read.delta, "€")).toBe("+€32.5");
    expect(spreadLabel(-0.02, "€")).toBe("-€0.02");
    const html = renderToStaticMarkup(<ProjectionTip x={0} boxWidth={247} when="Month 4.5"
      value="€62.5" reference="€30" spread="+€32.5" />);
    expect(html).toContain("€62.5");
    expect(html).toContain("€30");
    expect(html).toContain("+€32.5");
    expect(html).toContain("Month 4.5");
  });

  it("steps from a continuous reading to the next true sample and resets on Escape", () => {
    expect(readingForKey("ArrowLeft", 2.7, 4)).toBe(2);
    expect(readingForKey("ArrowUp", 2.7, 4)).toBe(3);
    expect(readingForKey("ArrowDown", null, 4)).toBe(3);
    expect(readingForKey("ArrowLeft", 0, 4)).toBe(0);
    expect(readingForKey("End", 2, 4)).toBe(4);
    expect(readingForKey("Escape", 2, 4)).toBeNull();
    expect(readingForKey("Tab", 2, 4)).toBeUndefined();
  });

  it("never substitutes a fabricated zero for missing inputs", () => {
    const missing = buildProjectionGeometry({ rawPoints: [2, Number.NaN, 4], rawBaseline: [2, 3, 5] });
    expect(missing.count).toBe(0);
    const invalidReference = buildProjectionGeometry({ rawPoints: [2, 3, 4], rawBaseline: [2, Infinity, 4] });
    expect(invalidReference.hasBaseline).toBe(false);
    expect(invalidReference.breakEven).toBeNull();
  });
});
