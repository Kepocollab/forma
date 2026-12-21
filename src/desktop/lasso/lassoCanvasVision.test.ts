import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { DESKTOP_RICH_ADDENDUM } from "@/desktop/desktopOpenUiHelpers";
import { MAX_PATCH_ADDENDUM_CHARS } from "@/engine/livePatchHelpers";
import { PATCH_MODE_ADDENDUM, validateOpenUiProgram } from "@/engine/liveRepair";
import { PATCH_ADDENDUM as SERVER_PATCH_ADDENDUM } from "../../../server/liveAttachments";
import { formaLibrary } from "@/openui/library";
import { LassoResultSurface } from "./LassoResultSurface";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import { buildCanvasStrictPrompt, buildLassoCrossSystemAddendum, buildLassoSystemPrompt, CANVAS_COMPACT_SIGNATURES } from "./lassoPrompt";
import { detectCanvasSurfaceMeta } from "./lassoSessionHelpers";
import type { LassoCaptureEntry, LassoRegionCapture } from "./lassoTypes";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

function makeRegion(id: string, lines: readonly string[], title?: string): LassoRegionCapture {
  const textBlocks = lines.map((text, i) => ({ id: `b${i + 1}`, text, rect: { x: 20, y: 20 + i * 28, w: 320, h: 24 } }));
  return {
    id, rect: { x: 10, y: 10, w: 360, h: Math.max(80, lines.length * 32) }, points: [], textBlocks,
    textSummary: textBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"), maskedCount: 0, privateHit: false, sourceKind: "dom",
    windowMeta: { app: "Safari", ...(title ? { title } : {}) },
  };
}

function assertValid(code: string): void {
  const v = validateOpenUiProgram(code), p = parser.parse(code);
  expect(v.errors).toEqual([]); expect(v.ok).toBe(true);
  expect(p.meta.errors).toEqual([]); expect(p.meta.unresolved).toEqual([]); expect(p.meta.orphaned).toEqual([]);
}

describe("Tracé everyday TRAIT Canvas overhaul (zero forced SaaS, 100% valid OpenUI)", () => {
  it("routes lexical & non-Doppler concepts to honest GlossCard (Doppler-only SVG sketch)", () => {
    for (const term of ["Sérendipité", "Photosynthèse", "Mitose", "Gravité", "Levier", "TCP", "TLS"]) {
      const word = extractLassoLocalOpenUi([makeRegion("r1", [term], "Article")], "fr");
      assertValid(word);
      expect(word).toContain("GlossCard(");
      expect(word).not.toContain("InkScene(");
      expect(word).not.toContain("waves-front");
      expect(word).not.toContain("MetricTile(");
      expect(word).not.toContain("Extrait capturé");
    }

    const doppler = extractLassoLocalOpenUi([makeRegion("r1", ["Effet Doppler"], "Physique")], "fr");
    assertValid(doppler);
    expect(doppler).toContain("InkScene(");
    expect(doppler).toContain("InkPath(");
    expect(doppler).toContain("GlossCard(");
    expect(detectCanvasSurfaceMeta(doppler).ink).toBe("amber");
  });

  it("emits honest fallback for offline foreign sentences (never raw TranslateCard) and TranslateCard for computed unit conversions", () => {
    const enSentence = extractLassoLocalOpenUi(
      [makeRegion("r1", ["We should ship the prototype before over-engineering the edge cases."], "Blog")],
      "fr",
    );
    assertValid(enSentence);
    expect(enSentence).toContain("OutilFallback(");
    expect(enSentence).toContain("EN → FR");
    expect(enSentence).not.toContain("TranslateCard(");
    expect(enSentence).not.toContain("@CopySummary(");

    const temp = extractLassoLocalOpenUi([makeRegion("r1", ["375 °F"], "Recipe")], "fr");
    assertValid(temp);
    expect(temp).toContain("TranslateCard(");
    expect(temp).toContain("190,6 °C");
    expect(temp).toContain("°F → °C");
    expect(temp).not.toContain("SurfaceHeader(");

    // Negative temperatures preserve minus sign, and prose with "in" / "mi-temps" never false-triggers unit conversion.
    const negTemp = extractLassoLocalOpenUi([makeRegion("r1", ["-40 °F"], "Weather")], "fr");
    assertValid(negTemp);
    expect(negTemp).toContain('TranslateCard("-40 °C"');
    expect(extractLassoLocalOpenUi([makeRegion("r1", ["Top 10 in Paris"], "Guide")], "fr")).not.toContain("in → cm");
    expect(extractLassoLocalOpenUi([makeRegion("r1", ["Match de 2 mi-temps"], "Sport")], "fr")).not.toContain("mi → km");
  });

  it("routes physical dimensions to a scaled architectural InkScene + GlossCard", () => {
    const sofa = extractLassoLocalOpenUi([makeRegion("r1", ["Canapé 240 × 95 × 78 cm"], "Meuble")], "fr");
    assertValid(sofa);
    expect(sofa).toContain("InkScene(");
    expect(sofa).toContain("GlossCard(");
    expect(sofa).toContain("1,75 m");
  });

  it("routes AI benchmark tables to Pareto ScatterPlot and NEVER BudgetSplit on $/1M rates", () => {
    const bench = extractLassoLocalOpenUi([makeRegion("r1", [
      "Modèle\tCoût $/1M tok\tScore\tVitesse tok/s",
      "Flash\t0.35\t74\t240",
      "Pro-Lite\t1.20\t86\t145",
      "Legacy-M\t3.40\t76\t70",
      "Ultra-XL\t6.00\t93\t58",
    ], "Benchmark IA")], "fr");
    assertValid(bench);
    expect(bench).toContain("ScatterPlot(");
    expect(bench).toContain("ScatterPoint(");
    expect(bench).not.toContain("BudgetSplit(");
    expect(detectCanvasSurfaceMeta(bench).preferredW).toBeGreaterThan(500);

    // "per 1M" unit rates and 2-col $/1M tables MUST NEVER trigger BudgetSplit.
    const perMillion = extractLassoLocalOpenUi([makeRegion("r1", [
      "Flash: $0.35 per 1M tokens",
      "Pro-Lite: $1.20 per 1M tokens",
    ], "API Rates")], "en");
    assertValid(perMillion);
    expect(perMillion).not.toContain("BudgetSplit(");

    const twoColRates = extractLassoLocalOpenUi([makeRegion("r1", [
      "Model\tPrice ($/1M)",
      "Flash\t$0.35",
      "Pro-Lite\t$1.20",
    ], "API Rates")], "en");
    assertValid(twoColRates);
    expect(twoColRates).not.toContain("BudgetSplit(");

    // Pricing tiers (/mo, /mois, /yr, /seat, /user) MUST NEVER trigger BudgetSplit.
    for (const lines of [
      ["Starter: $19/mo", "Pro: $49/mo", "Team: $99/mo"],
      ["Starter: $19/week", "Pro: $49/week", "Team: $99/week"],
      ["Plan\tTarif (€/mois)", "Solo\t19 €", "Équipe\t79 €"],
      ["Seat A: $12/seat", "Seat B: $24/user", "Enterprise: $180/yr"],
    ]) {
      const tiers = extractLassoLocalOpenUi([makeRegion("r1", lines, "Tarifs")], "fr");
      assertValid(tiers);
      expect(tiers).not.toContain("BudgetSplit(");
    }
  });

  it("routes terminal ECONNREFUSED errors to StepFlow and contract clauses to AnnotatedExcerpt", () => {
    const err = extractLassoLocalOpenUi(
      [makeRegion("r1", ["Error: connect ECONNREFUSED 127.0.0.1:4319 (fetch /api/live)"], "Terminal")],
      "fr",
    );
    assertValid(err);
    expect(err).toContain("StepFlow(");
    expect(err).toContain('"error"');
    expect(err).toContain("lsof -i :4319");

    const clause = extractLassoLocalOpenUi([makeRegion("r1", [
      "Les 14 premiers jours sont remboursés intégralement sans justificatif. Sauf dénonciation au moins 60 jours avant l’échéance, le contrat est reconduit tacitement avec une révision tarifaire plafonnée à +8 %.",
    ], "Conditions.pdf")], "fr");
    assertValid(clause);
    expect(clause).toContain("AnnotatedExcerpt(");
    expect(clause).toContain("TextSpan(");
    expect(clause).toContain('"warn"');
  });

  it("routes everyday Double Tracé Train vs Bus to AxisCompare with live balance and €/h insight", () => {
    const train = makeRegion("r1", ["Train", "40 € · 3 h"], "Trajet");
    const bus = makeRegion("r2", ["Bus", "25 € · 5 h"], "Trajet");
    const code = extractLassoLocalOpenUi([train, bus], "fr");
    assertValid(code);
    expect(code).toContain("AxisCompare(");
    expect(code).toContain("AxisRow(");
    expect(code).toContain("7,5");

    // Storage units normalize TB vs GB cleanly (1 TB beats 100 GB -> winner "right").
    const tbCmp = extractLassoLocalOpenUi([
      makeRegion("r1", ["Starter", "$19/mo", "100 GB"], "Plans"),
      makeRegion("r2", ["Team", "$99/mo", "1 TB"], "Plans"),
    ], "en");
    assertValid(tbCmp);
    expect(tbCmp).toContain('AxisRow("f0", "Included", "100 GB", "1 TB", "right")');
  });

  it("ships exact OpenUI positional signatures (0 hallucinated components) across Tracé, Patch, and Desktop Rich prompts", () => {
    const prompt = buildLassoSystemPrompt("fr", true);
    for (const sym of ["TranslateCard", "GlossCard", "InkScene", "ScatterPlot", "StepFlow", "AnnotatedExcerpt", "AxisCompare", "LiveFormula"]) {
      expect(prompt).toContain(sym);
      expect(CANVAS_COMPACT_SIGNATURES).toContain(sym);
      expect(PATCH_MODE_ADDENDUM).toContain(sym);
    }
    expect(prompt).toContain("WeightedMatrix(title, $pick, [MatrixCriterion(id, label, $w)], [MatrixCandidate(");
    expect(prompt).toContain("RecipeCard(title, servings, ingredients[], steps[], $st, lang?)");
    expect(prompt).toContain("MonidReviewGauge(subject, score, reviewCount, pros[], cons[], sourceNote, $st, lang?)");
    expect(prompt).toContain('NotebookBoard(title, "lined", lines[], $nb, lang?)');
    expect(prompt).not.toContain("MatrixOption(");
    expect(prompt).not.toContain("Notebook(");
    expect(prompt).toContain("NEVER emit `BudgetSplit` on benchmarks");
    expect(prompt).toContain("120 Hz GPU animations");
    expect(buildCanvasStrictPrompt("en").startsWith("STRICT:")).toBe(true);

    const crossAddendum = buildLassoCrossSystemAddendum("fr");
    expect(crossAddendum).toContain(CANVAS_COMPACT_SIGNATURES);
    expect(crossAddendum.length).toBeLessThan(MAX_PATCH_ADDENDUM_CHARS);
    expect(DESKTOP_RICH_ADDENDUM).toContain(CANVAS_COMPACT_SIGNATURES);
    for (const v of ["$focus", "$selected", "$active", "$values"]) expect(PATCH_MODE_ADDENDUM).toContain(v);
    // Client TS, Vercel server TS, and Rust sidecar PATCH_ADDENDUM stay strictly synchronized (Veto #7).
    expect(SERVER_PATCH_ADDENDUM).toBe(PATCH_MODE_ADDENDUM);
    const rustPatch = readFileSync(path.resolve(process.cwd(), "engine-rs/src/live/patch.rs"), "utf8");
    for (const sym of ["TranslateCard", "LiveFormula", "$focus", "$values"]) expect(rustPatch).toContain(sym);
  });

  it("renders compact Niveau 0/1 chrome (340px, no echoed h2) and suppresses duplicate titles on rich Canvas plates", () => {
    const noop = () => undefined;
    const renderCard = (code: string, label: string) => {
      const entry: LassoCaptureEntry = { id: "c1", createdAt: 1, label, regions: [makeRegion("r1", [label], label)], code, state: {} };
      return renderToStaticMarkup(createElement(LassoResultSurface, {
        open: true, entry, streamingCode: "", isStreaming: false, liveState: {}, onStateUpdate: noop,
        patchedSymbols: new Set<string>(), pulseKey: 0, rehydrateKey: 0, canUndo: false, lang: "fr", isNative: false,
        entries: [entry], onCrossSecond: noop, onRefine: noop, onRetry: noop, onUndo: noop, onSelectEntry: noop,
        onRemoveEntry: noop, onClose: noop,
      }));
    };

    const trCode = 'root = Surface([tr])\ntr = TranslateCard("On devrait livrer.", "EN → FR")';
    expect(detectCanvasSurfaceMeta(trCode)).toMatchObject({ preferredW: 340, compactChrome: true });
    const trHtml = renderCard(trCode, "We should ship the prototype.");
    expect(trHtml).toContain('data-compact-chrome="true"');
    expect(trHtml).not.toContain('class="lasso-surface-title"');
    expect(trHtml).not.toContain("We should ship the prototype.");

    const glossCode = 'root = Surface([g])\ng = GlossCard("Sérendipité", "n. f.", "Découverte heureuse (ex. pénicilline).", "", "amber")';
    expect(detectCanvasSurfaceMeta(glossCode)).toMatchObject({ ink: "amber", preferredW: 340, compactChrome: true });
    const glossHtml = renderCard(glossCode, "Sérendipité");
    expect(glossHtml).toContain('data-compact-chrome="true"');
    expect(glossHtml).not.toContain('class="lasso-surface-title"');
    // Native macOS WKWebView header wash must never override compact transparent header.
    const surfCss = readFileSync(path.resolve(process.cwd(), "src/styles/lassoSurface.css"), "utf8");
    expect(surfCss).toContain(':root[data-shell="native"] .lasso-surface:not([data-compact-chrome="true"]) .lasso-surface-head');

    const scCode = 'root = Surface([sc])\n$s = ""\nsc = ScatterPlot("Benchmark IA", "Coût", "Score", "low", "high", $s, [p0])\np0 = ScatterPoint("p0", "Flash", 0.35, 74)';
    expect(detectCanvasSurfaceMeta(scCode)).toMatchObject({ hideInnerTitle: true, canvasTitle: "Benchmark IA" });
    const scHtml = renderCard(scCode, "Benchmark IA");
    expect(scHtml).toContain('data-hide-canvas-title="true"');
    expect(scHtml).toContain('class="lasso-surface-title">Benchmark IA</h2>');
  });
});
