import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardSnapshot, CurveSnapshot } from "./CardSnapshots";

describe("CardSnapshots", () => {
  it("keeps flat zero curves above the bottom floor with subtle gridlines", () => {
    const html = renderToStaticMarkup(<CurveSnapshot data={[0, 0]} />);
    expect(html).toContain('viewBox="0 0 100 48"');
    expect(html).toContain("M3 32H97");
    expect(html).not.toContain("43.0");
  });

  it("renders a full balanced architectural ledger mini-board for empty monthly spending", () => {
    const html = renderToStaticMarkup(
      <CardSnapshot
        id="ledger-empty"
        atlas={null}
        chart={{ type: "wireframe", hasKpi: true, hasCurve: false, hasBars: true, controls: 1 }}
      />,
    );
    expect(html).toContain('viewBox="0 0 200 124"');
    expect(html).toContain('fill="var(--signal)"');
    expect(html).toContain('fill="var(--positive)"');
  });
});
