import { renderToStaticMarkup } from "react-dom/server";
import type { StateField } from "@openuidev/react-lang";
import { describe, expect, it, vi } from "vitest";
import { FormaHostContext, type FormaHost } from "../../hostContext";
import { MatrixCriterion } from "./MatrixRows";
import { WeightedSpotlight } from "./WeightedSpotlight";
import { ContributionBars, segmentClip, segmentOpacities, segmentRuns } from "./ContributionBars";
import { defaultWhyOpen, WhyLeader } from "./WhyLeader";
import { MatrixTippingContext, type CriterionTip, type TippingSnapshot } from "./matrixTipping";
import { WeightedMatrixContext, type WeightedCandidate, type WeightedCriterion, type WeightedMatrixState } from "./weightedContext";

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useLayoutEffect: () => undefined,
}));

vi.mock("@openuidev/react-lang", async (original) => ({
  ...await original<typeof import("@openuidev/react-lang")>(),
  useStateField: (name: string, value: unknown) => ({
    name,
    value: value && typeof value === "object" && "value" in value ? (value as { value: number }).value : value,
    setValue: vi.fn(),
    isReactive: true,
  }),
}));

const criterion = (id: string, label: string, weight: number): WeightedCriterion => ({ id, label, weight });
const option = (id: string, name: string, scores: number[]): WeightedCandidate => ({
  id, name, scores, meta: "", highlight: "", tradeoff: "",
});

const FLAT: WeightedCriterion[] = [criterion("impact", "Impact", 35), criterion("speed", "Speed", 25)];
const field = (value: number): StateField<number> => ({ name: "weight", value, setValue: () => undefined, isReactive: true });
const LONG_NAME = "A very long option name that cannot fit on one line of the panel";

const tip: CriterionTip = {
  criterionIndex: 0, direction: "up", rawWeight: 50, share: 40, currentShare: 25,
  distance: 15, challengerId: "mobile", challengerName: "Ship the mobile app",
};

const snapshot: TippingSnapshot = {
  byCriterion: [[tip], []],
  nearest: [tip, null],
  nearestCriterionIndex: 0,
  nearestTip: tip,
};

const matrixState = (): WeightedMatrixState => ({
  lang: "en",
  criterionCount: 2,
  criteria: FLAT,
  candidates: [option("onboarding", "Redesign onboarding", [92, 70]), option("mobile", "Ship the mobile app", [75, 95])],
  ranked: [option("onboarding", "Redesign onboarding", [92, 70])],
  rankedIds: ["onboarding"],
  customCandidates: [],
  normalizedWeights: [0.25, 0.75],
  leader: { id: "onboarding", name: "Redesign onboarding", score: 83 },
  selected: "onboarding",
  tippingByCriterion: [[], []],
  selectedDominated: false,
  hoveredCriterionIndex: null,
  setHoveredCriterionIndex: () => undefined,
  previewWeights: null,
  previewRawWeights: null,
  setPreviewRawWeights: () => undefined,
  select: () => undefined,
  addCandidate: () => undefined,
  updateCustomCandidate: () => undefined,
  removeCustomCandidate: () => undefined,
  applyPreset: () => undefined,
  registerCriterion: () => undefined,
  removeCriterion: () => undefined,
  registerCandidate: () => undefined,
  removeCandidate: () => undefined,
});

describe("matrix contribution bars", () => {
  it("stacks one segment per criterion above a lightest opacity of .4", () => {
    expect(segmentOpacities(1)).toEqual([1]);
    expect(segmentOpacities(4)).toEqual([1, 0.8, 0.6, 0.4]);
    expect(Math.min(...segmentOpacities(6))).toBeGreaterThanOrEqual(0.4);
    expect(segmentRuns([32.2, 17.5, 16, 17])).toEqual([
      { start: 0, end: 32.2 }, { start: 32.2, end: 49.7 }, { start: 49.7, end: 65.7 }, { start: 65.7, end: 82.7 },
    ]);
    // Every segment but the last keeps a 1px --surface separator.
    expect(segmentClip({ start: 0, end: 32.2 }, false)).toBe("inset(0 calc(67.800% + 1px) 0 0.000%)");
    expect(segmentClip({ start: 65.7, end: 82.7 }, true)).toBe("inset(0 calc(17.300%) 0 65.700%)");
  });

  it("renders one bar per option, a single legend, and the top five plus more", () => {
    const rows = [
      { id: "onboarding", name: "Redesign onboarding", score: 83, parts: [32.2, 17.5] },
      { id: "mobile", name: "Ship the mobile app", score: 79, parts: [26.3, 23.8] },
      { id: "hosting", name: LONG_NAME, score: 78, parts: [25.2, 15] },
    ];
    const html = renderToStaticMarkup(
      <ContributionBars rows={rows} criteria={FLAT} selectedId="onboarding" activeCriterion={1} lang="en" hidden={2} hiddenNames={["Porto", "Valencia"]} />,
    );
    expect(html).toContain('data-testid="matrix-contribution"');
    expect(html.match(/data-segment=""/g)).toHaveLength(6);
    expect(html.match(/matrix-legend-item/g)).toHaveLength(2);
    expect(html).toContain("+2 more");
    expect(html).toContain('title="Porto · Valencia"');
    expect(html).toContain("Redesign onboarding, 83 out of 100: Impact 32.2, Speed 17.5");
    expect(html).toContain('data-muted="true"');
    expect(html).toContain('data-active="true"');
    expect(html).toContain(`title="${LONG_NAME}"`);
    expect(html).toContain("matrix-contribution-name");
    expect(html).toContain(">78<");
    expect(renderToStaticMarkup(<ContributionBars rows={rows} criteria={[FLAT[0]!]} selectedId="" activeCriterion={null} lang="en" />)).toBe("");
    expect(renderToStaticMarkup(<ContributionBars rows={[]} criteria={FLAT} selectedId="" activeCriterion={null} lang="en" />)).toBe("");
  });
});

describe("matrix why ledger", () => {
  const breakdown = {
    rows: [
      { criterionIndex: 0, label: "Impact", value: 5.9 },
      { criterionIndex: 1, label: "Speed", value: -6.3 },
      { criterionIndex: 2, label: "Cost", value: 3 },
      { criterionIndex: 3, label: "Clarity", value: 1.4 },
    ],
    net: 4.1,
    maxAbs: 6.3,
  };
  const draw = (open: boolean) => renderToStaticMarkup(
    <WhyLeader breakdown={breakdown} leaderName="Redesign onboarding" runnerUpName="Ship the mobile app" open={open} onToggle={() => undefined} lang="en" />,
  );

  it("opens on tall windows only and keeps a real disclosure button", () => {
    expect(defaultWhyOpen(900)).toBe(false);
    expect(defaultWhyOpen(901)).toBe(true);
    expect(defaultWhyOpen(undefined)).toBe(true);
    const closed = draw(false);
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain('aria-hidden="true"');
    expect(closed).toContain("inert");
    expect(draw(true)).toContain('aria-expanded="true"');
    expect(draw(true)).not.toContain("inert");
  });

  it("shows every criterion lead, signed to one decimal, plus the net row", () => {
    const html = draw(true);
    expect(html).toContain("Why #1 leads");
    expect(html).toContain("Redesign onboarding ahead");
    expect(html).toContain("Ship the mobile app ahead");
    expect(html).toContain("Impact");
    expect(html).toContain("+5.9");
    expect(html).toContain("-6.3");
    expect(html).toContain("+4.1");
    expect(html).toContain(">Net<");
    expect(html.match(/data-why-row=/g)).toHaveLength(5);
    expect(html).toContain('data-net="true"');
    // Bars leave the axis in their own direction, scaled to the largest lead.
    expect(html).toContain("scaleX(0.936");
    expect(html).toContain("scaleX(1)");
    expect(html).toContain('data-why-bar="left"');
    expect(html).toContain('data-why-bar="right"');
  });
});

describe("matrix criterion tipping labels", () => {
  const host: FormaHost = {
    workspaceId: "locked", lang: "en", readOnly: true, run: null, progress: null,
    stop: () => undefined, regenerate: () => undefined,
  };
  const draw = () => renderToStaticMarkup(
    <FormaHostContext.Provider value={host}>
      <MatrixTippingContext.Provider value={snapshot}>
        <WeightedMatrixContext.Provider value={matrixState()}>
          <MatrixCriterion.component props={{ id: "impact", label: "Impact", weight: field(25) }} renderNode={() => null} />
          <MatrixCriterion.component props={{ id: "speed", label: "Speed", weight: field(75) }} renderNode={() => null} />
        </WeightedMatrixContext.Provider>
      </MatrixTippingContext.Provider>
    </FormaHostContext.Provider>,
  );

  it("prints the tipping threshold in displayed share, even on a locked host", () => {
    const html = draw();
    expect(html).toContain("Ship the mobile app leads above 40%");
    expect(html).toContain('aria-valuetext="25%, Ship the mobile app leads above 40%"');
    // The nearest tip is drawn in ink; the criterion itself turns into one bordered group row.
    expect(html).toContain('data-tone="ink"');
    expect(html).toContain("matrix-criterion");
    expect(html).not.toContain("bg-[var(--surface-alt)]");
    // Only the nearest-tip criterion labels its track; the other one stays quiet.
    expect(html.match(/matrix-tip-label/g)).toHaveLength(1);
    expect(html.match(/data-range-mark/g) ?? []).toHaveLength(0);
  });
});

describe("matrix spotlight composition", () => {
  const CRITERIA_FULL: WeightedCriterion[] = [
    criterion("impact", "Impact", 35), criterion("speed", "Speed", 25),
    criterion("cost", "Cost", 20), criterion("clarity", "Clarity", 20),
  ];
  const CANDIDATES = [
    option("onboarding", "Redesign onboarding", [92, 70, 80, 85]),
    option("mobile", "Ship the mobile app", [75, 95, 65, 78]),
    option("hosting", "Cut hosting costs", [72, 60, 98, 94]),
  ];
  const draw = (selected: string) => {
    const state: WeightedMatrixState = {
      ...matrixState(),
      criterionCount: 4,
      criteria: CRITERIA_FULL,
      candidates: CANDIDATES,
      ranked: CANDIDATES,
      rankedIds: CANDIDATES.map((entry) => entry.id),
      normalizedWeights: [0.35, 0.25, 0.2, 0.2],
      leader: { id: "onboarding", name: "Redesign onboarding", score: 83 },
      selected,
    };
    return renderToStaticMarkup(
      <WeightedMatrixContext.Provider value={state}><WeightedSpotlight /></WeightedMatrixContext.Provider>,
    );
  };

  it("replaces the radar with contribution bars and a why ledger", () => {
    const html = draw("onboarding");
    expect(html).toContain('data-testid="matrix-contribution"');
    expect(html).toContain('data-testid="matrix-why"');
    expect(html).toContain("Why #1 leads");
    expect(html).not.toContain("forma-radar");
    // Leader selected: no duplicate "behind" line and no Make #1.
    expect(html).not.toContain("forma-make-winner");
    expect(html).toContain("Redesign onboarding");
  });

  it("keeps Make #1 available on a finalist that can still win", () => {
    const html = draw("mobile");
    expect(html).toContain('data-testid="forma-make-winner"');
    expect(html).toContain("4 points behind Redesign onboarding");
    expect(html).toContain('data-testid="matrix-contribution"');
  });

  it("hides the bars, the why ledger and the presets on a single criterion", () => {
    const single = [option("onboarding", "Redesign onboarding", [92]), option("mobile", "Ship the mobile app", [75])];
    const state: WeightedMatrixState = {
      ...matrixState(),
      criterionCount: 1,
      criteria: [criterion("impact", "Impact", 100)],
      normalizedWeights: [1],
      candidates: single,
      ranked: single,
      rankedIds: single.map((entry) => entry.id),
      leader: { id: "onboarding", name: "Redesign onboarding", score: 92 },
    };
    const html = renderToStaticMarkup(
      <WeightedMatrixContext.Provider value={state}><WeightedSpotlight /></WeightedMatrixContext.Provider>,
    );
    expect(html).not.toContain('data-testid="matrix-contribution"');
    expect(html).not.toContain('data-testid="matrix-why"');
    expect(html).not.toContain("Make #1");
    expect(html).not.toContain("Balanced");
    expect(html).toContain("Redesign onboarding");
  });
});
