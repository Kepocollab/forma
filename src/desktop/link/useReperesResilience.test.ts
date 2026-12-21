import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RealReadResult } from "../native/realWindows";
import type { LinkWindow } from "./windowTargets";

const hooks = vi.hoisted(() => {
  const states: unknown[] = [], refs: Array<{ current: unknown }> = [], cleanups: Array<(() => void) | undefined> = [];
  const callbacks: Array<{ fn: unknown; deps: readonly unknown[] | undefined }> = [];
  let effectDeps: Array<readonly unknown[] | undefined> = [], sIdx = 0, rIdx = 0, eIdx = 0, cIdx = 0;
  const resetRender = () => { sIdx = 0; rIdx = 0; eIdx = 0; cIdx = 0; };
  const resetAll = () => { for (const c of cleanups) c?.(); cleanups.length = 0; states.length = 0; refs.length = 0; effectDeps = []; callbacks.length = 0; resetRender(); };
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return {
    resetRender, resetAll,
    useCallback: <T,>(fn: T, deps?: readonly unknown[]): T => {
      const i = cIdx++;
      if (i in callbacks && same(callbacks[i]?.deps, deps)) return callbacks[i]!.fn as T;
      callbacks[i] = { fn, deps }; return fn;
    },
    useRef: <T,>(init: T): { current: T } => { const i = rIdx++; if (!(i in refs)) refs[i] = { current: init }; return refs[i] as { current: T }; },
    useState: <T,>(init: T): [T, (v: T | ((prev: T) => T)) => void] => {
      const i = sIdx++; if (!(i in states)) states[i] = init;
      return [states[i] as T, (v) => { states[i] = typeof v === "function" ? (v as (p: T) => T)(states[i] as T) : v; }];
    },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const i = eIdx++; if (i in effectDeps && same(effectDeps[i], deps)) return;
      cleanups[i]?.(); effectDeps[i] = deps; const res = fn(); cleanups[i] = typeof res === "function" ? res : undefined;
    },
  };
});

const readRealWindowMock = vi.hoisted(() => vi.fn<(pid: number, windowId: number) => Promise<RealReadResult>>());
const askLinkAgentMock = vi.hoisted(() => vi.fn());
const linkWindowByIdMock = vi.hoisted(() => vi.fn<(id: string) => LinkWindow | undefined>());
const providerOfMock = vi.hoisted(() => vi.fn<() => { place?: string } | undefined>());

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useCallback: hooks.useCallback, useEffect: hooks.useEffect, useRef: hooks.useRef, useState: hooks.useState,
}));
vi.mock("../native/realWindows", () => ({ readRealWindow: readRealWindowMock }));
vi.mock("./linkAgent", async () => ({ ...(await vi.importActual<typeof import("./linkAgent")>("./linkAgent")), askLinkAgent: askLinkAgentMock }));
vi.mock("./windowTargets", () => ({ linkWindowById: linkWindowByIdMock }));
vi.mock("./linkProviders", () => ({ providerOf: providerOfMock }));
vi.mock("./windowBlocks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./windowBlocks")>()),
  collectBlocks: () => ({ blocks: [{ id: "b1", text: "Hello", el: undefined }], text: "Hello", masked: 0 }),
  reveal: () => {},
}));

import { onTraitMeme } from "@/components/companion/memes/memeTrigger";
import { consumeOfflinePromptHint } from "../desktopOverlayPlacement";
import { READ_REAL_WINDOW_TIMEOUT_MS } from "./reperesCapture";
import { LINK_DRAW_EVENT, LINK_PLACE_CHANGE_EVENT, useReperes, type LinkDrawDetail } from "./useReperes";

class FakeCustomEvent<T = unknown> {
  readonly type: string;
  readonly detail: T | undefined;
  constructor(type: string, init?: { detail?: T }) { this.type = type; this.detail = init?.detail; }
}

const REAL_WIN: LinkWindow = {
  id: "real-42", kind: "real", el: null, pid: 100, windowId: 42, z: 1, radius: 10,
  app: "TextEdit", title: "Notes", rect: { x: 0, y: 0, w: 400, h: 300 },
};
const DOM_EL = { querySelectorAll: () => [] } as unknown as HTMLElement;
const DOM_WIN: LinkWindow = {
  id: "dom-1", kind: "dom", el: DOM_EL, z: 1, radius: 10,
  app: "Explorer", title: "Docs", rect: { x: 0, y: 0, w: 400, h: 300 },
};
const REAL_BLOCK = { id: "b1", text: "Facture 42 €", x: 0, y: 0, w: 100, h: 20 };

function mount(windowId: string, title: string) {
  const onApplied = vi.fn();
  const render = () => { hooks.resetRender(); return useReperes(windowId, title, "fr", onApplied); };
  render();
  return { render };
}

describe("useReperes resilience", () => {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const dispatched: Array<FakeCustomEvent<unknown>> = [];
  const winDispatch = (ev: FakeCustomEvent<unknown>) => {
    dispatched.push(ev);
    for (const fn of listeners.get(ev.type) ?? []) fn(ev as unknown as Event);
    return true;
  };

  beforeEach(() => {
    vi.useFakeTimers(); hooks.resetAll(); listeners.clear(); dispatched.length = 0;
    readRealWindowMock.mockReset(); askLinkAgentMock.mockReset(); linkWindowByIdMock.mockReset(); providerOfMock.mockReset();
    vi.stubGlobal("CustomEvent", FakeCustomEvent);
    vi.stubGlobal("document", { hidden: false, querySelector: () => null });
    vi.stubGlobal("window", {
      location: { search: "" },
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
      setInterval: (...args: Parameters<typeof setInterval>) => globalThis.setInterval(...args),
      clearInterval: (...args: Parameters<typeof clearInterval>) => globalThis.clearInterval(...args),
      addEventListener: (type: string, fn: (e: Event) => void) => { let set = listeners.get(type); if (!set) { set = new Set(); listeners.set(type, set); } set.add(fn); },
      removeEventListener: (type: string, fn: (e: Event) => void) => { listeners.get(type)?.delete(fn); },
      dispatchEvent: winDispatch,
    });
  });

  afterEach(() => { hooks.resetAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("shows fallback card on malformed non-protocol reply and never stays silent", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [REAL_BLOCK] });
    askLinkAgentMock.mockResolvedValue("```markdown\nMARK|b1|ok|Voici un résumé exploitable.\n```");
    const app = mount("real-42", "Notes");
    await app.render().ask("Résume");
    const s = app.render().state;
    expect(s.status).toBe("ready");
    expect(s.marks).toHaveLength(1);
    expect(s.marks[0]).toMatchObject({ anchor: "win", form: "reponse", title: "Voici un résumé exploitable." });
  });

  it("surfaces retryable error card instead of silent ready on completely unusable reply", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [REAL_BLOCK] });
    askLinkAgentMock.mockResolvedValue("```\nMARK|b1|point|ok|||\n```");
    const app = mount("real-42", "Notes");
    await app.render().ask("Que vois-tu ?");
    const s = app.render().state;
    expect(s.status).toBe("error");
    expect(s.marks[0]?.action?.kind).toBe("ask");
  });

  it("times out a hanging readRealWindow and unlocks thinking state", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockImplementation(() => new Promise<RealReadResult>(() => {}));
    const app = mount("real-42", "Notes");
    const pending = app.render().ask("Lit ça");
    await vi.advanceTimersByTimeAsync(READ_REAL_WINDOW_TIMEOUT_MS + 10);
    await pending;
    const s = app.render().state;
    expect(s.status).toBe("error");
    expect(s.marks[0]?.title).toBe("Lecture impossible");
    expect(s.marks[0]?.action?.kind).toBe("ask");
  });

  it("reports unreadable text on real window with reason ok and zero blocks", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [] });
    const app = mount("real-42", "Notes");
    await app.render().ask("Que dit cette fenêtre ?");
    const s = app.render().state;
    expect(askLinkAgentMock).not.toHaveBeenCalled();
    expect(s.status).toBe("error");
    expect(s.marks[0]?.title).toBe("Aucun texte lisible");
    expect(s.marks[0]?.action?.kind).toBe("ask");
  });

  it("recovers busyRef when capture throws and allows retry when window is transiently gone", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockRejectedValueOnce(new Error("boom"));
    const app = mount("real-42", "Notes");
    await app.render().ask("Essai 1");
    expect(app.render().state.status).toBe("error");
    expect(app.render().state.marks[0]?.action?.kind).toBe("ask");

    linkWindowByIdMock.mockReturnValueOnce(undefined);
    await app.render().ask("Essai 2");
    expect(app.render().state.status).toBe("error");
    expect(app.render().state.marks[0]?.action?.kind).toBe("ask");
  });

  it("does not abort an in-flight stream when linkWindowById transiently returns null", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [REAL_BLOCK] });
    askLinkAgentMock.mockImplementation(async (
      _q: string, _h: unknown, _ctx: unknown, _lang: string, onChunk: (t: string) => void, signal: AbortSignal,
    ) => {
      linkWindowByIdMock.mockReturnValue(undefined);
      onChunk("VERDICT|ok|Vu\nMARK|b1|chiffre|ok|Total|42 €|42 €|||\n");
      expect(signal.aborted).toBe(false);
      return "VERDICT|ok|Vu\nMARK|b1|chiffre|ok|Total|42 €|42 €|||\n";
    });
    const app = mount("real-42", "Notes");
    await app.render().ask("Combien ?");
    const s = app.render().state;
    expect(s.status).toBe("ready");
    expect(s.marks).toHaveLength(1);
  });

  it("does not reset on placeWatch ticks during thinking and ignores Explorer search suffix", async () => {
    let place = "Documents";
    linkWindowByIdMock.mockReturnValue(DOM_WIN);
    providerOfMock.mockImplementation(() => ({ place }));
    let resolveAgent: (v: string) => void = () => {};
    askLinkAgentMock.mockImplementation(() => new Promise<string>((r) => { resolveAgent = r; }));
    const app = mount("dom-1", "Docs");
    const pending = app.render().ask("Quels fichiers ?");
    await vi.advanceTimersByTimeAsync(0);
    place = "Images";
    await vi.advanceTimersByTimeAsync(700);
    resolveAgent("VERDICT|ok|OK\nMARK|b1|point|ok|Fichier|A|||\n");
    await pending;
    expect(app.render().state.status).toBe("ready");
    expect(app.render().state.marks).toHaveLength(1);

    place = 'Documents · "facture"';
    await vi.advanceTimersByTimeAsync(400);
    expect(app.render().state.status).toBe("ready");
    place = "Images";
    await vi.advanceTimersByTimeAsync(400);
    expect(app.render().state.status).toBe("idle");
  });

  it("clears stale marks on forma:link-place-change even with identical URL and never auto-scans", async () => {
    linkWindowByIdMock.mockReturnValue({ ...DOM_WIN, id: "chrome", app: "Chrome", title: "Chrome" });
    providerOfMock.mockReturnValue({ place: "example.com" });
    askLinkAgentMock.mockResolvedValue("VERDICT|ok|Vu\nMARK|b1|point|ok|Point|Détail|||\n");
    const app = mount("chrome", "Chrome");
    await app.render().ask("Résume");
    expect(app.render().state.status).toBe("ready");
    winDispatch(new FakeCustomEvent(LINK_PLACE_CHANGE_EVENT, { detail: { windowId: "explorer" } }));
    expect(app.render().state.status).toBe("ready");
    winDispatch(new FakeCustomEvent(LINK_PLACE_CHANGE_EVENT, { detail: { windowId: "chrome", tabId: "tab-2", url: "https://example.com" } }));
    expect(app.render().state.status).toBe("idle");
    expect(app.render().state.marks).toHaveLength(0);
    expect(askLinkAgentMock).toHaveBeenCalledTimes(1);
  });

  it("clears marks on real-* win.title change without auto-scan and ignores transient null", async () => {
    let curWin: LinkWindow | undefined = { ...REAL_WIN, title: "Tab A — Chrome" };
    linkWindowByIdMock.mockImplementation(() => curWin);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [REAL_BLOCK] });
    askLinkAgentMock.mockResolvedValue("VERDICT|ok|Vu\nMARK|b1|chiffre|ok|Total|42 €|42 €|||\n");
    const app = mount("real-42", "Tab A — Chrome");
    await app.render().ask("Combien ?");
    expect(app.render().state.status).toBe("ready");
    curWin = undefined;
    await vi.advanceTimersByTimeAsync(400);
    expect(app.render().state.status).toBe("ready");
    curWin = { ...REAL_WIN, title: "Tab B — Chrome" };
    await vi.advanceTimersByTimeAsync(400);
    expect(app.render().state.status).toBe("idle");
    expect(app.render().state.marks).toHaveLength(0);
    expect(askLinkAgentMock).toHaveBeenCalledTimes(1);
  });

  it("recalibrates real-* relBox pins on forma:real-bounds-resize locally with zero auto-scan", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [{ id: "b1", text: "Facture 42 €", x: 20, y: 100, w: 100, h: 20 }] });
    askLinkAgentMock.mockResolvedValue("VERDICT|ok|Vu\nMARK|b1|chiffre|ok|Total|42 €|42 €|||\n");
    const app = mount("real-42", "Notes");
    await app.render().ask("Combien ?");
    expect(app.render().state.marks[0]?.relBox).toEqual({ x: 20, y: 100, w: 100, h: 20 });
    winDispatch(new FakeCustomEvent("forma:real-bounds-resize", { detail: { windowId: "real-42", x: 0, y: 0, w: 800, h: 600 } }));
    expect(app.render().state.marks[0]?.relBox).toEqual({ x: 40, y: 154, w: 200, h: 30 });
    winDispatch(new FakeCustomEvent("forma:real-bounds-resize", { detail: { windowId: "real-42", x: 0, y: 0, w: 400, h: 300 } }));
    expect(app.render().state.marks[0]?.relBox).toEqual({ x: 20, y: 100, w: 100, h: 20 });
    expect(askLinkAgentMock).toHaveBeenCalledTimes(1);
    expect(readRealWindowMock).toHaveBeenCalledTimes(1);
  });

  it("triggers /boost and /disk with offline hint even when real window returns 0 AX blocks", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [] });
    const app = mount("real-42", "Notes");
    await app.render().ask("/boost");
    const boostEv = dispatched.find((e) => e.type === LINK_DRAW_EVENT)?.detail as LinkDrawDetail | undefined;
    expect(boostEv).toMatchObject({ brief: "/boost", targetToolId: "sys-monitor" });
    expect(consumeOfflinePromptHint("/boost")).toBe(true);
    dispatched.length = 0;
    await app.render().ask("/disk");
    const diskEv = dispatched.find((e) => e.type === LINK_DRAW_EVENT)?.detail as LinkDrawDetail | undefined;
    expect(diskEv).toMatchObject({ brief: "/disk", targetToolId: "disk-map" });
    expect(consumeOfflinePromptHint("/disk")).toBe(true);
    expect(askLinkAgentMock).not.toHaveBeenCalled();
    expect(app.render().state.status).toBe("idle");
  });

  it("synthesizes a host win mark immediately during streaming when <<<CANVAS arrives without MARK lines", async () => {
    linkWindowByIdMock.mockReturnValue(REAL_WIN);
    readRealWindowMock.mockResolvedValue({ trusted: true, reason: "ok", blocks: [REAL_BLOCK] });
    let resolveAgent: (v: string) => void = () => {}, emitChunk: (t: string) => void = () => {};
    askLinkAgentMock.mockImplementation((_q: string, _h: unknown, _ctx: unknown, _lang: string, onChunk: (t: string) => void) => {
      emitChunk = onChunk; return new Promise<string>((r) => { resolveAgent = r; });
    });
    const app = mount("real-42", "Notes"), pending = app.render().ask("Traduis");
    await vi.advanceTimersByTimeAsync(0);
    const partial = '<<<CANVAS\nroot = Surface([tr])\ntr = TranslateCard("Bonjour", "EN → FR")\n>>>\n';
    emitChunk(partial);
    const mid = app.render().state;
    expect(mid).toMatchObject({ status: "thinking", marks: [{ anchor: "win" }] });
    expect(mid.canvasCode).toContain("TranslateCard(");
    resolveAgent(partial); await pending;
    expect(app.render().state).toMatchObject({ status: "ready", marks: [{ anchor: "win" }] });
  });
  it("intercepts Trait meme prompts (mega swarm / moge moi) directly in .rp-dock without calling askLinkAgent", async () => {
    const triggered: string[] = [], off = onTraitMeme((req) => { triggered.push(req.kind); return true; });
    try { linkWindowByIdMock.mockReturnValue(REAL_WIN); const app = mount("real-42", "Notes");
      expect(await app.render().ask("mega swarm")).toBe(true); expect(await app.render().ask("moge moi")).toBe(true); expect(await app.render().ask("mogue moi")).toBe(true);
      expect(triggered).toEqual(["swarm", "mog", "mog"]); expect(readRealWindowMock).not.toHaveBeenCalled(); expect(askLinkAgentMock).not.toHaveBeenCalled(); expect(app.render().state.status).toBe("idle");
    } finally { off(); }
  });
});
