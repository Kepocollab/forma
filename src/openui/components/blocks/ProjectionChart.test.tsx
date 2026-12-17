import { renderToStaticMarkup } from "react-dom/server";
import type { StateField } from "@openuidev/react-lang";
import { describe, expect, it, vi } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { ProjectionChart } from "./ProjectionChart";
import { SparkBar } from "./SparkBar";

vi.mock("@openuidev/react-lang", async (original) => ({
  ...await original<typeof import("@openuidev/react-lang")>(),
  useFormName: () => "form",
  useGetFieldValue: () => () => undefined,
  useSetFieldValue: () => vi.fn(),
}));

const emptySculpt: StateField<number | undefined> = { name: "sculpt", value: undefined, setValue: vi.fn(), isReactive: false };

describe("ProjectionChart & SparkBar craft contracts", () => {
  it("keeps streaming empty placeholder at min-h-[194px] with zero height jump", () => {
    const html = renderToStaticMarkup(
      <ProjectionChart.component props={{ title: "Savings", points: [], sculpt: emptySculpt }} renderNode={() => null} />,
    );
    expect(html).toContain("min-h-[194px]");
    expect(html).toContain("No projection points yet");
  });

  it("renders >=44px Pin baseline hit zone, touch-none scrub SVG, and clean status strip", () => {
    const html = renderToStaticMarkup(
      <ProjectionChart.component
        props={{ title: "Rent vs Buy", points: [10, 20, 30], baseline: [25, 35, 45], symbol: "$", horizonLabel: "5 years", sculpt: emptySculpt }}
        renderNode={() => null}
      />,
    );
    expect(html).toContain('data-testid="projection-pin-baseline"');
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain("touch-none");
    expect(html).toContain('data-testid="forma-no-breakeven"');
  });

  it("SparkBar avoids --violet slop and #fff/rgba(), animates dot via translate3d, and uses FR narrow space", () => {
    const host = { workspaceId: "w", run: null, progress: null, stop() {}, regenerate() {}, readOnly: false, lang: "fr" as const };
    const html = renderToStaticMarkup(
      <FormaHostContext.Provider value={host}>
        <SparkBar.component props={{ label: "Plafond mensuel", current: 75, target: 100 }} renderNode={() => null} />
      </FormaHostContext.Provider>,
    );
    expect(html).not.toContain("--violet");
    expect(html).not.toContain("#fff");
    expect(html).not.toContain("rgba(");
    expect(html).toContain("translate3d(75%, 0, 0)");
    expect(html).toContain("75\u202f%");
  });
});
