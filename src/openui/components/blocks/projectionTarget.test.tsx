import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectionGoalChip } from "./ProjectionReadout";
import { buildProjectionGeometry } from "./projectionMath";
import { frameFromGeometry, prepareAnimation, stepFrame } from "./projectionLiquid";

describe("ProjectionChart targetHit marker & ProjectionGoalChip", () => {
  it("computes fractional targetHit index and coordinates when rising across target", () => {
    const geo = buildProjectionGeometry({ rawPoints: [100, 200, 300, 400], rawTarget: 250 });
    expect(geo.target).toBe(250);
    expect(geo.targetHit).not.toBeNull();
    expect(geo.targetHit!.index).toBeCloseTo(1.5, 6);
    expect(geo.targetHit!.y).toBeCloseTo(geo.targetY!, 6);

    const alreadyAtTarget = buildProjectionGeometry({ rawPoints: [250, 300, 350], rawTarget: 250 });
    expect(alreadyAtTarget.targetHit).toBeNull();

    const neverReached = buildProjectionGeometry({ rawPoints: [100, 150, 220], rawTarget: 250 });
    expect(neverReached.targetHit).toBeNull();
  });

  it("smoothly damps targetHit coordinates in projectionLiquid toward settled state", () => {
    const g1 = buildProjectionGeometry({ rawPoints: [100, 200, 300, 400], rawTarget: 250 });
    const g2 = buildProjectionGeometry({ rawPoints: [100, 150, 200, 300], rawTarget: 250 });
    const f1 = frameFromGeometry(g1);
    const f2 = frameFromGeometry(g2);
    const { from, to, done } = prepareAnimation(f1, f2);
    expect(done).toBe(false);
    expect(from.targetHit).not.toBeNull();
    expect(to.targetHit).not.toBeNull();

    let ticks = 0;
    while (!stepFrame(from, to, 16.67) && ticks < 200) ticks += 1;
    expect(ticks).toBeGreaterThan(3);
    expect(ticks).toBeLessThan(120);
    expect(from.targetHit!.x).toBeCloseTo(to.targetHit!.x, 1);
    expect(from.targetHit!.y).toBeCloseTo(to.targetHit!.y, 1);
  });

  it("renders ProjectionGoalChip with localized EN/FR labels and data-testid", () => {
    const enHtml = renderToStaticMarkup(<ProjectionGoalChip when="Year 2.5" lang="en" />);
    expect(enHtml).toContain('data-testid="forma-goal-hit"');
    expect(enHtml).toContain("Goal · Year 2.5");

    const frHtml = renderToStaticMarkup(<ProjectionGoalChip when="An 2.5" lang="fr" />);
    expect(frHtml).toContain('data-testid="forma-goal-hit"');
    expect(frHtml).toContain("Objectif · An 2.5");
  });
});
