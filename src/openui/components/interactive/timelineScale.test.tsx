import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { periodAt, timelineMatches, timelineScale } from "./timelineScale";
import { TimelineBrush } from "./TimelineBrush";

function scale(...windows: string[]) {
  return timelineScale(windows.map((window, index) => ({ id: String(index), window })));
}

describe("timeline brush", () => {
  it("uses the supplied ordinal windows and keeps all concurrent milestones", () => {
    const time = scale("Semaines 3–6", "Semaine 2", "Semaines 2 à 4")!;
    expect(time.first).toBe(2);
    expect(time.last).toBe(6);
    expect([...timelineMatches(time, 3)].sort()).toEqual(["0", "2"]);
    expect([...timelineMatches(time, 6)]).toEqual(["0"]);
    expect(periodAt(time, -.2)).toBe(2);
    expect(periodAt(time, .5)).toBe(4);
    expect(periodAt(time, 1)).toBe(6);
    const html = renderToStaticMarkup(<TimelineBrush model={time} period={3} onChange={() => undefined} />);
    expect(html).toContain('aria-valuetext="Semaine 3"');
    expect(html).toContain('aria-label="Toutes les périodes"');
    expect(html.match(/data-active="true"/g)).toHaveLength(2);
  });

  it("has no invented placement for mixed units, missing windows or reversed ranges", () => {
    expect(scale("Weeks 1–3", "Weeks 2–4", "Week 5")?.unit).toBe("Week");
    expect(scale("Mois 1", "Mois 2")?.plural).toBe("Mois");
    expect(scale("Days 1–3", "Weeks 2–4")).toBeNull();
    expect(scale("Weeks 1–2", "By Friday")).toBeNull();
    expect(scale("Week 1", "Week 3")).toBeNull();
    expect(scale("Days 1–3", "Days 5–2")).toBeNull();
    expect(scale("Weeks 1–2", "Weeks 1–2")).toBeNull();
  });
});
