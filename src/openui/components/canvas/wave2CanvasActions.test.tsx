import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { DailyNotesSheet } from "@/desktop/DailyNotesSheet";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

const makeHost = (lang: "fr" | "en" = "fr"): FormaHost => ({
  workspaceId: "lasso-wave2",
  lang,
  currency: "EUR",
  prompt: "test",
  readOnly: false,
  run: null,
  progress: null,
  stop: () => undefined,
  regenerate: () => undefined,
});

function renderOpenUi(code: string, lang: "fr" | "en" = "fr", initialState?: Record<string, unknown>): string {
  const parsed = parser.parse(code);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: makeHost(lang) },
      createElement(Renderer, { library: formaLibrary, response: code, isStreaming: false, initialState, publishObservability: false }),
    ),
  );
}

describe("Wave 2 Lot B — Actionable 1-click TRAIT Canvas plates & ScatterPlot watchmaker instrument", () => {
  it("LiveFormula renders 1-click Copy morph, hides Reset/delta at rest, and reveals Reset + calm delta when $values changed", () => {
    const cleanCode = [
      "root = Surface([f])",
      '$v = ""',
      'f = LiveFormula("Total", "price * qty", "Montant", "€", [v1, v2], $v)',
      'v1 = FormulaVar("price", "Prix", 100, 50, 200, 10, "€")',
      'v2 = FormulaVar("qty", "Qté", 2, 1, 5, 1, "")',
    ].join("\n");
    const atRest = renderOpenUi(cleanCode, "fr");
    expect(atRest).toContain("forma-copy-icon");
    expect(atRest).toContain('title="price * qty"');
    expect(atRest).not.toContain('data-testid="live-formula-reset"');
    expect(atRest).not.toContain('data-testid="live-formula-delta"');

    const dirtyLiteral = JSON.stringify(JSON.stringify({ price: 120, qty: 2 }));
    const dirtyCode = cleanCode.replace(", $v)", `, ${dirtyLiteral})`);
    const dirtyHtml = renderOpenUi(dirtyCode, "fr");
    expect(dirtyHtml).toContain('data-testid="live-formula-reset"');
    expect(dirtyHtml).toContain('data-testid="live-formula-delta"');
    expect(dirtyHtml).toContain("+40 €");
    expect(dirtyHtml).toContain("240 €");

    const pctHtml = renderOpenUi(dirtyCode.replace('"€"', '"pts"'), "en");
    expect(pctHtml).toContain("+20 %");
  });

  it("StepFlow renders Copy with .forma-copy-icon following the selected node metric", () => {
    const code = [
      "root = Surface([sf])",
      '$act = ""',
      'sf = StepFlow("Pipeline", "horizontal", $act, [n1, n2])',
      'n1 = FlowNode("n1", "Build", "ok", "Compiled clean", "npm run build")',
      'n2 = FlowNode("n2", "Tests", "error", "Suite failed", "npx vitest run")',
    ].join("\n");
    const errHtml = renderOpenUi(code, "en");
    expect(errHtml).toContain("forma-copy-icon");
    expect(errHtml).toContain(">Copy : npx vitest run<");
    const selHtml = renderOpenUi(code.replace(", $act,", ', "n1",'), "en");
    expect(selHtml).toContain(">Copy : npm run build<");
  });

  it("GlossCard, AxisCompare, AnnotatedExcerpt and TranslateCard expose 1-click Copy with .forma-copy-icon morph", () => {
    const code = [
      "root = Surface([gl, ax, ex, tr])",
      '$axFocus = "r1"',
      '$hit = "s2"',
      'gl = GlossCard("Effet Doppler", "Physique", "Décalage apparent de fréquence.", "amber")',
      'ax = AxisCompare("Trajet", "Train Direct", "Bus Express", $axFocus, [r1], "Train gagne sur le temps.")',
      'r1 = AxisRow("r1", "Durée", "2h15", "4h40", "left")',
      'ex = AnnotatedExcerpt("Clause 8.2", "Contrat", $hit, [s1, s2, s3])',
      's1 = TextSpan("s1", "Reconduction ", "plain")',
      's2 = TextSpan("s2", "90 jours", "warn", "Préavis", "Résilier avant J-90.")',
      's3 = TextSpan("s3", "indexé", "term", "Tarif", "Indexé annuellement.")',
      'tr = TranslateCard("Le vernissage ouvre à 19 h.", "EN → FR")',
    ].join("\n");
    const html = renderOpenUi(code, "fr");
    expect((html.match(/forma-copy-icon/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(html).toContain('class="tc-excerpt-note"');
    expect(html).toContain('data-has-active="true"');
    expect(html).toContain('data-testid="axis-compare-copy"');
    expect(html).toContain('data-testid="excerpt-note-copy"');
  });

  it("ScatterPlot renders min/max tabular-nums axis ticks, damped crosshair reticle, and roving pill host", () => {
    const code = [
      "root = Surface([sc])",
      '$sel = "m1"',
      'sc = ScatterPlot("AI Models", "$/1M", "Score", "low", "high", $sel, [m1, m2, m3])',
      'm1 = ScatterPoint("m1", "Flash-2", 0.3, 84, 180)',
      'm2 = ScatterPoint("m2", "Sonnet-4", 3.0, 93, 95)',
      'm3 = ScatterPoint("m3", "Legacy-M", 4.5, 79, 42)',
    ].join("\n");
    const html = renderOpenUi(code, "en");
    expect((html.match(/class="tc-sc-tick"/g) ?? []).length).toBe(4);
    expect(html).toContain('data-testid="scatter-reticle"');
    expect(html).toContain('class="tc-sc-reticle-x"');
    expect(html).toContain('class="tc-sc-reticle-y"');
    expect(html).toContain('class="tc-sc-reticle-ring"');
    expect(html).toContain('r="15.5"');
    expect(html).toContain('text-anchor="middle"');
    expect(html).toContain("forma-roving-host");
  });

  it("DailyNotesSheet renders all 4 everyday showcase blocks in a strict 2x2 grid (no auto-fit orphan tiles) in FR and EN", () => {
    const frHtml = renderToStaticMarkup(createElement(DailyNotesSheet, { lang: "fr" }));
    const enHtml = renderToStaticMarkup(createElement(DailyNotesSheet, { lang: "en" }));
    expect(frHtml).toContain('class="wd-daily-sheet-host"');
    expect(frHtml).not.toContain("auto-fit");
    for (const num of ["01", "02", "03", "04"]) {
      expect(frHtml).toContain(`data-block="${num}"`);
      expect(enHtml).toContain(`data-block="${num}"`);
    }
    expect(frHtml).toContain("425°F");
    expect(frHtml).toContain("Effet Doppler");
    expect(frHtml).toContain("Legacy-M");
    expect(frHtml).toContain("Clause 8.2");
    expect(enHtml).toContain("220°C");
    expect(enHtml).toContain("Doppler effect");
    expect(enHtml).toContain("Bus Express");
  });

  it("keeps AnnotatedExcerpt hover copy reachable, GlossCard copy visible, Save hover positive, Refine tab-reachable, and RepereCard arrows guarded", () => {
    const read = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), "utf8");
    const excerptSrc = read("src/openui/components/canvas/AnnotatedExcerpt.tsx");
    const surfaceCss = read("src/styles/lassoSurface.css");
    const lassoCss = read("src/styles/lasso.css");
    const refineSrc = read("src/desktop/lasso/LassoRefineFooter.tsx");
    const dailyCss = read("src/styles/dailyNotesSheet.css");
    const repereSrc = read("src/desktop/link/RepereCard.tsx");
    expect(excerptSrc).toMatch(/className="tc-excerpt-note"[\s\S]{0,220}onMouseEnter=\{/);
    expect(surfaceCss).toContain('.tc-gloss-row:not([data-has-meta="true"]):not(:has(.tc-gloss-copy))');
    expect(surfaceCss).toContain('.lasso-icon-btn.lasso-save-btn[data-copied="true"]:hover');
    expect(surfaceCss).toContain(".lasso-refine-chip { min-height: 44px;");
    expect(lassoCss).toContain(':not([data-copied="true"]):hover');
    expect(refineSrc).toContain("e.currentTarget.contains(e.relatedTarget as Node | null)");
    expect(dailyCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(repereSrc).toContain("document.querySelector(MENU_MODAL_SEL)");
  });
});
