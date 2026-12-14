import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpotlightRadar } from "./SpotlightRadar";

const props = {
  labels: ["Screen", "Battery", "Weight"],
  currentScores: [75, 88, 63],
  primaryLabel: "A", secondaryLabel: "B",
  highlightedAxis: 1, prioritizedAxis: 2, onClickAxis: () => undefined,
};

describe("criterion radar", () => {
  it("uses native buttons for the priorities and exposes both actual scores", () => {
    const html = renderToStaticMarkup(<SpotlightRadar {...props} runnerUpScores={[55, 74, 65]} />);
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html).toContain("Prioritize Battery. A 88, B 74");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("var(--ink-data, var(--signal))");
    expect(html).toContain('stroke-dasharray="3 3"');
    expect(html).not.toContain("var(--violet");
  });

  it("never draws an absent rival or an invalid primary score", () => {
    const html = renderToStaticMarkup(<SpotlightRadar {...props} runnerUpScores={null} />);
    expect(html).not.toContain('stroke-dasharray="3 3"');
    expect(html).not.toContain(">B</span>");
    expect(renderToStaticMarkup(<SpotlightRadar {...props} currentScores={[75, NaN, 30]} runnerUpScores={null} />)).toBe("");
  });
});
