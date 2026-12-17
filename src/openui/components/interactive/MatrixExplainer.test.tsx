import { renderToStaticMarkup } from "react-dom/server";
import type { StateField } from "@openuidev/react-lang";
import { describe, expect, it, vi } from "vitest";
import { FormaHostContext, type FormaHost } from "../../hostContext";
import { MatrixCriterion } from "./MatrixRows";
import { WeightedSpotlight } from "./WeightedSpotlight";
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
const option = (id: string, name: string, scores: number[], meta = ""): WeightedCandidate => ({
  id, name, scores, meta, highlight: "", tradeoff: "",
});
const field = (value: number): StateField<number> => ({ name: "weight", value, setValue: () => undefined, isReactive: true });

const FULL: WeightedCriterion[] = [
  criterion("impact", "Impact", 35), criterion("speed", "Speed", 25),
  criterion("cost", "Cost", 20), criterion("clarity", "Clarity", 20),
];
const ONBOARDING: WeightedCandidate = {
  ...option("onboarding", "Redesign onboarding", [92, 70, 80, 85], "4 weeks · 2 people"),
  highlight: "Walk to the river after work",
  tradeoff: "Busy evenings in the centre",
};
const MOBILE = option("mobile", "Ship the mobile app", [75, 95, 65, 78], "6 weeks · 3 people");
const HOSTING = option("hosting", "Cut hosting costs", [72, 60, 98, 94], "2 weeks · 1 person");
const CANDIDATES = [ONBOARDING, MOBILE, HOSTING];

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

const matrixState = (overrides: Partial<WeightedMatrixState> = {}): WeightedMatrixState => ({
  lang: "en",
  criterionCount: 4,
  criteria: FULL,
  candidates: CANDIDATES,
  ranked: CANDIDATES,
  rankedIds: ["onboarding", "mobile", "hosting"],
  customCandidates: [],
  normalizedWeights: [0.35, 0.25, 0.2, 0.2],
  leader: { id: "onboarding", name: "Redesign onboarding", score: 83 },
  selected: "onboarding",
  tippingByCriterion: [[], [], [], []],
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
  ...overrides,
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
  const draw = (open: boolean, tieText: string | null = null) => renderToStaticMarkup(
    <WhyLeader breakdown={breakdown} leaderName="Redesign onboarding" runnerUpName="Ship the mobile app" tieText={tieText} open={open} onToggle={() => undefined} lang="en" />,
  );

  it("opens on 800px-tall windows and above, and keeps a real disclosure button", () => {
    expect(defaultWhyOpen(799)).toBe(false);
    expect(defaultWhyOpen(800)).toBe(true);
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
    expect(html).toContain("+5.9");
    expect(html).toContain("-6.3");
    expect(html).toContain("+4.1");
    expect(html).toContain(">Net<");
    expect(html.match(/data-why-row=/g)).toHaveLength(5);
    expect(html).toContain('data-net="true"');
    expect(html).toContain('data-why-bar="left"');
    expect(html).toContain('data-why-bar="right"');
    // Each lane sits under its own name: the leader's +5.9 grows to the left,
    // the runner-up's -6.3 to the right.
    expect(html).toMatch(/data-why-bar="left" style="transform:scaleX\(0\.936/);
    expect(html).toMatch(/data-why-bar="right" style="transform:scaleX\(1\)/);
  });

  it("names the tied pair above the ledger", () => {
    expect(draw(true, "Valencia and Porto are tied at 79.")).toContain("Valencia and Porto are tied at 79.");
  });
});

describe("matrix criterion tipping labels", () => {
  const host: FormaHost = {
    workspaceId: "locked", lang: "en", readOnly: true, run: null, progress: null,
    stop: () => undefined, regenerate: () => undefined,
  };
  const FLAT: WeightedCriterion[] = [criterion("impact", "Impact", 35), criterion("speed", "Speed", 25)];
  const draw = () => renderToStaticMarkup(
    <FormaHostContext.Provider value={host}>
      <MatrixTippingContext.Provider value={snapshot}>
        <WeightedMatrixContext.Provider value={matrixState({
          criterionCount: 2, criteria: FLAT, normalizedWeights: [0.25, 0.75],
          candidates: CANDIDATES.slice(0, 2), ranked: CANDIDATES.slice(0, 2), rankedIds: ["onboarding", "mobile"],
        })}>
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
    expect(html).toContain('data-tone="ink"');
    expect(html).toContain("matrix-criterion");
    expect(html).not.toContain("bg-[var(--surface-alt)]");
    expect(html.match(/matrix-tip-label/g)).toHaveLength(1);
    expect(html.match(/data-range-mark/g) ?? []).toHaveLength(0);
  });
});

describe("matrix spotlight composition", () => {
  const draw = (overrides: Partial<WeightedMatrixState> = {}) => renderToStaticMarkup(
    <WeightedMatrixContext.Provider value={matrixState(overrides)}><WeightedSpotlight /></WeightedMatrixContext.Provider>,
  );

  it("explains #1 without repeating the ranking list or its name header", () => {
    const html = draw({ selected: "onboarding" });
    expect(html).toContain('data-testid="matrix-why"');
    expect(html).toContain("Why #1 leads");
    expect(html).toContain("matrix-presets");
    // No duplicated candidate title, no second list of 83/79/79 scores.
    expect(html).not.toContain("<h4");
    expect(html).not.toContain('data-testid="matrix-contribution"');
    expect(html).not.toContain(">83<");
    expect(html).not.toContain(">79<");
    // The leader's own note is the only prose, between the ledger and the presets.
    expect(html).toContain("Walk to the river after work");
    expect(html.indexOf("matrix-note")).toBeLessThan(html.indexOf("matrix-presets-block"));
  });

  it("offers the single weight action for a reachable finalist", () => {
    const html = draw({ selected: "mobile" });
    expect(html).toContain('data-testid="forma-make-winner"');
    expect(html).toContain("Make Ship the mobile app #1");
    expect(html).toContain("4 points behind Redesign onboarding");
    expect(html).not.toContain('data-testid="forma-restore-weights"');
  });

  it("renders nothing on a single criterion, where no weight can move", () => {
    const single = [option("onboarding", "Redesign onboarding", [92]), option("mobile", "Ship the mobile app", [75])];
    expect(draw({
      criterionCount: 1,
      criteria: [criterion("impact", "Impact", 100)],
      normalizedWeights: [1],
      candidates: single,
      ranked: single,
      rankedIds: single.map((entry) => entry.id),
      leader: { id: "onboarding", name: "Redesign onboarding", score: 92 },
      selected: "onboarding",
    })).toBe("");
  });
});
