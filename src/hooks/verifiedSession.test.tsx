import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OpenUiInspector } from "@/components/OpenUiInspector";
import { deriveChainedState } from "@/engine/chainState";
import { parseFormaProgram } from "@/engine/openuiParser";
import { LOCAL_PATCHES, resolveLocalScenario } from "@/engine/scenarios";
import { metricsForRestoredWorkspace, resetSnapshot } from "./sessionHelpers";

it("preserves the source of a custom fork even when it shares the catalog layout", () => {
  const { id, title, code } = resolveLocalScenario({ prompt: "Savings €9000 at 40%" });
  const fork = { id: "ws-custom-example", scenarioId: id, title: title + " (Plan B)", code, state: { $rate: 55 }, updatedAt: 1, patchCount: 0 };
  expect(resetSnapshot(fork)).toEqual({ code, state: {}, patchCount: 0 });
  expect(fork.state.$rate).toEqual(55);
});

it("counts the current source, not a stale estimate from before the last edit", () => {
  const metrics = metricsForRestoredWorkspace("root = Surface([])", "local-fallback");
  const code = '$income = 10000\nroot = Surface([])';
  const html = renderToStaticMarkup(<OpenUiInspector open onClose={() => undefined} code={code}
    metrics={metrics} isStreaming={false} parseErrors={[]} />);
  expect(html).toContain(`>${code.length}</dd>`);
});

it("reports measured source size and no fictitious first chunk on restore", () => {
  const { code } = resolveLocalScenario({ scenarioId: "running" });
  const metrics = metricsForRestoredWorkspace(code, "local-fallback");
  expect(metrics.ttfcMs).toBeNull();
  const html = renderToStaticMarkup(<OpenUiInspector open onClose={() => undefined} code={code}
    metrics={metrics} isStreaming={false} parseErrors={[]} />);
  expect(html).not.toContain("vs JSON");
  expect(html).not.toContain("JSON ≈");
  expect(html).toContain("Characters");
});

it("carries declared income and rate into allocation even without a single drag", () => {
  const { code } = resolveLocalScenario({ prompt: "Savings $9000 at 40%" });
  expect(deriveChainedState("savings", "allocation", {}, code)).toEqual({ $contribution: 3600 });
  expect(deriveChainedState("savings", "allocation", { $rate: 35 }, code)).toEqual({ $contribution: 3150 });
});

it("describes the actual fixed stress case even if the user picks a different base", () => {
  const { code } = resolveLocalScenario({ scenarioId: "rent-vs-buy" });
  expect(code).toContain("Stress-test at 8.0%");
  expect(LOCAL_PATCHES["rent-stress"]).not.toContain("+1.5%");
});

it.each([[32, "Sunday"], [40, "Saturday"]] as const)("preserves the requested %i km weekly plan in Instant", (km, day) => {
  const prompt = `Plan my first half marathon in 10 weeks at ${km} km/week. Five milestones, ${day} long runs, adjustable weekly km and a long run metric at 35% of weekly km.`;
  const { code, id } = resolveLocalScenario({ prompt });
  expect(id).toBe("running");
  expect(code).toContain(`$longDay = "${day}"`);
  expect(code).toContain(`$weeklyKm = ${km}`);
  expect(code.match(/TimelineItem\(/g)).toHaveLength(5);
  expect(parseFormaProgram(code).meta.errors).toEqual([]);
});
