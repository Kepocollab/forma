import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyAccessoryIntent } from "@/components/companion/trait/accessories/accessoryIntent";
import { resetTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { SavedFolderButton } from "@/components/creations/SavedFolderIcon";
import { HomeRecentCreations } from "@/components/HomeHeroStarters";
import { clearLiveKey, configureLiveKey } from "@/engine/liveClient";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { rankCandidates, normalizeWeights } from "@/openui/components/interactive/weightedContext";
import { OutilFallback } from "@/openui/components/outils/cadre/OutilStatusCards";
import { WidgetActionBar } from "@/openui/components/outils/cadre/WidgetActionBar";
import { resetOutilBudgetForTests, saveLastToolState } from "@/openui/components/outils/cadre/outilBudgetStore";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import { buildDesktopCompareFallback } from "@/openui/toolStrictPrompts";
import { getSavedCreationById, resetSavedCreationsForTests, saveCreation } from "@/storage/savedCreations";
import { executeDesktopPrompt, type CompanionRunnerEnv } from "./companionRunner";
import { fetchCompanionRawWithStatus } from "./companionStream";
import { prepareRestoredCreation } from "./creationsBridge";
import { resolveDesktopToolContext } from "./desktopTools";
import { createInitialFs } from "./explorerFs";
import { OpenUiCodeSheet, summarizeStateValue } from "./OpenUiCodeSheet";
import { autosaveReopenedCreation } from "./savedCreationSync";

const formaSchema = formaLibrary.toJSONSchema();

function sseResponse(frames: string[], status = 200): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) { for (const f of frames) ctrl.enqueue(enc.encode(f)); ctrl.close(); },
  });
  return new Response(body, { status, headers: { "Content-Type": "text/event-stream" } });
}

beforeEach(() => {
  resetTraitOutfit();
  resetOutilBudgetForTests();
  resetSavedCreationsForTests();
});

afterEach(async () => {
  await clearLiveKey();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Batch 1 & 2 — Modal z-index, 1-click </> inspector, live $state + WeightedMatrix serialization", () => {
  it("lifts FormaModelPicker menu above LiveConnectModal (z-[280] > z-[260]) and moves .oui-sheet off the left icon column", () => {
    const picker = readFileSync(resolve(process.cwd(), "src/components/studio/FormaModelPicker.tsx"), "utf8");
    const sheetCss = readFileSync(resolve(process.cwd(), "src/styles/openuiCodeSheet.css"), "utf8");
    expect(picker).toContain("z-[280]");
    expect(picker).not.toContain("z-[120]");
    expect(sheetCss).toContain("right: 20px; bottom: max(66px,");
    expect(sheetCss).not.toContain("left: 24px; bottom: 68px;");
  });

  it("renders discrete </> Code2 button in WidgetActionBar and shows >28 lines, token savings & all state types in OpenUiCodeSheet", () => {
    const bar = renderToStaticMarkup(createElement(WidgetActionBar, { lang: "en", onInspectCode: vi.fn(), onClose: vi.fn() }));
    expect(bar).toContain('data-testid="widget-action-code"');
    expect(bar).toContain('aria-label="OpenUI Lang"');

    const longCode = Array.from({ length: 34 }, (_, i) => `$v${i} = ${i}`).join("\n");
    const html = renderToStaticMarkup(createElement(OpenUiCodeSheet, {
      open: true, streaming: false, lang: "en", onClose: () => undefined, code: longCode,
      state: { $w0: 80, $done: true, "weightedMatrix.customCriteria": { value: [{ id: "c9", label: "Support", weight: 70 }] } },
    }));
    expect(html).toContain("$v33");
    expect(html).toContain('data-testid="openui-code-metrics"');
    expect(html).toContain("34 lines");
    expect(html).toContain("vs JSON");
    expect(html).toContain("80");
    expect(html).toContain("true");
    expect(html).toContain("Support");
    expect(summarizeStateValue({ value: 42 }, false)).toBe("42");
    expect(summarizeStateValue(false, false)).toBe("false");
    expect(summarizeStateValue({ opt0: [90, 50] }, false)).toBe("{ opt0 }");
  });

  it("serializes BillSplit $state and WeightedMatrix board edits into valid zero-error OpenUI Lang 1.0", () => {
    const base = buildDesktopCompareFallback("Rent vs Buy", "en")!;
    const updated = applyStateOverridesToCode(base, {
      $w0: { value: 80 },
      "weightedMatrix.criterionLabels": { value: { c0: "Cashflow" } },
      "weightedMatrix.scoreOverrides": { value: { opt0: [90, 65, 40, 80] } },
      "weightedMatrix.customCriteria": { value: [{ id: "crit-1", label: "Tax", weight: 60 }] },
      "weightedMatrix.customCandidates": { value: [{ id: "custom-1", name: "Co-op", meta: "$1.8k/mo", scores: [65, 60, 70, 55], highlight: "Balanced", tradeoff: "Board approval" }] },
    });
    expect(updated).toContain("$w0 = 80");
    expect(updated).toContain('"Cashflow"');
    expect(updated).toContain("[90, 65, 40, 80]");
    expect(updated).toContain('MatrixCriterion("crit-1", "Tax"');
    expect(updated).toContain('MatrixCandidate("custom-1", "Co-op"');
    const parsed = createParser(formaSchema, "Surface").parse(updated);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);

    // prepareRestoredCreation keeps WeightedMatrix custom arrays in initialState without duplicating them into code
    const restored = prepareRestoredCreation({
      v: 1, id: "m1", kind: "rich", title: "Rent vs Buy", ink: "prussian", code: base,
      state: { $w0: 75, "weightedMatrix.customCriteria": [{ id: "crit-1", label: "Tax", weight: 60 }] },
      preview: { kind: "rich", lines: [] }, createdAt: 1, updatedAt: 1,
    });
    expect(restored.code).toContain("$w0 = 75");
    expect(restored.code).not.toContain('MatrixCriterion("crit-1"');
    expect(restored.state["weightedMatrix.customCriteria"]).toEqual([{ id: "crit-1", label: "Tax", weight: 60 }]);
  });
});

describe("Batch 3 — Slow Burn reopened-creation autosave & Home Saved/Recent UI", () => {
  it("autosaves reopened creation edits into the same SavedCreation.id and renders Home Recent only when populated", () => {
    const emptyRecent = renderToStaticMarkup(createElement(HomeRecentCreations, { lang: "en" }));
    expect(emptyRecent).toContain('data-open="false"');
    expect(emptyRecent).not.toContain('data-testid="forma-home-recent"');
    const folderHtml = renderToStaticMarkup(createElement(SavedFolderButton, { lang: "en" }));
    expect(folderHtml).toContain('data-testid="home-saved-folder-label"');
    expect(folderHtml).toContain(">Saved<");

    const code = '$stAddition = ""\nadd = BillSplit("Bistro", ["You", "Maya"], ["Pasta:18:1,1"], 0, $stAddition, "en")\nroot = Surface([add])';
    const { item } = saveCreation({ kind: "outil", toolId: "addition", title: "Bistro", ink: "prussian", code, state: { $stAddition: '{"tip":0}' } });
    saveLastToolState("addition", { sig: "v1", state: { place: "Bistro", people: ["You", "Maya"], items: [{ id: "1", name: "Pasta", price: 18, who: [true, true] }], tip: 10, payer: 0 } });
    const updated = autosaveReopenedCreation({ creation: item, code, state: { $stAddition: { value: '{"tip":10}' } } });
    expect(updated?.id).toBe(item.id);
    expect(getSavedCreationById(item.id)?.state.$stAddition).toBe('{"tip":10}');
    expect(getSavedCreationById(item.id)?.toolStateSnapshot).toBeDefined();

    const recentHtml = renderToStaticMarkup(createElement(HomeRecentCreations, { lang: "en" }));
    expect(recentHtml).toContain('data-testid="forma-home-recent"');
    expect(recentHtml).toContain("Recent");
    expect(recentHtml).toContain("Bistro");
  });
});

describe("Batch 4 & 5 — BYOK companion stream, OutilFallback local button, active-surface routing & desktop files", () => {
  it("forwards RAM BYOK key on companion router calls and falls back to direct provider stream on static 404", async () => {
    vi.stubGlobal("window", { location: { hostname: "forma.vercel.app" } });
    const fixtureKey = ["fixture", "byok", "token", "1234567890"].join("-");
    await configureLiveKey({ apiKey: fixtureKey, provider: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-6-luna" });
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: String(init?.body ?? "") });
      if (u === "/api/live") return new Response("Not Found", { status: 404 });
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: "[OPEN:addition]" } }] })}\n\n`,
        "data: [DONE]\n\n",
      ]);
    }));
    const res = await fetchCompanionRawWithStatus("Split dinner", "STRICT: test");
    expect(res.text).toBe("[OPEN:addition]");
    expect(calls[0]?.url).toBe("/api/live");
    expect(calls[0]?.body).toContain(fixtureKey);
    expect(calls[1]?.url).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("renders Open locally / Mode local button on OutilFallback and defaults omitted lang to host/EN", () => {
    const enHost: FormaHost = { workspaceId: "w", lang: "en", readOnly: false, run: null, progress: null, stop: () => undefined, regenerate: () => undefined };
    const html = renderToStaticMarkup(createElement(FormaHostContext.Provider, { value: enHost },
      createElement(OutilFallback.component, { props: { title: "Quota", note: "Try again" }, renderNode: () => null })));
    expect(html).toContain('data-testid="outil-fallback-local"');
    expect(html).toContain("Open locally");
    expect(html).toContain("Retry");
  });

  it("never hijacks non-reflexive active-surface follow-ups to dress Trait and keeps ordinary words off simulated desktop files", () => {
    const bare = { eyes: null, head: null, hand: null };
    expect(classifyAccessoryIntent("add coffee", bare, { hasActiveSurface: true })).toBeNull();
    expect(classifyAccessoryIntent("ajoute une baguette", bare, { hasActiveSurface: true })).toBeNull();
    expect(classifyAccessoryIntent("remove coffee", bare, { hasActiveSurface: true })).toBeNull();
    expect(classifyAccessoryIntent("mets-toi des lunettes", bare, { hasActiveSurface: true })).not.toBeNull();
    expect(classifyAccessoryIntent("enlève ton chapeau", { eyes: null, head: "hat-fedora", hand: null }, { hasActiveSurface: true })).toEqual({ kind: "remove", categories: ["head"] });

    const desk = createInitialFs("en");
    for (const ordinary of ["Create a budget dashboard for my launch", "Morning routine at 7am", "Paris vs Lyon", "Plan my launch"]) {
      expect(resolveDesktopToolContext(ordinary, desk, "en"), ordinary).toBeNull();
    }
    expect(resolveDesktopToolContext("Read Budget_Q4.csv", desk, "en")?.matchedNames).toContain("Budget_Q4.csv");
    expect(resolveDesktopToolContext("Summarize my budget file", desk, "en")?.matchedNames).toContain("Budget_Q4.csv");
    expect(resolveDesktopToolContext("List my Documents folder", desk, "en")).not.toBeNull();
  });

  it("does not short-circuit live dashboard/breakdown prompts to mono-tool STRICT and reorders compare fallback on weight drag", async () => {
    const fetchMock = vi.fn(async () => sseResponse([`data: ${JSON.stringify({ delta: "[DRAW]" })}\n\n`, "data: [DONE]\n\n"]));
    vi.stubGlobal("fetch", fetchMock);
    const openCalls: Array<{ mode?: string; toolId?: string }> = [];
    const env: CompanionRunnerEnv = {
      lang: "en", isCurrent: () => true, after: (_ms, fn) => fn(), setBase: () => {}, fireCue: () => {}, pulseActor: () => {}, showCannot: () => {}, setAbort: () => {},
      ops: { onOpenChromeSearch: () => {}, onOpenExplorer: () => {}, onRunOpenUiPrompt: (_p, _c, mode, toolId) => { openCalls.push({ mode, toolId }); } },
    };
    executeDesktopPrompt("Monthly budget envelopes dashboard breakdown with charts", "", env);
    await vi.waitFor(() => expect(openCalls).toHaveLength(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(openCalls[0]).toEqual({ mode: "rich", toolId: undefined });

    // Compare fallback starter profiles visibly flip #1 when Criterion 2 weight increases
    const cands = [
      { id: "opt0", name: "Rent", meta: "", scores: [70, 65, 40], highlight: "", tradeoff: "" },
      { id: "opt1", name: "Buy", meta: "", scores: [40, 45, 75], highlight: "", tradeoff: "" },
    ];
    const wCostHeavy = normalizeWeights([{ id: "c0", label: "Cost", weight: 90 }, { id: "c1", label: "Flex", weight: 30 }, { id: "c2", label: "Value", weight: 10 }]);
    const wValueHeavy = normalizeWeights([{ id: "c0", label: "Cost", weight: 10 }, { id: "c1", label: "Flex", weight: 10 }, { id: "c2", label: "Value", weight: 90 }]);
    expect(rankCandidates(cands, wCostHeavy)[0]?.id).toBe("opt0");
    expect(rankCandidates(cands, wValueHeavy)[0]?.id).toBe("opt1");
  });
});
