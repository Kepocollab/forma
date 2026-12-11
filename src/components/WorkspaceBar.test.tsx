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
      onRemove={() => {}}
      patchCount={2}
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

  it("flags patched and custom-state tabs with the Modified indicator", () => {
    const modified = markup.match(/Modified<\/span>/g) ?? [];
    expect(modified).toHaveLength(2);
    expect(markup).not.toContain("Patched live");
    expect(markup).not.toContain("+2");
  });

  it("renders the tablist for a single modified workspace", () => {
    const single = renderToStaticMarkup(
      <WorkspaceBar
        items={[SAVINGS]}
        activeId="savings"
        onSelect={() => {}}
        onRemove={() => {}}
        patchCount={0}
      />,
    );
    expect(single).toBe("");
    const modifiedSingle = renderToStaticMarkup(
      <WorkspaceBar
        items={[SPRINT]}
        activeId="sprint"
        onSelect={() => {}}
        onRemove={() => {}}
        patchCount={0}
      />,
    );
    expect(modifiedSingle).toContain('role="tablist"');
    expect(modifiedSingle).toContain("Modified");
  });
});

describe("WorkspaceBar living verdict & lock toggle", () => {
  const withVerdicts: WorkspaceBarItem[] = [
    { ...SAVINGS, verdict: "$412,300 net worth" },
    { ...LAPTOP, verdict: "$4,200 left this month", status: "locked" },
    { ...SPRINT, verdict: "" },
  ];

  function renderWith(items: WorkspaceBarItem[], activeId: string, onToggleStatus?: (id: string) => void, onDuplicate?: (id: string) => void, onRename?: (id: string, title: string) => void): string {
    return renderToStaticMarkup(
      <WorkspaceBar items={items} activeId={activeId} onSelect={() => {}} onRemove={() => {}} patchCount={0} onToggleStatus={onToggleStatus} onDuplicate={onDuplicate} onRename={onRename} />,
    );
  }

  it("renders a verdict chip only for tabs with a non-empty verdict", () => {
    const markup = renderWith(withVerdicts, "laptop");
    expect(markup.match(/data-testid="workspace-verdict"/g)).toHaveLength(2);
    expect(markup).toContain("$412,300 net worth");
    expect(markup).toContain("$4,200 left this month");
    expect(markup).toContain("forma-verdict-chip");
  });

  it("tints the locked tab verdict chip with the positive soft tokens", () => {
    const markup = renderWith(withVerdicts, "laptop");
    const chips = markup.match(/<span class="[^"]*forma-verdict-chip[^"]*"[^>]*data-testid="workspace-verdict"[^>]*>(?:<span[^>]*>)*[^<]*(?:<\/span>)+/g) ?? [];
    expect(chips).toHaveLength(2);
    const lockedChip = chips.find((chip) => chip.includes("$4,200"));
    const exploringChip = chips.find((chip) => chip.includes("$412,300"));
    expect(lockedChip).toContain("bg-[var(--positive-soft)]");
    expect(lockedChip).toContain("text-[var(--positive)]");
    expect(exploringChip).not.toContain("bg-[var(--positive-soft)]");
  });

  it("shows a Lock decision toggle on the active exploring tab only", () => {
    const markup = renderWith(withVerdicts, "savings", () => {});
    expect(markup.match(/aria-label="Lock decision"/g)).toHaveLength(1);
    expect(markup).toContain('title="Exploring — click to lock decision"');
    expect(markup).not.toContain('aria-label="Unlock decision"');
    expect(markup).toContain('aria-label="Workspace actions"');
    expect(markup).toContain('aria-haspopup="menu"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toMatch(/role="menu"[^>]*hidden/);
  });

  it("shows an Unlock decision toggle on the active locked tab only", () => {
    const markup = renderWith(withVerdicts, "laptop", () => {});
    expect(markup.match(/aria-label="Unlock decision"/g)).toHaveLength(1);
    expect(markup).toContain('title="Locked — click to mark exploring"');
    expect(markup).not.toContain('aria-label="Lock decision"');
    expect(markup).toContain('aria-label="Workspace actions"');
    expect(markup).toContain('aria-haspopup="menu"');
    expect(markup).toMatch(/role="menu"[^>]*hidden/);
  });

  it("omits the status toggle when onToggleStatus is not provided", () => {
    const markup = renderWith(withVerdicts, "laptop");
    expect(markup).not.toContain("Lock decision");
    expect(markup).not.toContain("Unlock decision");
    expect(markup).not.toContain("Workspace actions");
  });

  it("renders Duplicate and Rename menu items for the active tab only", () => {
    const markup = renderWith(withVerdicts, "laptop", () => {}, () => {}, () => {});
    expect(markup.match(/aria-label="Duplicate workspace"/g)).toHaveLength(1);
    expect(markup.match(/aria-label="Rename workspace"/g)).toHaveLength(1);
    expect(markup).toContain(">Duplicate</button>");
    expect(markup).toContain(">Rename</button>");
    expect(markup.match(/aria-label="Workspace actions"/g)).toHaveLength(1);
  });

  it("pins the Saved count outside the scrollable tab rail", () => {
    const markup = renderWith(withVerdicts, "laptop", () => {});
    expect(markup).toContain("Saved · 3");
    expect(markup.indexOf("Saved · 3")).toBeGreaterThan(markup.indexOf('role="tablist"'));
  });

  it("never renders status toggles on inactive tabs", () => {
    const markup = renderWith(withVerdicts, "savings", () => {});
    expect(markup.match(/aria-label="(?:Lock|Unlock) decision"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Lock decision"');
  });
});

describe("WorkspaceBar + New (LOT 21 home return)", () => {
  it("renders the + New pill when onNew is provided", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceBar items={ITEMS} activeId="savings" onSelect={() => {}} onRemove={() => {}} patchCount={0} onNew={() => {}} />,
    );
    expect(markup).toContain('aria-label="+ New"');
    expect(markup).not.toContain("+ + New");
    expect(markup).toContain(">New</button>");
  });

  it("shows + New even for a single unmodified workspace, and omits it without onNew", () => {
    const withNew = renderToStaticMarkup(
      <WorkspaceBar items={[SAVINGS]} activeId="savings" onSelect={() => {}} onRemove={() => {}} patchCount={0} onNew={() => {}} />,
    );
    expect(withNew).toContain('aria-label="+ New"');
    expect(withNew).not.toContain("+ + New");
    const withoutNew = renderToStaticMarkup(
      <WorkspaceBar items={[SAVINGS]} activeId="savings" onSelect={() => {}} onRemove={() => {}} patchCount={0} />,
    );
    expect(withoutNew).not.toContain('aria-label="+ New"');
  });

  it("forceTray keeps the saved tray visible on the home canvas", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceBar items={[SAVINGS]} activeId="savings" onSelect={() => {}} onRemove={() => {}} patchCount={0} forceTray />,
    );
    expect(markup).toContain('role="tablist"');
  });
});
