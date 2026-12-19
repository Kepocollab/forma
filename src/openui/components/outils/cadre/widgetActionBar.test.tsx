import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutilFrame } from "./OutilFrame";
import { WIDGET_SAVED_RESET_MS, WidgetActionBar, triggerWidgetSaveFlash } from "./WidgetActionBar";
import { registerOutil, resetOutilBudgetForTests } from "./outilBudgetStore";

afterEach(() => {
  vi.useRealTimers();
  resetOutilBudgetForTests();
});

describe("WidgetActionBar", () => {
  it("renders Save, Expand, and Close buttons with data-no-drag and aria-pressed state", () => {
    const collapsed = renderToStaticMarkup(
      createElement(WidgetActionBar, {
        variant: "floating",
        lang: "en",
        expanded: false,
        onSave: vi.fn(),
        onToggleExpand: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(collapsed).toContain('role="toolbar"');
    expect(collapsed).toContain('data-testid="widget-action-bar"');
    expect(collapsed).toContain('data-variant="floating"');
    expect(collapsed).toContain('data-no-drag=""');
    expect(collapsed).toContain('data-testid="widget-action-save"');
    expect(collapsed).toContain('aria-label="Save to Saved"');
    expect(collapsed).toContain('data-testid="widget-action-resize"');
    expect(collapsed).toContain('aria-pressed="false"');
    expect(collapsed).toContain('aria-label="Expand"');
    expect(collapsed).toContain('data-testid="widget-action-close"');
    expect(collapsed).toContain('aria-label="Close"');

    const expanded = renderToStaticMarkup(
      createElement(WidgetActionBar, {
        variant: "inline",
        lang: "fr",
        expanded: true,
        closeLabel: "Fermer le carnet",
        closeButtonClassName: "notebook-close-btn",
        onSave: vi.fn(),
        onToggleExpand: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(expanded).toContain('data-variant="inline"');
    expect(expanded).toContain('aria-pressed="true"');
    expect(expanded).toContain('aria-label="Réduire"');
    expect(expanded).toContain('aria-label="Enregistrer dans Créations"');
    expect(expanded).toContain('aria-label="Fermer le carnet"');
    expect(expanded).toContain("notebook-close-btn");

    const inset = renderToStaticMarkup(
      createElement(WidgetActionBar, { variant: "inset", onClose: vi.fn() }),
    );
    expect(inset).toContain('data-variant="inset"');
    expect(inset).toContain('data-testid="widget-action-close"');
    expect(inset).not.toContain('data-testid="widget-action-save"');
    expect(inset).not.toContain('data-testid="widget-action-resize"');
  });

  it("flashes saved state for 1600ms and restarts cleanly on rapid clicks", () => {
    vi.useFakeTimers();
    const onSave = vi.fn();
    const states: boolean[] = [];
    const timerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    triggerWidgetSaveFlash(onSave, timerRef, (next) => states.push(next));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(states).toEqual([true]);

    vi.advanceTimersByTime(WIDGET_SAVED_RESET_MS - 100);
    expect(states).toEqual([true]);

    triggerWidgetSaveFlash(onSave, timerRef, (next) => states.push(next));
    expect(onSave).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(states).toEqual([true, true]);

    vi.advanceTimersByTime(600);
    expect(states).toEqual([true, true, false]);
    expect(timerRef.current).toBeNull();
  });

  it("renders floating action bar inside OutilFrame SSR while keeping data attributes intact", () => {
    const html = renderToStaticMarkup(
      createElement(
        OutilFrame,
        {
          toolId: "timer-qa",
          title: "Minuteur",
          ink: "amber",
          activeDraw: false,
          onSave: vi.fn(),
          onClose: vi.fn(),
        },
        createElement("div", { className: "obj" }, "05:00"),
      ),
    );
    expect(html).toContain('data-outil-id="timer-qa"');
    expect(html).toContain('data-ink="amber"');
    expect(html).toContain('data-scale="1"');
    expect(html).toContain('data-collapsed="false"');
    expect(html).toContain('data-draw-state="drawn"');
    expect(html).toContain('data-testid="widget-action-bar"');
    expect(html).toContain('data-testid="widget-action-save"');
    expect(html).toContain('data-testid="widget-action-resize"');
    expect(html).toContain('data-testid="widget-action-close"');

    registerOutil("timer-qa", { title: "Minuteur", ink: "amber" });
    registerOutil("other-1", { title: "A" });
    registerOutil("other-2", { title: "B" });
    registerOutil("other-3", { title: "C" });
    const vignette = renderToStaticMarkup(
      createElement(OutilFrame, { toolId: "timer-qa", title: "Minuteur", ink: "amber", onSave: vi.fn(), onClose: vi.fn() }),
    );
    expect(vignette).toContain('data-collapsed="true"');
    expect(vignette).not.toContain('data-testid="widget-action-bar"');
  });

  it("enforces optical-glass sizing, neutral focus ring, and reduced-motion parity in outilActionBar.css", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/styles/outilActionBar.css"), "utf8");
    expect(css).toContain("opacity: 0.78");
    expect(css).toContain("top: -38px");
    expect(css).toContain("top: -52px");
    expect(css).toContain("background: var(--surface)");
    expect(css).toContain("right: 10px");
    expect(css).toContain("width: 30px");
    expect(css).toContain("width: 44px");
    expect(css).toContain("height: 44px");
    expect(css).toContain("var(--focus-ring-edge)");
    expect(css).toContain('[data-saved="true"]');
    expect(css).toContain("@media (hover: none), (pointer: coarse)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).not.toContain("#1E5A78");
    expect(css).not.toContain("#6CB4D9");
    expect(css).not.toContain("outline: auto");
  });
});
