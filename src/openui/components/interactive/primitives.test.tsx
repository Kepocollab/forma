import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "../../library";

const PROGRAM = `root = Surface([head, sw, sl, ch, cl, tbl, tl])
$auto = true
$rate = 25
$mode = "Balanced"
$c1 = false
$c2 = true
$row = "r1"
$phase = "All"
head = SurfaceHeader("Rules & Schedule", "Custom surface")
sw = ToggleSwitch("auto", "Auto-archive", $auto)
sl = SliderControl("rate", "Margin target", $rate, 0, 100, 5, "", "%")
ch = ChoiceBar("mode", "Cadence", $mode, ["Lean", "Balanced", "Fast"])
cl = ChecklistBoard("Launch checks", [ci1, ci2])
ci1 = CheckItem("c1", "Verify backups", $c1, "ops")
ci2 = CheckItem("c2", "Tag release", $c2)
tbl = DataTable("Rates", ["Plan", "Price"], [tr1, tr2], $row)
tr1 = TableRow("r1", ["Starter", "$12"], "base")
tr2 = TableRow("r2", ["Studio", "$39"])
tl = TimelineBoard("Roadmap", $phase, [ti1, ti2])
ti1 = TimelineItem("t1", "Build", "Ship API", "W1", true)
ti2 = TimelineItem("t2", "Review", "Run audit", "W2", false, "QA")`;

describe("minimal interactive OpenUI primitives", () => {
  it("parses and renders all 6 primitives through formaLibrary with zero errors", () => {
    const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
    const parsed = parser.parse(PROGRAM);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);

    const html = renderToStaticMarkup(
      createElement(Renderer, { response: PROGRAM, library: formaLibrary, isStreaming: false }),
    );
    expect(html).toContain('data-testid="forma-toggle-switch"');
    expect(html).toContain('data-testid="forma-slider-control"');
    expect(html).toContain('data-testid="forma-choice-bar"');
    expect(html).toContain("data-checklist=");
    expect(html).toContain('data-testid="forma-data-table"');
    expect(html).toContain('data-testid="forma-timeline-board"');
    expect(html).toContain("Auto-archive");
    expect(html).toContain("Margin target");
    expect(html).toContain("Verify backups");
    expect(html).toContain("Studio");
    expect(html).toContain("Ship API");
  });
});
