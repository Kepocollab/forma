import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchAction } from "@/hooks/sessionHelpers";
import { assignFreshNotebookIds } from "./creationsBridge";
import {
  DESKTOP_RICH_ADDENDUM,
  FOLLOW_UP_SURFACE_ADDENDUM,
  STRICT_NOTEBOOK_ONLY,
  reconcileFollowUpProgram,
  type OverlayReplayReq,
} from "./desktopOpenUiHelpers";
import { buildOverlaySystemAddendum, createDesktopActionDispatcher, snapshotActiveSurface } from "./desktopOpenUiActions";
import { CANVAS_COMPACT_SIGNATURES } from "./lasso/lassoPrompt";

const { streamLivePatchMock, emitOutilToastMock } = vi.hoisted(() => ({
  streamLivePatchMock: vi.fn(),
  emitOutilToastMock: vi.fn(),
}));

vi.mock("@/engine/liveClient", () => ({
  streamLivePatch: streamLivePatchMock,
}));

vi.mock("@/openui/components/outils/cadre/outilKit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/openui/components/outils/cadre/outilKit")>();
  return { ...actual, emitOutilToast: emitOutilToastMock };
});

function stubClipboard(writeText: ((text: string) => Promise<void>) | undefined): () => void {
  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const nav = writeText ? { clipboard: { writeText }, language: "en-US" } : { language: "en-US" };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  return () => {
    if (prevDesc) Object.defineProperty(globalThis, "navigator", prevDesc);
    else Reflect.deleteProperty(globalThis, "navigator");
  };
}

function stubWindowOpen(): { openSpy: ReturnType<typeof vi.fn>; restore: () => void } {
  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const openSpy = vi.fn();
  Object.defineProperty(globalThis, "window", { value: { open: openSpy }, configurable: true });
  return {
    openSpy,
    restore: () => {
      if (prevDesc) Object.defineProperty(globalThis, "window", prevDesc);
      else Reflect.deleteProperty(globalThis, "window");
    },
  };
}

describe("dispatchAction (shared OpenUI action dispatcher)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles @CopySummary with title+body, body-only, missing clipboard, and rejection", async () => {
    const writeMock = vi.fn(async () => undefined);
    const restore = stubClipboard(writeMock);
    try {
      const notes: string[] = [];
      dispatchAction({ type: "CopySummary", params: { title: "Dinner", body: "30€ each" } }, { lang: "en", notify: (m) => notes.push(m) });
      await vi.waitFor(() => expect(notes).toHaveLength(1));
      expect(writeMock).toHaveBeenCalledWith("Dinner: 30€ each");
      expect(notes[0]).toBe("Summary copied.");

      dispatchAction({ type: "CopySummary", params: { body: "Plain summary" } }, { lang: "fr", notify: (m) => notes.push(m) });
      await vi.waitFor(() => expect(notes).toHaveLength(2));
      expect(writeMock).toHaveBeenLastCalledWith("Plain summary");
      expect(notes[1]).toBe("Résumé copié.");
    } finally {
      restore();
    }

    const restoreMissing = stubClipboard(undefined);
    try {
      const notes: string[] = [];
      dispatchAction({ type: "CopySummary", params: { title: "A", body: "B" } }, { lang: "en", notify: (m) => notes.push(m) });
      expect(notes).toEqual(["Copy unavailable."]);
    } finally {
      restoreMissing();
    }

    const rejectMock = vi.fn(async () => { throw new Error("denied"); });
    const restoreReject = stubClipboard(rejectMock);
    try {
      const notes: string[] = [];
      dispatchAction({ type: "CopySummary", params: { title: "A", body: "B" } }, { lang: "en", notify: (m) => notes.push(m) });
      await vi.waitFor(() => expect(notes).toEqual(["Copy failed."]));
    } finally {
      restoreReject();
    }
  });

  it("handles @OpenUrl for http/https and strictly blocks unsafe protocols", () => {
    const opened: string[] = [];
    const { openSpy, restore } = stubWindowOpen();
    try {
      dispatchAction({ type: "open_url", params: { url: "https://example.com/docs" } }, { openUrl: (u) => opened.push(u) });
      dispatchAction({ type: "open_url", params: { url: "http://localhost:3000/page" } }, {});
      expect(opened).toEqual(["https://example.com/docs"]);
      expect(openSpy).toHaveBeenCalledWith("http://localhost:3000/page", "_blank", "noopener,noreferrer");

      const unsafe = ["javascript:alert(1)", "data:text/html,<h1>x</h1>", "/relative/path", "file:///etc/passwd", ""];
      for (const url of unsafe) {
        dispatchAction({ type: "open_url", params: { url } }, { openUrl: (u) => opened.push(u) });
        dispatchAction({ type: "open_url", params: { url } }, {});
      }
      expect(opened).toHaveLength(1);
      expect(openSpy).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("handles @PatchSurface and @ToAssistant (continue_conversation)", () => {
    const patches: unknown[] = [];
    const followUps: unknown[] = [];
    dispatchAction(
      { type: "PatchSurface", params: { patchId: "add-row", label: "Added row", instruction: "Append one item" } },
      { patchSurface: (p) => patches.push(p) },
    );
    dispatchAction({ type: "PatchSurface", params: { patchId: "   " } }, { patchSurface: (p) => patches.push(p) });
    expect(patches).toEqual([{ patchId: "add-row", label: "Added row", instruction: "Append one item" }]);

    dispatchAction(
      { type: "continue_conversation", humanFriendlyMessage: "Compare with Lyon", params: { context: { city: "Paris" } } },
      { continueConversation: (c) => followUps.push(c) },
    );
    dispatchAction(
      { type: "continue_conversation", humanFriendlyMessage: "  ", params: { message: "Fallback message" } },
      { continueConversation: (c) => followUps.push(c) },
    );
    dispatchAction({ type: "continue_conversation", humanFriendlyMessage: "  ", params: {} }, { continueConversation: (c) => followUps.push(c) });
    expect(followUps).toEqual([
      { prompt: "Compare with Lyon", context: { city: "Paris" } },
      { prompt: "Fallback message" },
    ]);
  });
});

describe("Desktop OpenUI action dispatcher integration", () => {
  beforeEach(() => {
    streamLivePatchMock.mockReset();
    emitOutilToastMock.mockReset();
  });

  function setupDispatcher(initialCode: string, initialState: Record<string, unknown> = {}) {
    const codeRef = { current: initialCode };
    const stateRef = { current: initialState };
    const patchAbortRef: { current: AbortController | null } = { current: null };
    const applied: Array<{ code: string; preserveState: boolean }> = [];
    const replays: OverlayReplayReq[] = [];
    const statuses: string[] = [];
    const controller = createDesktopActionDispatcher({
      getTaskId: () => 42,
      getLang: () => "fr",
      codeRef,
      stateRef,
      patchAbortRef,
      applyProgram: (nextCode, preserveState) => {
        codeRef.current = nextCode;
        applied.push({ code: nextCode, preserveState });
      },
      setReplay: (req) => replays.push(req),
      onStatus: (phase) => statuses.push(phase),
    });
    return { controller, codeRef, stateRef, patchAbortRef, applied, replays, statuses };
  }

  it("wires @CopySummary and @OpenUrl through toast and safe window.open", async () => {
    const writeMock = vi.fn(async () => undefined);
    const restoreClip = stubClipboard(writeMock);
    const { openSpy, restore: restoreWin } = stubWindowOpen();
    try {
      const { controller } = setupDispatcher('root = Surface([nb])\n$nb = ""\nnb = NotebookBoard("Notes", "lined", ["• A"], $nb, "fr")');
      controller.handleAction({ type: "CopySummary", params: { title: "Recap", body: "RDV 22h30" } });
      await vi.waitFor(() => expect(emitOutilToastMock).toHaveBeenCalledWith("Résumé copié."));
      expect(writeMock).toHaveBeenCalledWith("Recap: RDV 22h30");

      controller.handleAction({ type: "open_url", params: { url: "https://forma.studio" } });
      controller.handleAction({ type: "open_url", params: { url: "javascript:void(0)" } });
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenCalledWith("https://forma.studio/", "_blank", "noopener,noreferrer");
    } finally {
      restoreClip();
      restoreWin();
    }
  });

  it("applies @PatchSurface in place via streamLivePatch while preserving live $state and handles errors safely", async () => {
    const baseCode = 'root = Surface([bill])\n$bill = ""\nbill = BillSplit("Bistro", ["Moi", "Alex"], ["Pizza:24"], 10, $bill, "fr")';
    const patchedCode = 'root = Surface([bill])\n$bill = "{\\"tip\\":15}"\nbill = BillSplit("Bistro", ["Moi", "Alex", "Boss"], ["Pizza:24"], 15, $bill, "fr")';
    const liveState = { $bill: '{"tip":15}' };
    streamLivePatchMock.mockResolvedValueOnce({ patchCode: "bill = ...", mergedCode: patchedCode });

    const { controller, codeRef, applied, statuses } = setupDispatcher(baseCode, liveState);
    controller.handleAction({ type: "PatchSurface", params: { patchId: "add-boss", label: "Boss ajouté" } });

    await vi.waitFor(() => expect(applied).toHaveLength(1));
    expect(streamLivePatchMock).toHaveBeenCalledWith(expect.objectContaining({
      patchId: "add-boss",
      label: "Boss ajouté",
      liveState,
      currentCode: expect.stringContaining('$bill = "{\\"tip\\":15}"'),
    }));
    expect(applied[0]).toEqual({ code: patchedCode, preserveState: true });
    expect(emitOutilToastMock).toHaveBeenCalledWith("Boss ajouté");
    expect(statuses).toContain("work");

    // Patch error must keep active surface intact and emit toast cleanly.
    streamLivePatchMock.mockRejectedValueOnce(new Error("network down"));
    controller.handleAction({ type: "PatchSurface", params: { patchId: "broken", label: "Broken" } });
    await vi.waitFor(() => expect(statuses[statuses.length - 1]).toBe("error"));
    expect(codeRef.current).toBe(patchedCode);
    expect(applied).toHaveLength(1);
    expect(emitOutilToastMock).toHaveBeenLastCalledWith("Mise à jour impossible pour le moment.");
  });

  it("replays @ToAssistant with live currentCode+$state, mode='auto', and targetToolId=undefined", () => {
    const baseCode = 'root = Surface([bill])\n$bill = ""\nbill = BillSplit("Bistro", ["Moi", "Alex"], ["Pizza:24"], 10, $bill, "fr")';
    const { controller, replays } = setupDispatcher(baseCode, { $bill: '{"people":["Moi","Alex","Sam"]}' });
    controller.handleAction({
      type: "continue_conversation",
      humanFriendlyMessage: "Ajoute aussi mon boss et décale à 22h30",
      params: { context: { shift: "22:30" } },
    });
    expect(replays).toHaveLength(1);
    expect(replays[0]).toMatchObject({
      taskId: 42,
      mode: "auto",
      targetToolId: undefined,
    });
    expect(replays[0]?.prompt).toContain("Ajoute aussi mon boss et décale à 22h30");
    expect(replays[0]?.prompt).toContain('{"shift":"22:30"}');
    expect(replays[0]?.baseCode).toContain('$bill = "{\\"people\\":[\\"Moi\\",\\"Alex\\",\\"Sam\\"]}"');
  });

  it("injects CANVAS_COMPACT_SIGNATURES into streamLivePatch when patching a TRAIT Canvas surface", async () => {
    const sc = 'root = Surface([sc])\n$s = ""\nsc = ScatterPlot("Bench", "Coût", "Score", "low", "high", $s, [p1])\np1 = ScatterPoint("a", "Flash", 0.35, 74)';
    streamLivePatchMock.mockResolvedValueOnce({ patchCode: "sc = ...", mergedCode: sc });
    const { controller, applied } = setupDispatcher(sc);
    controller.handleAction({ type: "PatchSurface", params: { patchId: "add-pt", label: "Maj", instruction: "Ajoute Pro" } });
    await vi.waitFor(() => expect(applied).toHaveLength(1));
    expect(streamLivePatchMock).toHaveBeenCalledWith(expect.objectContaining({ systemAddendum: CANVAS_COMPACT_SIGNATURES }));
  });
});

describe("root-first Notebook streaming & follow-up program reconciliation", () => {
  it("keeps root = Surface(...) on line 1 in STRICT_NOTEBOOK_ONLY and assignFreshNotebookIds", () => {
    const emitBlock = STRICT_NOTEBOOK_ONLY.split("Emit ONLY:\n")[1] ?? "";
    const emitLines = emitBlock.split("\n");
    expect(emitLines[0]).toBe("root = Surface([nb])");
    expect(emitLines[1]).toBe('$notebook = ""');
    expect(emitLines[2]).toMatch(/^nb = NotebookBoard\(/);

    expect(DESKTOP_RICH_ADDENDUM).not.toContain("ComparisonBoard");
    expect(DESKTOP_RICH_ADDENDUM).not.toContain("EvidenceGrid");

    const rootFirstInput = 'root = Surface([nb])\n$notebook = ""\nnb = NotebookBoard("Notes", "lined", ["• A"], $notebook, "fr")';
    const freshA = assignFreshNotebookIds(rootFirstInput).split("\n");
    expect(freshA[0]).toMatch(/^root = Surface\(\[nb\d+\]\)$/);
    expect(freshA[1]).toMatch(/^\$notebook\d+ = ""$/);

    const rootLastInput = '$notebook = ""\nnb = NotebookBoard("Notes", "lined", ["• A"], $notebook, "fr")\nroot = Surface([nb])';
    const freshB = assignFreshNotebookIds(rootLastInput).split("\n");
    expect(freshB[0]).toMatch(/^root = Surface\(\[nb\d+\]\)$/);
    expect(freshB[1]).toMatch(/^\$notebook\d+ = ""$/);
  });

  it("updates open tools in place without duplication and merges genuinely disjoint tools", () => {
    const openBill = 'root = Surface([bill])\n$bill = ""\nbill = BillSplit("Bistro", ["Moi", "Alex"], ["Dîner:90"], 10, $bill, "fr")';
    const updatedBillAndLeave = [
      "root = Surface([bill, leave])",
      '$bill = ""',
      '$leave = ""',
      'bill = BillSplit("Bistro", ["Moi", "Alex", "Boss"], ["Dîner:90"], 10, $bill, "fr")',
      'leave = LeaveWhen("Dîner", "22:30", "walk", 10, $leave, "fr")',
    ].join("\n");

    const inPlace = reconcileFollowUpProgram(openBill, updatedBillAndLeave);
    expect(inPlace).toBe(updatedBillAndLeave);
    expect(inPlace.match(/\bBillSplit\s*\(/g)?.length).toBe(1);

    const surgicalPatch = 'bill = BillSplit("Bistro", ["Moi", "Alex", "Boss"], ["Dîner:90"], 10, $bill, "fr")';
    const patched = reconcileFollowUpProgram(openBill, surgicalPatch);
    expect(patched).toContain("root = Surface([bill])");
    expect(patched).toContain('"Boss"');
    expect(patched.match(/\bBillSplit\s*\(/g)?.length).toBe(1);

    const disjointTimer = 'root = Surface([timer])\n$timer = ""\ntimer = KitchenTimer("Pâtes", 10, $timer, "fr")';
    const merged = reconcileFollowUpProgram(openBill, disjointTimer);
    expect(merged).toContain("BillSplit(");
    expect(merged).toContain("KitchenTimer(");
    expect(merged).toContain("root = Surface([bill, timer])");

    expect(snapshotActiveSurface(openBill, { $bill: '{"tip":12}' })).toContain('$bill = "{\\"tip\\":12}"');
    expect(buildOverlaySystemAddendum(undefined, false, true, "fr")).toContain(FOLLOW_UP_SURFACE_ADDENDUM);
  });
});
