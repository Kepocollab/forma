import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import { evalSafeFormula, normalizeFormulaKey } from "./formulaEval";
import { fitInkViewBox, layoutInkCallouts } from "./inkSceneLayout";
import { computeParetoIds, computeScatterLayout, idealLabelPlacement, placeScatterLabels } from "./scatterMath";
import { TextSpan } from "./AnnotatedExcerpt";
import { AxisRow } from "./AxisCompare";
import { InkPath } from "./InkScene";
import { FormulaVar } from "./LiveFormula";
import { StepFlow } from "./StepFlow";
import { TranslateCard } from "./TranslateCard";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

const makeHost = (workspaceId = "canvas-test", lang: "fr" | "en" = "fr"): FormaHost => ({
  workspaceId, lang, currency: "EUR", prompt: "test", readOnly: false,
  run: null, progress: null, stop: () => undefined, regenerate: () => undefined,
});

function renderCanvas(code: string, host: FormaHost = makeHost()): string {
  const parsed = parser.parse(code);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: host },
      createElement(Renderer, { library: formaLibrary, response: code, isStreaming: false, publishObservability: false }),
    ),
  );
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("TRAIT Canvas Wave 2 hardening — Items 1-5 (Zod, LiveFormula, Spacing, SVG legibility & anti-collision)", () => {
  it("Item 1: TranslateCard copies pure translation text (never pair prefix) while keeping legacy onCopy backward-compatible", () => {
    const legacy = 'root = Surface([tr])\ntr = TranslateCard("Bonjour le monde.", "EN → FR", "Sens courant.", @CopySummary("EN → FR", "Bonjour le monde."))';
    const modern = 'root = Surface([tr])\ntr = TranslateCard("Bonjour le monde.", "EN → FR")';
    expect(renderCanvas(legacy)).toContain("Bonjour le monde.");
    expect(renderCanvas(modern)).toContain("Bonjour le monde.");

    const src = readFileSync(path.resolve(process.cwd(), "src/openui/components/canvas/TranslateCard.tsx"), "utf8");
    expect(src).toContain("void copyCanvasText(translation);");
    expect(src).not.toContain("triggerAction");
    expect(TranslateCard.props.safeParse({ translation: "Salut", pair: "EN → FR", nuance: null }).success).toBe(true);
    const legacy3Arg = 'root = Surface([tr])\ntr = TranslateCard("Bonjour.", "EN → FR", @CopySummary("EN → FR", "Bonjour."))';
    const legacy3Html = renderCanvas(legacy3Arg);
    expect(legacy3Html).toContain("Bonjour.");
    expect(legacy3Html).not.toContain("tc-trans-nuance");
  });

  it("Item 2: accepts real-LLM Zod types (InkCallout string num, InkPath null ink, GlossCard numeric/missing meta & ink-in-nuance, ScatterPoint null size, StepFlow numeric metric & 7-node vertical auto-promotion)", () => {
    const inkCode = [
      "root = Surface([sc, gl])",
      '$f = ""',
      'sc = InkScene(320, 160, "amber", $f, [p1], [c1, c2])',
      'p1 = InkPath("p1", "M 10 80 L 300 80", "stroke", null, "axis")',
      'c1 = InkCallout("axis", "Entrée", "Point de départ", 60, 40, "2")',
      'c2 = InkCallout("axis", "Sortie", "Point final", 240, 40, "bad")',
      'gl = GlossCard("Effet Doppler", 2026, "Décalage de fréquence.", "amber")',
    ].join("\n");
    const inkHtml = renderCanvas(inkCode);
    expect(inkHtml).toContain('<span class="tc-callout-num">2</span>');
    expect(inkHtml).toContain('<span class="tc-callout-num">2</span>');
    expect(inkHtml).toContain('data-canvas-ink="amber"');
    expect(inkHtml).toContain(">2026<");
    expect(inkHtml).not.toContain('class="tc-gloss-nuance">amber<');

    const glossNullMeta = 'root = Surface([g])\ng = GlossCard("Sérendipité", null, "Découverte heureuse.", null, "forest")';
    const glossNullHtml = renderCanvas(glossNullMeta);
    expect(glossNullHtml).toContain('data-canvas-ink="forest"');
    expect(glossNullHtml).not.toContain('data-has-meta="true"');

    const glossCapInk = renderCanvas('root = Surface([g])\ng = GlossCard("Doppler", "physique", "Décalage.", "Amber")');
    expect(glossCapInk).toContain('data-canvas-ink="amber"');
    expect(glossCapInk).not.toContain("tc-gloss-nuance");

    // Optional positional null arguments pass Zod safeParse per prompt rule ("pass \"\" or null").
    expect(InkPath.props.safeParse({ id: "p", d: "M 0 0 L 10 10", layer: null, ink: null, partId: null }).success).toBe(true);
    expect(TextSpan.props.safeParse({ id: "s", text: "Clause", tone: null, tag: null, note: null }).success).toBe(true);
    expect(AxisRow.props.safeParse({ id: "r", label: "Prix", leftVal: "10€", rightVal: "20€", winner: null, note: null }).success).toBe(true);
    expect(StepFlow.props.safeParse({ title: "T", layout: "horizontal", active: "", nodes: [], edges: null }).success).toBe(true);
    expect(FormulaVar.props.safeParse({ key: "x", label: "X", value: 1, min: 0, max: 10, step: 1, unit: null }).success).toBe(true);

    const scNull = [
      "root = Surface([sc])", '$s = ""',
      'sc = ScatterPlot("Bench", "Coût", "Score", "low", "high", $s, [m1, m2])',
      'm1 = ScatterPoint("a", "Flash", 0.35, 74, null, null, "Rapide")',
      'm2 = ScatterPoint("b", "Pro", 1.2, 86, 145, "bal", null)',
    ].join("\n");
    expect(renderCanvas(scNull)).toContain("Flash");

    // 7-node horizontal StepFlow auto-promotes to vertical and NEVER drops the 7th fix node!
    const flow7 = [
      "root = Surface([fl])", '$a = "n6"',
      'fl = StepFlow("Debug 7 étapes", "horizontal", $a, [n0, n1, n2, n3, n4, n5, n6])',
      'n0 = FlowNode("n0", "Start", "start", "Init", 200)',
      'n1 = FlowNode("n1", "Auth", "step", "Token")',
      'n2 = FlowNode("n2", "Proxy", "step", "Forward", null)',
      'n3 = FlowNode("n3", "DB", "warn", "Slow")',
      'n4 = FlowNode("n4", "Cache", "step", "Miss")',
      'n5 = FlowNode("n5", "Timeout", "error", "504 Gateway", 504)',
      'n6 = FlowNode("n6", "Retry fix", "fix", "Augmenter le timeout", "kubectl rollout restart")',
    ].join("\n");
    const flow7Html = renderCanvas(flow7);
    expect(flow7Html).toContain('data-layout="vertical"');
    expect(flow7Html).toContain("Retry fix");
    expect(flow7Html).toContain("kubectl rollout restart");
    expect(flow7Html).toContain("504");

    // Long label (> 16 chars) or narrow link-canvas host auto-promotes to vertical.
    const longLblFlow = [
      "root = Surface([fl])", '$a = "n0"',
      'fl = StepFlow("Flux", "horizontal", $a, [n0, n1])',
      'n0 = FlowNode("n0", "Vérification complète du certificat", "start", "TLS")',
      'n1 = FlowNode("n1", "OK", "ok", "Validé")',
    ].join("\n");
    expect(renderCanvas(longLblFlow)).toContain('data-layout="vertical"');

    const shortFlow = [
      "root = Surface([fl])", '$a = "n0"',
      'fl = StepFlow("Flux", "horizontal", $a, [n0, n1])',
      'n0 = FlowNode("n0", "Client", "start", "Envoi")',
      'n1 = FlowNode("n1", "Serveur", "ok", "Reçu")',
    ].join("\n");
    expect(renderCanvas(shortFlow, makeHost("canvas-test"))).toContain('data-layout="horizontal"');
    expect(renderCanvas(shortFlow, makeHost("link-canvas"))).toContain('data-layout="vertical"');
  });

  it("Item 3: LiveFormula supports accented French keys, ** power operator, and deduplicates normalized keys", () => {
    expect(normalizeFormulaKey("coût")).toBe("cout");
    expect(normalizeFormulaKey("durée")).toBe("duree");
    expect(evalSafeFormula("2 ** 3", {})).toBe(8);
    expect(evalSafeFormula("2 ** 3 ** 2", {})).toBe(512);
    expect(evalSafeFormula("coût * durée ** 2", { coût: 10, durée: 3 })).toBe(90);
    expect(evalSafeFormula("cou\u0302t * duree", { coût: 12, durée: 5 })).toBe(60);
    expect(evalSafeFormula("tokens / 1e6 * 3", { tokens: 2_000_000 })).toBe(6);
    expect(evalSafeFormula("Coût * 2", { coût: 10 })).toBe(20);

    const code = [
      "root = Surface([lf])", '$v = ""',
      'lf = LiveFormula("Calcul composé", "coût * durée ** 2 + a + b + c + d", "Total", "€", [v1, v2, v3, v4, v5, v6, v7], $v)',
      'v1 = FormulaVar("coût", "Coût unitaire", 10, 1, 100, 1, "€")',
      'v2 = FormulaVar("durée", "Durée", 3, 1, 12, 1, "mois")',
      'v3 = FormulaVar("cout", "Doublon ignoré", 99, 1, 100, 1, "€")',
      'v4 = FormulaVar("a", "Var A", 1, 0, 10, 1)',
      'v5 = FormulaVar("b", "Var B", 2, 0, 10, 1)',
      'v6 = FormulaVar("c", "Var C", 3, 0, 10, 1)',
      'v7 = FormulaVar("d", "Var D", 4, 0, 10, 1)',
    ].join("\n");
    const html = renderCanvas(code);
    expect(html).toContain("100 €");
    expect(html).not.toContain("Doublon ignoré");
    expect((html.match(/class="tc-formula-row"/g) ?? []).length).toBe(6);
  });

  it("Item 4: AnnotatedExcerpt inserts smart conditional spaces without breaking punctuation, quotes, parens, or hyphens", () => {
    const code = [
      "root = Surface([ex])", '$f = ""',
      'ex = AnnotatedExcerpt("Contrat", "CGU.pdf", $f, [s1, s2, s3, s4, s5, s6, s7, s8])',
      's1 = TextSpan("s1", "Le contrat est", "plain")',
      's2 = TextSpan("s2", "reconduit tacitement", "warn", "Piège", "Préavis requis")',
      's3 = TextSpan("s3", ".", "plain")',
      's4 = TextSpan("s4", "Avant l’", "plain")',
      's5 = TextSpan("s5", "échéance", "key", "Date", "J-60")',
      's6 = TextSpan("s6", "(", "plain")',
      's7 = TextSpan("s7", "+8", "warn", "Hausse", "Plafond")',
      's8 = TextSpan("s8", "%).", "plain")',
    ].join("\n");
    const html = renderCanvas(code);
    const plainTxt = html.match(/<div class="tc-excerpt-txt">([\s\S]*?)<\/div>/)?.[1]?.replace(/<[^>]+>/g, "") ?? "";
    expect(plainTxt).toBe("Le contrat est reconduit tacitement. Avant l’échéance (+8%).");
  });

  it("Item 5: enforces InkScene viewBox auto-fit & callout repulsion, ScatterPlot non-collision, AxisCompare truncation, and CSS craft", () => {
    // InkScene viewBox auto-expands when strokes overflow [0..w, 0..h] and keeps nominal viewBox when contained.
    expect(fitInkViewBox(320, 160, ["M 16 80 L 300 80"])).toEqual({ x: 0, y: 0, w: 320, h: 160 });
    const expanded = fitInkViewBox(320, 160, ["M -20 10 L 360 190"]);
    expect(expanded.x).toBeLessThanOrEqual(-32);
    expect(expanded.x + expanded.w).toBeGreaterThanOrEqual(372);
    expect(expanded.y + expanded.h).toBeGreaterThanOrEqual(202);
    // Elliptical arc circle extending above y=0 expands minY cleanly.
    const arcVb = fitInkViewBox(320, 160, ["M 100 10 m -30 0 a 30 30 0 1 0 60 0 a 30 30 0 1 0 -60 0"]);
    expect(arcVb.y).toBeLessThan(0);

    // Overlapping InkCallouts vertically repel by >= 15 units while distant ones stay put.
    const placed = layoutInkCallouts([
      { key: "a", partId: "a", label: "A", detail: "", x: 160, y: 20, num: 1 },
      { key: "b", partId: "b", label: "B", detail: "", x: 170, y: 22, num: 2 },
      { key: "c", partId: "c", label: "C", detail: "", x: 300, y: 20, num: 3 },
    ], { x: 0, y: 0, w: 320, h: 160 });
    expect(Math.abs(placed[1]!.y - placed[0]!.y)).toBeGreaterThanOrEqual(15);
    expect(placed[0]!.y).toBeGreaterThanOrEqual(16);
    expect(placed[1]!.y).toBeLessThanOrEqual(152);
    expect(placed[2]!.y).toBe(20);

    // 4-5 tightly stacked callouts near top, bottom, and middle all keep >= 15 unit gaps inside viewBox.
    for (const ys of [[16, 17, 18, 19], [148, 149, 150, 151], [80, 80, 80, 80, 80]]) {
      const cluster = layoutInkCallouts(
        ys.map((y, i) => ({ key: `k${i}`, partId: `p${i}`, label: `L${i}`, detail: "", x: 160, y, num: i + 1 })),
        { x: 0, y: 0, w: 320, h: 160 },
      ).map((p) => p.y).sort((a, b) => a - b);
      expect(cluster[0]!).toBeGreaterThanOrEqual(16);
      expect(cluster[cluster.length - 1]!).toBeLessThanOrEqual(152);
      for (let i = 1; i < cluster.length; i += 1) expect(cluster[i]! - cluster[i - 1]!).toBeGreaterThanOrEqual(15);
    }

    // ScatterPlot: mixed numeric & null (size=0) points keep positive radius, cy - r >= 22, and valid label offset.
    const mixedPts = [
      { id: "a", label: "Flash", x: 0.35, y: 95, size: 240 },
      { id: "b", label: "Pro", x: 1.2, y: 88, size: 280 },
      { id: "c", label: "Ultra", x: 2.0, y: 99, size: 0 },
    ];
    const mixedLayout = computeScatterLayout(mixedPts, computeParetoIds(mixedPts, "low", "high"), "low", "high");
    const ultra = mixedLayout.mapped[2]!;
    expect(ultra.r).toBe(8);
    expect(ultra.cy - ultra.r).toBeGreaterThanOrEqual(22);
    const mixedOffsets = placeScatterLabels(mixedLayout.mapped, idealLabelPlacement(mixedLayout.idealRect, "low", "high"), "Zone idéale");
    expect(Math.hypot(mixedOffsets[2]!.x, mixedOffsets[2]!.y)).toBeGreaterThanOrEqual(ultra.r + 4);

    // ScatterPlot: cy - r >= 22, ideal label clears yLabel (y=15), and crowded points stagger without overlapping.
    const pts = [
      { id: "a", label: "Alpha", x: 1, y: 95, size: 200 },
      { id: "b", label: "Beta", x: 1.05, y: 94.5, size: 190 },
      { id: "c", label: "Gamma", x: 1.1, y: 94, size: 180 },
      { id: "d", label: "Delta", x: 6, y: 50, size: 60 },
    ];
    const pareto = computeParetoIds(pts, "low", "high");
    const scLayout = computeScatterLayout(pts, pareto, "low", "high");
    for (const pt of scLayout.mapped) expect(pt.cy - pt.r).toBeGreaterThanOrEqual(22);
    const idealLbl = idealLabelPlacement(scLayout.idealRect, "low", "high");
    expect(idealLbl.y).toBeGreaterThan(36);
    const offsets = placeScatterLabels(scLayout.mapped, idealLbl, "Zone idéale");
    const distinctKeys = new Set(offsets.slice(0, 3).map((o) => `${Math.round(o.x)}:${Math.round(o.y)}:${o.anchor}`));
    expect(distinctKeys.size).toBeGreaterThanOrEqual(2);

    // AxisCompare: beam labels clipped to <= 12 chars with ellipsis, slider axis labels carry max-w-[34%] truncate.
    const axisCode = [
      "root = Surface([ax])", '$p = "50"',
      'ax = AxisCompare("Ordi", "MacBook Air M4 15 pouces", "ThinkPad X1 Carbon Gen 12", $p, [r1, r2])',
      'r1 = AxisRow("prix", "Coût total annuel", "1 499 €", "1 799 €", "left")',
      'r2 = AxisRow("ram", "Mémoire vive", "16 Go", "32 Go", "right")',
    ].join("\n");
    const axHtml = renderCanvas(axisCode);
    expect(axHtml).toContain("1 · MacBook Air…");
    expect(axHtml).toContain("2 · ThinkPad X1…");
    expect(axHtml).toContain("max-w-[34%] shrink-0 truncate");

    const css = readFileSync(path.resolve(process.cwd(), "src/styles/traitCanvas.css"), "utf8");
    expect(css).toMatch(/\.tc-sketch-well\s*\{[^}]*overflow:\s*hidden;/);
    expect(css).toMatch(/\.tc-ink-label\s*\{[^}]*13\.5px\/1[^}]*tabular-nums/);
    expect(css).toMatch(/\.tc-ink-sub\s*\{[^}]*12\.5px\/1[^}]*tabular-nums/);
    expect(css).toMatch(/\.tc-diptych-val\s*\{[^}]*white-space:\s*nowrap;/);
    expect(css).toContain("@container (max-width: 320px)");
    expect(css.indexOf(".tc-diptych-col + .tc-diptych-col { border-left: 1px solid var(--line); }")).toBeLessThan(css.indexOf("@container (max-width: 320px)"));
    expect(css).toContain("22px/1.2 var(--font-editorial)");
  });
});
