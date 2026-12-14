import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { workspaceInk } from "./workspaceInk";

const inkRules = readFileSync(new URL("./encres.css", import.meta.url), "utf8");
const tokens = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");

describe("workspace ink", () => {
  it.each([
    ["day", "DayPlanner", "amber"], ["ledger", "MonthlyLedger", "steel"],
    ["project", "ProjectPlan", "iris"], ["quotes", "QuoteDecision", "teal"],
    ["evidence", "EvidenceGrid", "teal"], ["place-board", "PlaceBoard", "teal"],
    ["storyboard", "StoryBoard", "iris"],
  ])("shares the %s ink between preview and open tool", (kind, component, color) => {
    const id = "ws-custom-123";
    expect(workspaceInk({ id, kind })).toBe(color);
    expect(workspaceInk({ id, code: "root = Surface([content])\ncontent = " + component + "(" })).toBe(color);
  });

  it("keeps an activity when the program changes view and ignores words in strings", () => {
    const ws = { id: "ws-12", scenarioId: "manual-project", code: 'a = EvidenceGrid([])' };
    expect(workspaceInk(ws)).toBe("iris");
    expect(workspaceInk({ ...ws, ink: "steel" })).toBe("steel");
    const id = "ws-synthetic";
    const fallback = workspaceInk({ id });
    expect(workspaceInk({ id, code: 'head = SurfaceHeader("MonthlyLedger(", "DayPlanner(")' })).toBe(fallback);
    expect(workspaceInk({ id, code: "root = Surface([b, a])" })).toBe(fallback);
    expect(new Set(["ws-A", "ws-B", "ws-C", "ws-D"].map(id => workspaceInk({ id }))).size).toBe(4);
  });

  it("uses the four specified light/dark pairs and never changes the app accent", () => {
    for (const [family, light, dark] of [
      ["amber", "#B45309", "#E9A84C"], ["steel", "#1E5A78", "#6CB4D9"],
      ["iris", "#B84A27", "#E2825E"], ["teal", "#1D6B52", "#57B894"],
    ] as const) {
      expect(inkRules).toContain('[data-ink="' + family + '"] { --ink-data: var(--ink-' + family + ');');
      expect(tokens).toContain('--ink-' + family + ': ' + light + ';');
      expect(tokens).toContain('--ink-' + family + ': ' + dark + ';');
    }
    expect(inkRules).not.toMatch(/\[data-ink="iris"\]\s*\.fp\s*\{/);
    expect(inkRules).toContain("[data-ink] .fp.fp { --ink-data: var(--ink-plan); }");
    expect(inkRules).not.toMatch(/--(accent|fg|signal|positive|warning)\s*:/);
  });
});
