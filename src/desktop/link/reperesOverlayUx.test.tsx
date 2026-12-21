import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOverlayFocusController, type OverlayPhase } from "../native/nativeOverlayFocus";
import type { ReperesState } from "./useReperes";

const mockState: { value: ReperesState } = {
  value: { question: "", status: "idle", verdict: null, marks: [], sel: 0, seq: 0, pulse: 0 },
};

vi.mock("./useReperes", () => ({
  useReperes: () => ({
    state: mockState.value,
    ask: vi.fn(async () => undefined),
    act: vi.fn(),
    undo: vi.fn(),
    select: vi.fn(),
    clear: vi.fn(),
    onRelBoundsResize: vi.fn(),
  }),
}));

import { ReperesOverlay } from "./ReperesOverlay";

const readSrc = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), "utf8");

class FakeEl {
  tag: string;
  isConnected = true;
  closing = false;
  disabled = false;
  attrs = new Map<string, string>();
  dockField: FakeEl | null = null;
  inDock = false;
  inButton = false;
  focusCalls: Array<FocusOptions | undefined> = [];

  constructor(tag: string) { this.tag = tag; }

  matches(sel: string): boolean {
    if (sel.includes("input") && this.tag === "input") return true;
    if (sel.includes("textarea") && this.tag === "textarea") return true;
    if (sel.includes("[contenteditable='true']") && this.attrs.get("contenteditable") === "true") return true;
    return false;
  }

  closest(sel: string): FakeEl | null {
    if (sel.includes("data-closing") && this.closing) return this;
    if (sel.includes(".rp-dock") && (this.inDock || this.tag === "dock")) return this;
    if (sel.includes("button") && (this.inButton || this.tag === "button")) return this;
    if (sel.includes("input") && this.tag === "input") return this;
    if (sel.includes("textarea") && this.tag === "textarea") return this;
    return null;
  }

  querySelector(sel: string): FakeEl | null { return sel.includes("input") && this.dockField ? this.dockField : null; }

  hasAttribute(name: string): boolean { return name === "disabled" ? this.disabled : this.attrs.has(name); }

  focus(opts?: FocusOptions): void { this.focusCalls.push(opts); }
}

function setupDomEnv(hasFocus = false) {
  vi.useFakeTimers();
  vi.stubGlobal("Element", FakeEl);
  vi.stubGlobal("HTMLElement", FakeEl);
  vi.stubGlobal("document", { hasFocus: () => hasFocus, querySelector: () => null });
  vi.stubGlobal("window", { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WIN = { id: "real-42", title: "TextEdit", kind: "real" as const, box: { x: 80, y: 80, w: 640, h: 480 }, z: 10 };

describe("ReperesOverlay UX & native focus recovery", () => {
  it("renders data-thinking on .rp-send and Cancel/Annuler close label during thinking", () => {
    mockState.value = { question: "Explique ce bloc", status: "thinking", verdict: null, marks: [], sel: 0, seq: 1, pulse: 0 };
    const frHtml = renderToStaticMarkup(<ReperesOverlay win={WIN} lang="fr" leaving={false} onUnlink={() => {}} onApplied={() => {}} />);
    expect(frHtml).toContain('class="rp-send" data-thinking="true"');
    expect(frHtml).toMatch(/data-testid="repere-dock-close"[^>]*aria-label="Annuler"/);
    expect(frHtml).toMatch(/data-testid="repere-dock-close"[^>]*title="Annuler"/);
    expect(frHtml).toContain('class="rp-q"');

    const enHtml = renderToStaticMarkup(<ReperesOverlay win={WIN} lang="en" leaving={false} onUnlink={() => {}} onApplied={() => {}} />);
    expect(enHtml).toContain('data-thinking="true"');
    expect(enHtml).toMatch(/data-testid="repere-dock-close"[^>]*aria-label="Cancel"/);

    mockState.value = { question: "", status: "idle", verdict: null, marks: [], sel: 0, seq: 0, pulse: 0 };
    const idleHtml = renderToStaticMarkup(<ReperesOverlay win={WIN} lang="fr" leaving={false} onUnlink={() => {}} onApplied={() => {}} />);
    expect(idleHtml).not.toContain('data-thinking="true"');
    expect(idleHtml).toMatch(/data-testid="repere-dock-close"[^>]*aria-label="Masquer la barre"/);
  });

  it("wires 60ms initial dock input auto-focus, immediate cancel on thinking, and syncKey wakeup", () => {
    const overlay = readSrc("src/desktop/link/ReperesOverlay.tsx");
    const sync = readSrc("src/desktop/link/useRepereSync.ts");
    const realSync = readSrc("src/desktop/link/useRealRepereSync.ts");
    const css = readSrc("src/styles/reperes.css");

    expect(overlay).toContain("}, [win.id, leaving, refs]);");
    expect(overlay).toContain("}, 60);");
    expect(overlay).toContain('refs.dock.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });');
    expect(overlay).toContain("if (thinking) { cancelDismiss(); clear(); return; }");
    expect(overlay).toContain("const syncKey = (dockPresent ? 1 : 0) | (cardPresent ? 2 : 0);");
    expect(overlay).toContain("useRepereSync(win.id, state.marks, sel, refs, !realTarget, syncKey);");
    expect(overlay).toContain("useRealRepereSync(win.id, state.marks, sel, refs, realTarget, onRelBoundsResize, syncKey);");
    const hookSrc = readSrc("src/desktop/link/useReperes.ts");
    const boundsSrc = readSrc("src/desktop/link/realRepereBounds.ts");
    expect(hookSrc).toContain("reanchorRealMarks(");
    expect(boundsSrc).not.toContain("askLinkAgent");
    expect(boundsSrc).not.toContain("/api/live");
    expect(sync).toContain("[marks, sel, enabled, syncKey]");
    expect(realSync).toContain("[marks, sel, enabled, syncKey]");
    expect(css).toContain("@container (max-width: 340px) { .rp:not(.obj) .rp-q { display: none; } }");
    expect(css).not.toContain("max-width: 470px");
    expect(css).toContain('.rp-send[data-thinking="true"]');
    expect(css).toContain("@keyframes rp-send-pulse");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(sync.trimEnd().split("\n").length).toBeLessThanOrEqual(270);
    expect(realSync.trimEnd().split("\n").length).toBeLessThanOrEqual(300);
  });

  it("refocuses clicked input after invokeFocus resolves in createOverlayFocusController", async () => {
    setupDomEnv(false);
    const phaseRef: { current: OverlayPhase } = { current: "open" };
    let resolveFocus!: () => void;
    const invokeFocus = vi.fn(() => new Promise<void>((res) => { resolveFocus = res; }));
    const ctrl = createOverlayFocusController(phaseRef, invokeFocus);
    const input = new FakeEl("input");
    input.inDock = true;

    expect(ctrl.requestForPointer(input as unknown as EventTarget)).toBe(true);
    expect(invokeFocus).toHaveBeenCalledTimes(1);
    expect(input.focusCalls).toHaveLength(0);
    resolveFocus();
    await Promise.resolve();
    await Promise.resolve();
    expect(input.focusCalls).toEqual([{ preventScroll: true }]);
  });

  it("refocuses .rp-dock field on dock click but skips buttons, disconnected, and closing targets", async () => {
    setupDomEnv(false);
    const phaseRef: { current: OverlayPhase } = { current: "open" };
    const invokeFocus = vi.fn();
    const ctrl = createOverlayFocusController(phaseRef, invokeFocus);

    const field = new FakeEl("input");
    const dock = new FakeEl("dock");
    dock.dockField = field;
    expect(ctrl.requestForPointer(dock as unknown as EventTarget)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(field.focusCalls).toHaveLength(1);

    vi.advanceTimersByTime(200);
    const btn = new FakeEl("button");
    btn.inDock = true;
    expect(ctrl.requestForPointer(btn as unknown as EventTarget)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(btn.focusCalls).toHaveLength(0);

    vi.advanceTimersByTime(200);
    const closingInput = new FakeEl("input");
    expect(ctrl.requestForPointer(closingInput as unknown as EventTarget)).toBe(true);
    closingInput.closing = true;
    await Promise.resolve();
    await Promise.resolve();
    expect(closingInput.focusCalls).toHaveLength(0);

    vi.advanceTimersByTime(200);
    const detachedInput = new FakeEl("input");
    expect(ctrl.requestForPointer(detachedInput as unknown as EventTarget)).toBe(true);
    detachedInput.isConnected = false;
    await Promise.resolve();
    await Promise.resolve();
    expect(detachedInput.focusCalls).toHaveLength(0);
  });

  it("keeps .rp-card and .rp-dock single-contour without inset double rim or blue info label", () => {
    const css = readFileSync(new URL("../../styles/reperes.css", import.meta.url), "utf8");
    const nativeCss = readFileSync(new URL("../native/native.css", import.meta.url), "utf8");
    expect(css).toContain('[data-tone="info"] { --tone: var(--fg-muted); }');
    expect(css).not.toContain('[data-tone="info"] { --tone: var(--signal); }');
    expect(css).toContain("box-shadow: 0 0 0 1px var(--line-strong), var(--rp-shadow-card);");
    expect(css).not.toContain("var(--shadow-z3)");
    expect(css).not.toContain("var(--shadow-z2)");
    expect(nativeCss).toContain("var(--rp-shadow-card)");
    expect(nativeCss).toContain("var(--rp-shadow-dock)");
    expect(nativeCss).not.toMatch(/\.rp-card[\s\S]{0,120}var\(--shadow-z3\)/);
    expect(nativeCss).not.toMatch(/\.rp-dock[\s\S]{0,160}var\(--shadow-z2\)/);
  });
});
