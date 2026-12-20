import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MatrixCandidate } from "./MatrixRows";
import {
  MatrixContributionBar, MatrixContributionLegend, SEGMENT_MIN_MIX,
  segmentClip, segmentMixLadder, segmentRuns,
} from "./ContributionBars";
import { WeightedMatrixContext, type WeightedCandidate, type WeightedCriterion, type WeightedMatrixState } from "./weightedContext";

vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useLayoutEffect: () => undefined }));

const criterion = (id: string, label: string, weight: number): WeightedCriterion => ({ id, label, weight });
const option = (id: string, name: string, scores: number[], meta = ""): WeightedCandidate => ({
  id, name, scores, meta, highlight: "", tradeoff: "",
});
const FULL: WeightedCriterion[] = [
  criterion("impact", "Impact", 35), criterion("speed", "Speed", 25),
  criterion("cost", "Cost", 20), criterion("clarity", "Clarity", 20),
];
const ONBOARDING: WeightedCandidate = {
  ...option("onboarding", "Redesign onboarding", [92, 70, 80, 85], "4 weeks · 2 people"),
  highlight: "Walk to the river after work", tradeoff: "Busy evenings in the centre",
};
const MOBILE = option("mobile", "Ship the mobile app", [75, 95, 65, 78], "6 weeks · 3 people");
const HOSTING = option("hosting", "Cut hosting costs", [72, 60, 98, 94], "2 weeks · 1 person");
const CANDIDATES = [ONBOARDING, MOBILE, HOSTING];
const noop = () => undefined;

const matrixState = (overrides: Partial<WeightedMatrixState> = {}): WeightedMatrixState => ({
  lang: "en", criterionCount: 4, criteria: FULL, candidates: CANDIDATES, ranked: CANDIDATES,
  rankedIds: ["onboarding", "mobile", "hosting"], customCandidates: [],
  normalizedWeights: [0.35, 0.25, 0.2, 0.2], leader: { id: "onboarding", name: "Redesign onboarding", score: 83 },
  selected: "onboarding", tippingByCriterion: [[], [], [], []], selectedDominated: false,
  hoveredCriterionIndex: null, setHoveredCriterionIndex: noop, previewWeights: null,
  previewRawWeights: null, setPreviewRawWeights: noop, select: noop, addCandidate: noop,
  updateCustomCandidate: noop, removeCustomCandidate: noop, applyPreset: noop,
  registerCriterion: noop, removeCriterion: noop, registerCandidate: noop, removeCandidate: noop,
  ...overrides,
});

function luminance([r, g, b]: [number, number, number]): number {
  const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
function contrastOn(ink: [number, number, number], muted: [number, number, number], card: [number, number, number], mix: number): number {
  const r = mix / 100, c = ink.map((v, i) => v * r + muted[i]! * (1 - r)) as [number, number, number];
  const [light, dark] = [luminance(c), luminance(card)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

describe("matrix contribution bars", () => {
  it("steps the ink mix down to a floor that keeps every segment legible", () => {
    expect(segmentMixLadder(1)).toEqual([100]);
    expect(segmentMixLadder(4)).toEqual([100, 82, 64, 46]);
    expect(Math.min(...segmentMixLadder(6))).toBe(SEGMENT_MIN_MIX);
    expect(segmentRuns([32.2, 17.5, 16, 17])).toEqual([
      { start: 0, end: 32.2 }, { start: 32.2, end: 49.7 }, { start: 49.7, end: 65.7 }, { start: 65.7, end: 82.7 },
    ]);
    // Every segment but the last keeps a 1px --surface separator.
    expect(segmentClip({ start: 0, end: 32.2 }, false)).toBe("inset(0 calc(67.800% + 1px) 0 0.000%)");
    expect(segmentClip({ start: 65.7, end: 82.7 }, true)).toBe("inset(0 calc(17.300%) 0 65.700%)");
  });

  it("holds every stepped segment above 3:1 on the card in both themes", () => {
    const tealLight: [number, number, number] = [4, 120, 87];      // --ink-teal light #047857
    const fgLight: [number, number, number] = [100, 116, 139];     // --control-edge light #64748B
    const white: [number, number, number] = [255, 255, 255];       // --surface light
    const tealDark: [number, number, number] = [45, 212, 191];     // --ink-teal dark #2DD4BF
    const fgDark: [number, number, number] = [122, 134, 153];      // --control-edge dark #7A8699
    const ink: [number, number, number] = [14, 17, 24];            // --surface dark #0E1118
    // Teal at the floor: 5.3:1 light, 7.0:1 dark — the old 40% tint was 1.8:1 / 2.6:1.
    expect(contrastOn(tealLight, fgLight, white, SEGMENT_MIN_MIX)).toBeGreaterThanOrEqual(4.5);
    expect(contrastOn(tealDark, fgDark, ink, SEGMENT_MIN_MIX)).toBeGreaterThanOrEqual(4.5);
    for (const mix of segmentMixLadder(6)) {
      expect(contrastOn(tealLight, fgLight, white, mix)).toBeGreaterThanOrEqual(3);
      expect(contrastOn(tealDark, fgDark, ink, mix)).toBeGreaterThanOrEqual(3);
    }
  });

  it("renders one clipped run per criterion plus the score rest", () => {
    const html = renderToStaticMarkup(<MatrixContributionBar parts={[32.2, 17.5, 16, 17]} activeCriterion={1} />);
    expect(html.match(/data-segment=""/g)).toHaveLength(4);
    expect(html).toContain('data-contribution-rest=""');
    expect(html).toContain('data-muted="true"');
    expect(html).toContain('data-active="true"');
    expect(html).toContain("--segment-mix:46.0%");
    expect(html).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<MatrixContributionBar parts={[]} activeCriterion={null} />)).toBe("");
  });

  it("keys the whole ranking with one legend that carries the live selector", () => {
    const html = renderToStaticMarkup(<MatrixContributionLegend criteria={FULL} lang="en" />);
    expect(html.match(/data-testid="matrix-contribution"/g)).toHaveLength(1);
    expect(html).toContain('role="group"');
    expect(html).toContain("Each criterion&#x27;s share of the score");
    expect(html.match(/matrix-legend-item/g)).toHaveLength(4);
    expect(html).toContain("--segment-mix:46.0%");
    expect(renderToStaticMarkup(<MatrixContributionLegend criteria={[FULL[0]!]} lang="en" />)).toBe("");
  });
});

describe("matrix ranking rows", () => {
  const draw = (props: { id: string; name: string; scores: number[]; meta?: string; tag?: string }) => renderToStaticMarkup(
    <WeightedMatrixContext.Provider value={matrixState()}>
      <MatrixCandidate.component
        props={{ ...props, meta: props.meta ?? "", highlight: "", tradeoff: "", tag: props.tag, onSelect: undefined }}
        renderNode={() => null}
      />
    </WeightedMatrixContext.Provider>,
  );

  it("carries the stacked contribution bar instead of a plain score bar", () => {
    const html = draw({ id: "onboarding", name: "Redesign onboarding", scores: [92, 70, 80, 85], meta: "4 weeks · 2 people" });
    // One segment per criterion lives inside the ranking row itself.
    expect(html.match(/data-segment=""/g)).toHaveLength(4);
    expect(html).toContain("matrix-row-stack");
    expect(html).toContain('class="matrix-row-score"');
    expect(html).toContain(">83<span");
    expect(html).toContain("/100");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Recommended · +4 pts");
    expect(html).toContain("My pick");
    expect(html).toContain("4 weeks · 2 people");
  });

  it("says tied when the rounded score matches the direct neighbour", () => {
    const html = draw({ id: "hosting", name: "Cut hosting costs", scores: [72, 60, 98, 94] });
    expect(html).toContain(">Tied<");
    const leader = draw({ id: "onboarding", name: "Redesign onboarding", scores: [92, 70, 80, 85] });
    expect(leader).not.toContain(">Tied<");
  });
});
