/* Unit tests for BillSplit 0..25% tips, systemBridgeClient ?lang=, Lasso event isolation & Monid chain state reset. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import type { ConnectorId } from "@/connectors/demo/links";
import { buildOutilProgram, extractOutilArgs } from "@/engine/outilsCatalog";
import { fetchDiskStatus, resetSystemBridgeCooldownForTests } from "@/engine/systemBridgeClient";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { BillSplit } from "@/openui/components/outils/argent/BillSplit";
import { splitBill } from "@/openui/components/outils/argent/argentLogic";
import { clearLastToolState, resetOutilBudgetForTests } from "@/openui/components/outils/cadre/outilBudgetStore";
import { MONID_CHAIN_EVENT, buildMonidReviewMatrixProgram } from "@/openui/components/outils/monid/monidChain";
import { attachDesktopOverlayEvents, isLassoScopedEvent, type DesktopOverlayEventsOpts, type OverlayReplayReq } from "./desktopOverlayEvents";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface for BillSplit tip verification.",
  props: z.object({ children: z.array(BillSplit.ref) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});
const billLibrary = createLibrary({ id: "bill-tip-test", root: "Surface", components: [TestSurface, BillSplit] });

function renderBill(program: string, lang: "fr" | "en", currency?: "EUR" | "USD"): string {
  const host: FormaHost = { workspaceId: "bill-tip-test", lang, currency, readOnly: false, run: null, progress: null, stop: () => undefined, regenerate: () => undefined };
  return renderToStaticMarkup(createElement(FormaHostContext.Provider, { value: host }, createElement(Renderer, { response: program, library: billLibrary, isStreaming: false })));
}

const makeEvent = <T,>(type: string, detail?: T): Event => Object.assign(new Event(type), { detail });

function setupOverlayHarness(surfaceKind: "outil" | "rich" | "status" = "outil") {
  const target = new EventTarget();
  vi.stubGlobal("window", {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    matchMedia: () => ({ matches: true }),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  const replays: OverlayReplayReq[] = [], callOrder: string[] = [];
  let renderKey = 3, lastCode = "", lastStreamCode = "", lastState: Record<string, unknown> = { $old: '{"dirty":true}' };
  const opts: DesktopOverlayEventsOpts = {
    taskId: 7, taskPrompt: "Original prompt", lang: "fr",
    codeRef: { current: 'root = Surface([m])\n$old = "x"\nm = MonidReviewGauge("AirPods", "4.7/5", [], [], $old, "fr")' },
    preserveBaseRef: { current: "stale-base" },
    stateRef: { current: { $old: '{"dirty":true}' } }, initialStateRef: { current: { $old: '{"dirty":true}' } },
    savedIdsRef: { current: new Map<string, string>() }, pendingLinksRef: { current: new Set<ConnectorId>() },
    lastPromptRef: { current: "Original prompt" }, lastModeRef: { current: "auto" },
    lastTargetToolRef: { current: undefined }, surfaceKindRef: { current: surfaceKind }, closeTimerRef: { current: null },
    setReplay: (next) => { callOrder.push("setReplay"); replays.push(next); },
    setCode: (code) => { callOrder.push("setCode"); lastCode = code; },
    setStreamCode: (code) => { callOrder.push("setStreamCode"); lastStreamCode = code; },
    setState: (state) => { callOrder.push("setState"); lastState = state; },
    setRenderKey: (updater) => { callOrder.push("setRenderKey"); renderKey = updater(renderKey); },
    setClosingStatus: vi.fn(), onClose: vi.fn(),
  };
  const dispose = attachDesktopOverlayEvents({ current: opts });
  return { target, opts, replays, callOrder, dispose, getRenderKey: () => renderKey, getLastCode: () => lastCode, getLastStreamCode: () => lastStreamCode, getLastState: () => lastState };
}

beforeEach(() => { resetOutilBudgetForTests(); clearLastToolState("addition"); resetSystemBridgeCooldownForTests(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetOutilBudgetForTests(); clearLastToolState("addition"); resetSystemBridgeCooldownForTests(); });

describe("BillSplit 0..25% tip support (FR & EN)", () => {
  it("renders 15% tip and exact per-person totals for FR 84€ / 4 and EN $120 / 4 prompts", () => {
    const frArgs = extractOutilArgs("addition", "partage 84€ entre 4 amis avec 15% de pourboire", undefined, "fr");
    expect(frArgs.tip).toBe(15);
    const frHtml = renderBill(buildOutilProgram("addition", "fr", frArgs), "fr", "EUR");
    expect(frHtml).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>15 %<\/button>/);
    expect(frHtml).toMatch(/role="radio"[^>]*aria-checked="false"[^>]*>0 %<\/button>/);
    expect(frHtml).toContain('aria-label="96,60\u202f€"');
    expect(frHtml).toContain("24,15\u202f€");

    const enArgs = extractOutilArgs("addition", "Split $120 dinner 4 ways 15% tip", undefined, "en");
    expect(enArgs.tip).toBe(15);
    const enHtml = renderBill(buildOutilProgram("addition", "en", enArgs), "en", "USD");
    expect(enHtml).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>15%<\/button>/);
    expect(enHtml).toContain('aria-label="$138"');
    expect(enHtml).toContain("$34.50");
  });

  it("supports 20% tip calculation/render and clamps out-of-range tips cleanly into 0..25%", () => {
    const res20 = splitBill([{ price: 120, who: [true, true, true, true] }], 20, 0, 4);
    expect(res20.total).toBe(144);
    expect(res20.share).toEqual([36, 36, 36, 36]);
    const html20 = renderBill('$s = ""\nroot = Surface([b])\nb = BillSplit("Dinner", ["You", "Alex", "Sam", "Maya"], ["Dinner:120:1,1,1,1"], 20, $s, "en")', "en", "USD");
    expect(html20).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>20%<\/button>/);
    expect(html20).toContain('aria-label="$144"');
    expect(html20).toContain("$36");

    const clamped = renderBill('$s = ""\nroot = Surface([b])\nb = BillSplit("Dinner", ["You", "Alex"], ["Dinner:100:1,1"], 35, $s, "en")', "en", "USD");
    expect(clamped).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>25%<\/button>/);
    expect(clamped).toContain('aria-label="$125"');
  });
});

describe("systemBridgeClient fetchDiskStatus ?lang= propagation", () => {
  it("forwards ?lang=fr and ?lang=en explicitly and falls back to storage / document lang", async () => {
    const payload = {
      ok: true, os: "macos", volume: "Macintosh HD", totalGb: 500, usedGb: 250, freeGb: 250, usedPct: 50, tccLocked: false, reclaimable: [],
      root: { id: "root", name: "Macintosh HD", brand: "ssd", tone: "ink", gb: 250, children: [{ id: "media", name: "Media", brand: "media", tone: "steel", gb: 100 }] },
    };
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => payload }));
    vi.stubGlobal("fetch", fetchMock);

    const frDisk = await fetchDiskStatus("fr");
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/system/disk?lang=fr", expect.objectContaining({ cache: "no-store" }));
    expect(frDisk.root.children?.[0]?.name).toBe("Médias");

    const enDisk = await fetchDiskStatus("en");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/system/disk?lang=en", expect.objectContaining({ cache: "no-store" }));
    expect(enDisk.root.children?.[0]?.name).toBe("Media");

    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "forma-language" ? "fr" : null) });
    await fetchDiskStatus();
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/system/disk?lang=fr", expect.objectContaining({ cache: "no-store" }));

    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("document", { documentElement: { lang: "en-US" } });
    await fetchDiskStatus();
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/system/disk?lang=en", expect.objectContaining({ cache: "no-store" }));
  });
});

describe("desktopOverlayEvents isolation & Monid chain reset", () => {
  it("ignores scope='lasso' on forma:outil-local and forma:outil-retry while staying backward-compatible without scope", () => {
    expect(isLassoScopedEvent(makeEvent("forma:outil-local", { scope: "lasso" }))).toBe(true);
    expect(isLassoScopedEvent(makeEvent("forma:outil-local", { title: "Fallback" }))).toBe(false);
    const h = setupOverlayHarness("outil");
    const initialCode = h.opts.codeRef.current;

    h.target.dispatchEvent(makeEvent("forma:outil-local", { scope: "lasso", title: "Lasso err" }));
    h.target.dispatchEvent(makeEvent("forma:outil-retry", { scope: "lasso", title: "Lasso err" }));
    expect(h.replays).toHaveLength(0);
    expect(h.opts.codeRef.current).toBe(initialCode);
    expect(h.opts.preserveBaseRef.current).toBe("stale-base");

    h.target.dispatchEvent(makeEvent("forma:outil-local", { title: "Desktop fallback" }));
    expect(h.replays).toHaveLength(1);
    expect(h.replays[0]).toMatchObject({ taskId: 7, prompt: "Original prompt", localOnly: true });

    h.target.dispatchEvent(makeEvent("forma:outil-retry", { title: "Desktop fallback" }));
    expect(h.replays).toHaveLength(2);
    expect(h.replays[1]).toMatchObject({ taskId: 7, prompt: "Original prompt" });
    expect(h.replays[1]?.localOnly).toBeUndefined();
    expect(h.opts.preserveBaseRef.current).toBe("");
    h.dispose();
  });

  it("resets stateRef, initialStateRef, and increments renderKey before streaming chained Monid code", () => {
    const h = setupOverlayHarness("rich");
    const chainedCode = buildMonidReviewMatrixProgram("AirPods Pro", [{ store: "Fnac", price: "249 €", priceNum: 249, url: "https://fnac.example/p", rating: 4.7 }], "fr");

    h.target.dispatchEvent(makeEvent(MONID_CHAIN_EVENT, { code: chainedCode, prompt: "Comparer les offres AirPods Pro" }));

    expect(h.opts.stateRef.current).toEqual({});
    expect(h.opts.initialStateRef?.current).toEqual({});
    expect(h.getLastState()).toEqual({});
    expect(h.getRenderKey()).toBe(4);
    expect(h.opts.preserveBaseRef.current).toBe("");
    expect(h.opts.lastPromptRef.current).toBe("Comparer les offres AirPods Pro");
    expect(h.getLastCode()).toContain("WeightedMatrix(");
    expect(h.getLastStreamCode()).toBe(h.getLastCode());
    expect(h.callOrder.indexOf("setState")).toBeLessThan(h.callOrder.indexOf("setCode"));
    expect(h.callOrder.indexOf("setRenderKey")).toBeLessThan(h.callOrder.indexOf("setCode"));
    h.dispose();
  });
});
