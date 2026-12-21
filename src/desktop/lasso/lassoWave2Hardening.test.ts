import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenUiProofPanel } from "@/components/studio/OpenUiProofPanel";
import { buildOpenUiPromptForAction, COMPANION_ACTION_PROMPT } from "@/desktop/companionAction";
import { reconcileFollowUpState } from "@/desktop/desktopFollowUpState";
import { LinkCanvasSlot } from "@/desktop/link/LinkCanvasSlot";
import { askLinkAgent, type LinkContext } from "@/desktop/link/linkAgent";
import { linkCanvasPromptRules } from "@/desktop/link/linkCanvasProtocol";
import { MarkCard } from "@/desktop/link/RepereCard";
import { CARD_CANVAS_W, cardPlace, dockPlace } from "@/desktop/link/repereGeometry";
import { parseReperes, replyForHistory } from "@/desktop/link/repereProtocol";
import { streamBrowserCompletion } from "@/engine/browserLive";
import { clearLiveKey, configureLiveKey } from "@/engine/liveClient";
import { PATCH_MODE_ADDENDUM, validateOpenUiProgram } from "@/engine/liveRepair";
import { extractOpenUiProgram } from "@/engine/liveShared";
import { extractVisibleToolTitle } from "@/engine/toolTitle";
import { formaLibrary } from "@/openui/library";
import { inspectOpenUiProof } from "@/openui/openUiProofData";
import { extractProgramStringLiterals, resolveSurfaceLang } from "@/openui/surfaceLang";
import { PATCH_ADDENDUM as SERVER_PATCH_ADDENDUM } from "../../../server/liveAttachments";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import { buildCanvasStrictPrompt, CANVAS_COMPACT_SIGNATURES } from "./lassoPrompt";
import { detectCanvasSurfaceMeta, previewLassoPatchChunk } from "./lassoSessionHelpers";
import type { LassoRegionCapture } from "./lassoTypes";

const enc = new TextEncoder();

function sseResp(chunks: readonly string[]): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(ctrl) { for (const c of chunks) ctrl.enqueue(enc.encode(c)); ctrl.close(); },
  }), { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

function makeRegion(lines: readonly string[], title = "Capture"): LassoRegionCapture {
  const textBlocks = lines.map((text, i) => ({ id: `b${i + 1}`, text, rect: { x: 10, y: 10 + i * 24, w: 300, h: 20 } }));
  return {
    id: "r1", rect: { x: 10, y: 10, w: 320, h: 120 }, points: [], textBlocks,
    textSummary: textBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"),
    maskedCount: 0, privateHit: false, sourceKind: "dom", windowMeta: { app: "Safari", title },
  };
}

function parseRustPatchAddendum(): string {
  const src = readFileSync(path.resolve(process.cwd(), "engine-rs/src/live/patch.rs"), "utf8");
  const m = /pub\(crate\)\s+const\s+PATCH_ADDENDUM:\s*&str\s*=\s*"([\s\S]*?)";/.exec(src);
  expect(m?.[1]).toBeTruthy();
  return m![1]!.replace(/\\\r?\n/g, "").replace(/\\n/g, "\n").replace(/\\"/g, '"');
}

describe("Wave 2 Lot A — Items 6, 7 & 8 (Zero-flash Refine, State, Patch Sync, Link Memory/BYOK, Lang, Routing, Branding, Offline)", () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("cleanup")));
    await clearLiveKey();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Item 6: previewLassoPatchChunk prevents blank flash, reconcileFollowUpState preserves Canvas $state, and PATCH_ADDENDUM stays byte-identical in TS/Server/Rust", () => {
    const base = [
      "root = Surface([lf])", '$values = "{\\"tokens\\":50}"',
      'lf = LiveFormula("Coût API", "tokens * rate", "Total", "$", [v1, v2], $values)',
      'v1 = FormulaVar("tokens", "Volume", 20, 1, 200, 1, "M")',
      'v2 = FormulaVar("rate", "Tarif", 1.2, 0.1, 10, 0.1, "$/1M")',
    ].join("\n");
    // Unmerged partial fragment returns null (keeps existing surface visible, zero flash!).
    expect(previewLassoPatchChunk(base, 'lf = LiveFormula("Coût', "Renomme", {})).toBeNull();
    // Valid delta merges against baked into a complete renderable surface.
    const validDelta = 'lf = LiveFormula("Coût mensuel", "tokens * rate", "Total", "$", [v1, v2], $values)';
    const mergedPreview = previewLassoPatchChunk(base, validDelta, "Renomme", {});
    expect(mergedPreview).toContain("root = Surface([lf])");
    expect(mergedPreview).toContain("Coût mensuel");

    // Slow Burn $state: Canvas interactive vars ($values JSON, $focus, $selected, $active) survive prop edits!
    const nextCode = base.replace("Coût API", "Coût API mensuel");
    const rec = reconcileFollowUpState(base, nextCode, { $values: '{"tokens":50}' });
    expect(rec.state.$values).toBe('{"tokens":50}');
    expect(rec.rehydrate).toBe(false);
    expect(rec.code).toContain('$values = "{\\"tokens\\":50}"');

    const axisBase = 'root = Surface([ax])\n$focus = "80"\nax = AxisCompare("A × B", "A", "B", $focus, [r1])\nr1 = AxisRow("p", "Prix", "10€", "20€", "left")';
    const axisNext = axisBase.replace("A × B", "Train × Bus");
    expect(reconcileFollowUpState(axisBase, axisNext, { $focus: "80" }).state.$focus).toBe("80");

    // Even if an LLM refine echoes `$values = ""`, live Canvas slider state is preserved.
    const echoedBlank = nextCode.replace('$values = "{\\"tokens\\":50}"', '$values = ""');
    const kept = reconcileFollowUpState(base, echoedBlank, { $values: '{"tokens":50}' });
    expect(kept.state.$values).toBe('{"tokens":50}');
    expect(kept.code).toContain('$values = "{\\"tokens\\":50}"');

    // Exact byte-for-byte parity across client TS, server TS, and Rust sidecar + inline-array rule.
    const rustAddendum = parseRustPatchAddendum();
    expect(PATCH_MODE_ADDENDUM).toContain("whose array items were written inline");
    expect(SERVER_PATCH_ADDENDUM).toBe(PATCH_MODE_ADDENDUM);
    expect(rustAddendum).toBe(PATCH_MODE_ADDENDUM);
  });

  it("Item 7: Link serializes bounded <=900c <<<CANVAS in history, forwards history & patch fields in BYOK, widens Canvas RepereCard to 380px, and injects Canvas patch signatures", async () => {
    const shortCanvas = 'root = Surface([tr])\ntr = TranslateCard("Bonjour.", "EN → FR")';
    const hShort = replyForHistory({ verdict: { tone: "ok", label: "Traduit" }, marks: [], canvasCode: shortCanvas });
    expect(hShort).toContain("<<<CANVAS\nroot = Surface([tr])");
    expect(hShort).toContain("\n>>>");

    const hugeCanvas = `root = Surface([sc])\n$f = ""\n${Array.from({ length: 40 }, (_, i) => `p${i} = InkPath("p${i}", "M ${i} 10 L ${i + 20} 40", "stroke")`).join("\n")}`;
    const hBig = replyForHistory({ verdict: null, marks: [], canvasCode: hugeCanvas });
    expect(hBig.startsWith("<<<CANVAS\n")).toBe(true);
    expect(hBig.endsWith("\n>>>")).toBe(true);
    expect(hBig.length).toBeLessThanOrEqual(900);

    // Direct BYOK fallback in askLinkAgent forwards prior multi-turn history (incl. <<<CANVAS).
    vi.stubGlobal("location", { hostname: "trait.vercel.app" });
    await configureLiveKey({ apiKey: "fixture-byok-hist", provider: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-6-luna" });
    type ReqBody = { messages?: Array<{ role: string; content: string }> };
    const capturedBodies: ReqBody[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) === "/api/live") return new Response("missing", { status: 404 });
      capturedBodies.push(JSON.parse(String(init?.body)) as ReqBody);
      return sseResp([`data: ${JSON.stringify({ choices: [{ delta: { content: "VERDICT|ok|Mis à jour" } }] })}\n\n`, "data: [DONE]\n\n"]);
    }));
    const ctx: LinkContext = { title: "Doc", blocks: "[b1] Hello" };
    await askLinkAgent("Passe en anglais", [{ role: "user", content: "Traduis" }, { role: "assistant", content: hShort }], ctx, "fr", () => {}, new AbortController().signal);
    expect(capturedBodies[0]?.messages?.some((m) => m.role === "assistant" && m.content.includes("<<<CANVAS"))).toBe(true);

    // browserLive mode: "patch" aligns patchId, instruction, and liveState with server/liveAttachments.
    const patchBodies: ReqBody[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      patchBodies.push(JSON.parse(String(init?.body)) as ReqBody);
      return sseResp([`data: ${JSON.stringify({ choices: [{ delta: { content: 'root = Surface([tr])\ntr = TranslateCard("Hi", "FR → EN")\n' } }] })}\n\n`, "data: [DONE]\n\n"]);
    }));
    await streamBrowserCompletion({
      config: { apiKey: "fixture-byok-patch", provider: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-6-luna" },
      mode: "patch", prompt: "fallback", patchId: "refine-1", instruction: "Change to EN",
      liveState: { $focus: "front" }, currentCode: shortCanvas, signal: new AbortController().signal, onCode: () => {},
    });
    const userMsg = patchBodies[0]?.messages?.find((m) => m.role === "user")?.content ?? "";
    expect(userMsg).toContain("Patch the current surface in place: Change to EN");
    expect(userMsg).toContain("Patch id: refine-1");
    expect(userMsg).toContain('Live $state: {"$focus":"front"}');

    // RepereCard widens to 380px with data-has-canvas and LinkCanvasSlot hides duplicate titles.
    const scr = { vw: 1440, vh: 900, bottom: 852 };
    const winBox = { x: 80, y: 100, w: 500, h: 360 };
    const placedWide = cardPlace(winBox, { x: 100, y: 160, w: 120, h: 24 }, 220, dockPlace(winBox, scr), scr, [], { cardWidth: CARD_CANVAS_W });
    expect(placedWide.w).toBe(380);
    const tight = { vw: 660, vh: 800, bottom: 752 };
    expect(cardPlace({ x: 0, y: 0, w: 660, h: 752 }, { x: 20, y: 100, w: 100, h: 20 }, 200, dockPlace({ x: 0, y: 0, w: 660, h: 752 }, tight), tight, [], { cardWidth: 800 }).w).toBe(636);

    const cardHtml = renderToStaticMarkup(createElement(MarkCard, {
      lang: "fr", mark: { anchor: "win", form: "reponse", tone: "info", title: "Bench", body: "", el: null, status: "open" },
      index: 0, count: 1, canvasCode: shortCanvas, onStep: () => {}, onAct: () => {}, onUndo: () => {}, onClose: () => {},
    }));
    expect(cardHtml).toContain('data-has-canvas="true"');
    const slotHtml = renderToStaticMarkup(createElement(LinkCanvasSlot, { code: shortCanvas, lang: "fr", streaming: false, title: "Bench" }));
    expect(slotHtml).toContain('data-hide-canvas-title="true"');
    expect(slotHtml).toContain('data-hide-surface-header="true"');
  });

  it("Item 8: fixes surfaceLang $/1M & SVG paths, Companion Canvas routing, line-start fences, InkScene+GlossCard title dedup, trait-openui branding, and offline everyday conversions/errors", () => {
    // surfaceLang: French $/1M benchmark stays French; Canvas enums & SVG paths ignored.
    const frBench = [
      "root = Surface([sc])", '$s = ""',
      'sc = ScatterPlot("Comparatif modèles", "Coût $/1M tok", "Qualité", "low", "high", $s, [p1])',
      'p1 = ScatterPoint("p1", "Flash", 0.35, 74)',
    ].join("\n");
    expect(resolveSurfaceLang("Benchmark $/1M", frBench, "fr")).toBe("fr");
    const svgCode = 'root = Surface([s])\n$f = ""\ns = InkScene(320, 160, "amber", $f, [p1, p2], [])\np1 = InkPath("p1", "M 10 20 L 200 100", "stroke", "prussian")\np2 = InkPath("p2", "M10-20L100-40Z", "stroke")';
    expect(extractProgramStringLiterals(svgCode)).toEqual([]);
    const frFlowEdges = 'root = Surface([f])\n$a = ""\nf = StepFlow("Diagnostic", "horizontal", $a, [n1, n2], ["cost->speed", "weight->value"])\nn1 = FlowNode("cost", "Erreur", "error", "Bloqué")\nn2 = FlowNode("speed", "Relance", "fix", "Corrigé")';
    expect(resolveSurfaceLang("", frFlowEdges, "fr")).toBe("fr");

    // Companion prompt & Canvas mode routing.
    expect(COMPANION_ACTION_PROMPT).toContain("TRAIT's SILENT action router");
    expect(COMPANION_ACTION_PROMPT).not.toContain("Forma's SILENT action router");
    expect(COMPANION_ACTION_PROMPT).toContain("NEVER emit [CANNOT] for concept explanations");
    for (const p of ["Fais un schéma de l'effet Doppler", "Traduis cette phrase", "Convertis 10 km", "Trace un pareto", "Rayon X de ce contrat", "Calculateur de marge", "Calculatrice de marge", "Explique la photosynthèse", "Définis sérendipité"]) {
      expect(buildOpenUiPromptForAction({ kind: "draw", prompt: p }, p, "fr")?.mode, p).toBe("canvas");
    }
    expect(buildOpenUiPromptForAction({ kind: "draw", prompt: "Tableau des offres" }, "Compare mes offres", "fr")?.mode).toBe("rich");

    // Prompt rules omit @CopySummary from TranslateCard and include positional-arg + unused-symbol rules.
    const strictPrompt = buildCanvasStrictPrompt("fr");
    expect(strictPrompt).toContain("TranslateCard(translation, pair, nuance?)");
    expect(strictPrompt).not.toContain("@CopySummary");
    expect(strictPrompt).toContain("Never skip an optional positional arg");
    expect(CANVAS_COMPACT_SIGNATURES).toBe(CANVAS_COMPACT_SIGNATURES.replace(/@CopySummary[^\n)]*\)/g, ""));
    expect(linkCanvasPromptRules("fr")).toContain("TranslateCard(translation, pair, nuance?)");
    expect(linkCanvasPromptRules("fr")).toContain("never skip an optional positional arg");

    // extractOpenUiProgram matches ``` only at line start (preserves inline backticks & survives stray closing fence).
    const inlineTicks = 'root = Surface([ex])\n$f = ""\nex = AnnotatedExcerpt("Code", "CLI", $f, [s1])\ns1 = TextSpan("s1", "Run ```npm test``` now", "key")';
    expect(extractOpenUiProgram(inlineTicks)).toBe(inlineTicks);
    expect(extractOpenUiProgram(`\`\`\`openui\n${inlineTicks}\n\`\`\``)).toBe(inlineTicks);
    expect(extractOpenUiProgram(`${inlineTicks}\n\`\`\``)).toBe(inlineTicks);
    expect(extractOpenUiProgram(`${inlineTicks}\n\`\`\`\n`)).toBe(inlineTicks);
    expect(parseReperes(`VERDICT|ok|Vu\nMARK|b1|point|info|CLI|Voir.|||\n<<<CANVAS\n${inlineTicks}\n>>>`, (id) => id === "b1", true).canvasCode).toContain("```npm test```");

    // Title dedup: InkScene 7th-arg caption & InkScene + GlossCard (full and streaming fragment before root).
    const sceneOnly = 'root = Surface([s])\n$f = ""\ns = InkScene(320, 160, "amber", $f, [], [], "Cycle de l’eau")';
    expect(extractVisibleToolTitle(sceneOnly)).toBe("Cycle de l’eau");
    expect(detectCanvasSurfaceMeta(sceneOnly)).toMatchObject({ canvasTitle: "Cycle de l’eau", hideInnerTitle: true });
    const scenePlusGloss = 'root = Surface([s, g])\n$f = ""\ns = InkScene(320, 160, "amber", $f, [], [], "Ondes")\ng = GlossCard("Effet Doppler", "physique", "Décalage.")';
    expect(extractVisibleToolTitle(scenePlusGloss)).toBe("Effet Doppler");
    expect(extractVisibleToolTitle('$f = ""\ns = InkScene(320, 160, "amber", $f, [], [], "Effet Doppler")\ng = GlossCard("Effet Doppler", "physique", "Décalage.")')).toBe("Effet Doppler");
    expect(detectCanvasSurfaceMeta(scenePlusGloss)).toMatchObject({ canvasTitle: "Effet Doppler", hideInnerTitle: true });
    const multiInst = 'root = Surface([a, b])\n$s = ""\n$v = ""\na = ScatterPlot("Bench", "X", "Y", "low", "high", $s, [])\nb = LiveFormula("Calc", "x", "R", "$", [], $v)';
    expect(detectCanvasSurfaceMeta(multiInst).hideInnerTitle).toBe(false);

    // trait-openui branding + 0 Canvas bytes in direct-prompt.txt.
    expect(formaLibrary.id).toBe("trait-openui");
    expect(inspectOpenUiProof("en").libraryId).toBe("trait-openui");
    const proofHtml = renderToStaticMarkup(createElement(OpenUiProofPanel, { lang: "en" }));
    expect(proofHtml).toContain("trait-openui");
    expect(proofHtml).not.toContain("forma-slow-burn");
    const directPrompt = readFileSync(path.resolve(process.cwd(), "engine-rs/prompts/direct-prompt.txt"), "utf8");
    expect(directPrompt).not.toMatch(/TranslateCard|GlossCard|InkScene|ScatterPlot|StepFlow|AnnotatedExcerpt|AxisCompare|LiveFormula/);

    // Offline everyday honesty: expanded errors, Metric->Imperial, Timezones, no false triggers.
    for (const errLine of [
      "Access to fetch blocked by CORS policy",
      "HTTP 401 Unauthorized",
      "403 Forbidden: token expired",
      "429 Too Many Requests",
      "500 Internal Server Error",
      "FATAL ERROR: ENOMEM allocating heap",
      "Error: Cannot find module 'zod'",
      "code: 'MODULE_NOT_FOUND'",
      "Failed to load resource: the server responded with a status of 403 ()",
      "HTTP/1.1 500 Internal error",
    ]) {
      const flow = extractLassoLocalOpenUi([makeRegion([errLine], "Terminal")], "fr");
      expect(validateOpenUiProgram(flow).ok, errLine).toBe(true);
      expect(flow, errLine).toContain("StepFlow(");
    }
    expect(extractLassoLocalOpenUi([makeRegion(["10 km"])], "fr")).toContain("6,2 mi");
    expect(extractLassoLocalOpenUi([makeRegion(["2 000 km"])], "fr")).toContain("1242,7 mi");
    expect(extractLassoLocalOpenUi([makeRegion(["5 kg"])], "fr")).toContain("11 lb");
    expect(extractLassoLocalOpenUi([makeRegion(["250 g"])], "fr")).toContain("8,8 oz");
    expect(extractLassoLocalOpenUi([makeRegion(["1 500 g"])], "fr")).toContain("52,9 oz");
    expect(extractLassoLocalOpenUi([makeRegion(["180 cm"])], "fr")).toContain("70,9 in");
    expect(extractLassoLocalOpenUi([makeRegion(["100 °C"])], "fr")).toContain("212 °F");
    const mdBench2 = extractLassoLocalOpenUi([makeRegion(["| Model | Latency | Accuracy |", "| --- | --- | --- |", "| Alpha | 42 ms | 94% |", "| Beta | 61 ms | 91% |"], "Bench")], "en");
    expect(validateOpenUiProgram(mdBench2).ok).toBe(true);
    expect(mdBench2).toContain("AxisCompare(");
    const pt = extractLassoLocalOpenUi([makeRegion(["23:59 PT"])], "fr");
    expect(validateOpenUiProgram(pt).ok).toBe(true);
    expect(pt).toContain("08:59 CET (+1j)");
    expect(pt).not.toContain("@CopySummary");
    expect(extractLassoLocalOpenUi([makeRegion(["2:30 PM ET"])], "en")).toContain("20:30 CET");
    expect(extractLassoLocalOpenUi([makeRegion(["18:00 CET"])], "en")).toContain("12:00 ET · 09:00 PT");
    // Font size "12 pt" and uppercase "5G"/"16G RAM" must NEVER false-trigger timezone/gram conversions.
    expect(extractLassoLocalOpenUi([makeRegion(["12 pt"])], "en")).not.toContain("CET");
    expect(extractLassoLocalOpenUi([makeRegion(["5G"])], "en")).not.toContain("oz");
    expect(extractLassoLocalOpenUi([makeRegion(["16G RAM"])], "en")).not.toContain("oz");
  });
});
