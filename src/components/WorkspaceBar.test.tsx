import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  WorkspaceBar,
  mergeStableTabOrder,
  resolveTabTargetIndex,
  type WorkspaceBarItem,
} from "./WorkspaceBar";

const SAVINGS: WorkspaceBarItem = {
  id: "savings",
  scenarioId: "savings",
  title: "Savings & Runway Simulator",
  patchCount: 0,
  hasCustomState: false,
  updatedAt: 1,
};

const LAPTOP: WorkspaceBarItem = {
  id: "laptop",
  scenarioId: "laptop",
  title: "Laptop Comparison",
  patchCount: 2,
  hasCustomState: false,
  updatedAt: 2,
};

const SPRINT: WorkspaceBarItem = {
  id: "sprint",
  scenarioId: "sprint",
  title: "Sprint Planner",
  patchCount: 0,
  hasCustomState: true,
  updatedAt: 3,
};

const ITEMS: WorkspaceBarItem[] = [SAVINGS, LAPTOP, SPRINT];

function renderBar(activeId = "laptop"): string {
  return renderToStaticMarkup(
    <WorkspaceBar
      items={ITEMS}
      activeId={activeId}
      onSelect={() => {}}
    />,
  );
}

function tabOpenTags(markup: string): string[] {
  return markup.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
}

describe("resolveTabTargetIndex", () => {
  it("wraps ArrowRight and ArrowLeft across the tab count", () => {
    expect(resolveTabTargetIndex(0, "ArrowRight", 3)).toBe(1);
    expect(resolveTabTargetIndex(1, "ArrowRight", 3)).toBe(2);
    expect(resolveTabTargetIndex(2, "ArrowRight", 3)).toBe(0);
    expect(resolveTabTargetIndex(0, "ArrowLeft", 3)).toBe(2);
    expect(resolveTabTargetIndex(2, "ArrowLeft", 3)).toBe(1);
  });

  it("jumps to the first and last tab for Home and End", () => {
    expect(resolveTabTargetIndex(1, "Home", 3)).toBe(0);
    expect(resolveTabTargetIndex(1, "End", 3)).toBe(2);
  });

  it("returns null for other keys or an empty tab list", () => {
    expect(resolveTabTargetIndex(0, "Tab", 3)).toBeNull();
    expect(resolveTabTargetIndex(0, "Enter", 3)).toBeNull();
    expect(resolveTabTargetIndex(0, "ArrowRight", 0)).toBeNull();
    expect(resolveTabTargetIndex(0, "Home", 0)).toBeNull();
    expect(resolveTabTargetIndex(0, "End", -2)).toBeNull();
  });

  it("normalizes an out-of-range current index to the first tab", () => {
    expect(resolveTabTargetIndex(-1, "ArrowLeft", 3)).toBe(2);
    expect(resolveTabTargetIndex(9, "ArrowRight", 3)).toBe(1);
  });

  it("keeps existing tab slots stable even when items re-sort newest-first", () => {
    const reordered = [SPRINT, SAVINGS, LAPTOP];
    const stable = mergeStableTabOrder(["savings", "laptop", "sprint"], reordered);
    expect(stable.map((item) => item.id)).toEqual(["savings", "laptop", "sprint"]);
  });
});

describe("WorkspaceBar tab semantics", () => {
  const markup = renderBar();
  const tabs = tabOpenTags(markup);

  it("renders one tablist with a tab per saved workspace", () => {
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('aria-label="Saved workspaces"');
    expect(tabs).toHaveLength(ITEMS.length);
  });

  it("marks only the active tab selected with a roving tabindex", () => {
    expect(tabs[1]).toContain('aria-selected="true"');
    expect(tabs[1]).toContain('tabindex="0"');
    expect(tabs[0]).toContain('aria-selected="false"');
    expect(tabs[0]).toContain('tabindex="-1"');
    expect(tabs[2]).toContain('aria-selected="false"');
    expect(tabs.filter((tag) => tag.includes('tabindex="0"'))).toHaveLength(1);
  });

  it("shows a readable result in the switcher with no extra action strip", () => {
    const panel = renderToStaticMarkup(
      <WorkspaceBar items={[{ ...SAVINGS, verdict: "300 €" }, LAPTOP]} activeId="savings" onSelect={() => {}} onRename={() => {}} onNew={() => {}} />,
    );
    expect(panel).toContain('data-testid="workspace-verdict"');
    expect(panel).toContain("300 €");
    expect(panel).toContain('aria-label="Workspace title"');
    expect(panel).toContain('aria-label="+ New"');
    expect(panel).not.toContain("Modified");
    expect(panel).not.toContain("Remove ");
  });

  it("keeps locked spaces identifiable and allows a single space to be renamed", () => {
    const panel = renderToStaticMarkup(
      <WorkspaceBar items={[{ ...SAVINGS, status: "locked" }]} activeId="savings" onSelect={() => {}} onRename={() => {}} />,
    );
    expect(panel).toContain("Locked");
    expect(panel).toContain('aria-label="Workspace title"');
    expect(panel).not.toContain("positive-soft");
  });
});
