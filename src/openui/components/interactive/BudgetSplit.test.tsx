import { renderToStaticMarkup } from "react-dom/server";
import type { StateField } from "@openuidev/react-lang";
import { describe, expect, it, vi } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { createSliceStore } from "./budgetContext";
import { BudgetStatusBar } from "./BudgetStatusBar";
import { BudgetSlice } from "./BudgetSlice";
import { BudgetSplit } from "./BudgetSplit";

vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useSyncExternalStore: <T,>(_sub: unknown, getSnapshot: () => T) => getSnapshot(),
}));

vi.mock("@openuidev/react-lang", async (original) => ({
  ...await original<typeof import("@openuidev/react-lang")>(),
  useStateField: (_name: string, val: unknown) => {
    const num = val && typeof val === "object" && "value" in val && typeof (val as { value: unknown }).value === "number"
      ? (val as { value: number }).value
      : (typeof val === "number" ? val : 50);
    return { name: _name, value: num, setValue: vi.fn(), isReactive: true };
  },
}));

describe("BudgetSplit & BudgetStatusBar Veto #4, 44px hit targets, GPU transform, readOnly & FR typography", () => {
  it("renders >=44px divider handles with aria-controls, 44px presets, and GPU transform bar segments", () => {
    const store = createSliceStore("budget-u1");
    store.upsert({ id: "core", label: "Core", pct: 50, tone: "signal" });
    store.upsert({ id: "save", label: "Savings", pct: 30, tone: "positive" });
    store.upsert({ id: "fun", label: "Fun", pct: 20, tone: "neutral" });

    const html = renderToStaticMarkup(<BudgetStatusBar store={store} lang="en" />);
    expect(html).toContain('data-testid="budget-bar-handle-0"');
    expect(html).toContain('aria-controls="budget-u1-core budget-u1-save"');
    expect(html).toContain("h-11 w-11");
    expect(html).toContain('data-testid="budget-preset-equal"');
    expect(html).toContain('data-testid="budget-preset-503020"');
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain("translate3d(50%, 0, 0) scaleX(0.3)");
    expect(html).toContain("translate3d(80%, 0, 0)");
    expect(html).not.toContain("transition-[width");
    expect(html).not.toContain("rgba(");
    expect(html).not.toContain("var(--violet)");
    expect(html).not.toContain("color-mix(");
  });

  it("keeps one warm atelier ink per slice, a plain verdict line, and no chip slop", () => {
    const store = createSliceStore("budget-ink");
    store.upsert({ id: "steel", label: "Housing", pct: 50, tone: "signal" });
    store.upsert({ id: "teal", label: "Food", pct: 30, tone: "positive" });
    store.upsert({ id: "amber", label: "Transport", pct: 20, tone: "warning" });

    const html = renderToStaticMarkup(<BudgetStatusBar store={store} lang="en" />);
    expect(html).toContain("background-color:var(--signal)");
    expect(html).toContain("background-color:var(--positive)");
    expect(html).toContain("background-color:var(--warning)");
    expect(html).not.toContain("var(--ink-iris)");
    expect(html).not.toContain("--positive-soft");
    expect(html).not.toContain("--warning-soft");
    expect(html).toContain('data-testid="budget-status"');
    expect(html).toContain("100% allocated");
    expect(html).not.toContain('data-testid="budget-balance"');
  });

  it("uses FR narrow no-break space (\\u202f%) and hides editable presets/dividers when readOnly", () => {
    const store = createSliceStore("budget-fr");
    store.upsert({ id: "a", label: "Fixes", pct: 40, tone: "signal" });
    store.upsert({ id: "b", label: "Épargne", pct: 40, tone: "positive" });

    const editableFr = renderToStaticMarkup(<BudgetStatusBar store={store} lang="fr" />);
    expect(editableFr).toContain("Reste 20\u202f%");
    expect(editableFr).toContain("Équilibrer à 100\u202f%");
    expect(editableFr).toContain('data-testid="budget-balance"');

    const host = { workspaceId: "ro", run: null, progress: null, stop() {}, regenerate() {}, readOnly: true };
    const lockedHtml = renderToStaticMarkup(
      <FormaHostContext.Provider value={host}>
        <BudgetStatusBar store={store} lang="fr" />
      </FormaHostContext.Provider>,
    );
    expect(lockedHtml).not.toContain('data-testid="budget-bar-handle-0"');
    expect(lockedHtml).not.toContain('data-testid="budget-preset-equal"');
    expect(lockedHtml).not.toContain('data-testid="budget-balance"');
  });

  it("renders BudgetSplit + BudgetSlice with >=44px percentage trigger and readOnly disable", () => {
    const host = { workspaceId: "w", run: null, progress: null, stop() {}, regenerate() {}, readOnly: false };
    const pctField: StateField<number> = { name: "pct", value: 60, setValue: vi.fn(), isReactive: true };
    const html = renderToStaticMarkup(
      <FormaHostContext.Provider value={host}>
        <BudgetSplit.component
          props={{ title: "Monthly", total: 1000, unit: " / mo", symbol: "$", slices: [] }}
          renderNode={() => (
            <BudgetSlice.component
              props={{ id: "s1", label: "Core", pct: pctField, targetPct: 50, tone: "signal" }}
              renderNode={() => null}
            />
          )}
        />
      </FormaHostContext.Provider>,
    );
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain('aria-label="Edit Core percentage"');
    expect(html).toContain("60%");
    expect(html).toContain("$1,000");
    expect(html).toContain("mo");
  });
});
