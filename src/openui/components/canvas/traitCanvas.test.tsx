import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { sanitizeInkPath } from "./canvasKit";
import { evalSafeFormula } from "./formulaEval";
import { computeParetoIds } from "./scatterMath";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

const HOST_FR: FormaHost = {
  workspaceId: "canvas-test",
  lang: "fr",
  currency: "EUR",
  prompt: "test",
  readOnly: false,
  run: null,
  progress: null,
  stop: () => undefined,
  regenerate: () => undefined,
};

function renderProgram(code: string): string {
  const parsed = parser.parse(code);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: HOST_FR },
      createElement(Renderer, { library: formaLibrary, response: code, isStreaming: false, publishObservability: false }),
    ),
  );
}

describe("TRAIT Canvas 8 OpenUI primitives — parser, SSR rendering, automatic motion & security", () => {
  it("parses and renders TranslateCard (Niveau 0, zero SurfaceHeader, copy button)", () => {
    const code = [
      "root = Surface([tr])",
      'tr = TranslateCard("On devrait sortir le prototype avant de sur-complexifier.", "EN → FR", "Sens courant.", @CopySummary("EN → FR", "On devrait sortir le prototype."))',
    ].join("\n");
    const html = renderProgram(code);
    expect(html).toContain('data-testid="trait-translate-card"');
    expect(html).toContain('data-auto-motion="true"');
    expect(html).toContain("On devrait sortir le prototype");
    expect(html).toContain("EN → FR");
    expect(html).not.toContain("data-surface-header");
  });

  it("parses and renders standalone GlossCard & InkScene + GlossCard with sanitized SVG paths", () => {
    const solo = [
      "root = Surface([g])",
      'g = GlossCard("Sérendipité", "n. f. · /se.ʁɑ̃.di.pi.te/", "Découvrir quelque chose d’utile par hasard.", "Ex. Pénicilline.", "ink")',
    ].join("\n");
    const soloHtml = renderProgram(solo);
    expect(soloHtml).toContain('data-testid="trait-gloss-card"');
    expect(soloHtml).toContain("Sérendipité");

    const doppler = [
      "root = Surface([scene, gloss])",
      '$focus = ""',
      'scene = InkScene(320, 154, "amber", $focus, [p1, p2, p3], [c1, c2])',
      'p1 = InkPath("axis", "M 16 84 L 304 84", "guide")',
      'p2 = InkPath("waves-front", "M 196 58 A 28 28 0 0 1 196 110", "accent", "amber", "approach")',
      'p3 = InkPath("wash", "M 182 84 m -30 0 a 30 30 0 1 0 60 0 a 30 30 0 1 0 -60 0", "wash", "amber", "approach")',
      'c1 = InkCallout("approach", "Ondes comprimées", "La sirène semble plus aiguë", 242, 17, 1)',
      'c2 = InkCallout("recede", "Ondes étirées", "Le son devient plus grave", 24, 17, 2)',
      'gloss = GlossCard("Effet Doppler", "n. m. · physique", "Décalage de fréquence perçue.", "Sirène plus aiguë en approche.", "amber")',
    ].join("\n");
    const dopplerHtml = renderProgram(doppler);
    expect(dopplerHtml).toContain('data-testid="trait-ink-scene"');
    expect(dopplerHtml).toContain('data-ink-draw="true"');
    expect(dopplerHtml).toContain('data-ink-wash="true"');
    expect(dopplerHtml).toContain("tc-ink-nib");
    expect(dopplerHtml).toContain("Ondes comprimées");
    expect(dopplerHtml).not.toContain("<filter");
    expect(dopplerHtml).not.toContain("<script");
    // Wash/hatch fills MUST paint behind crisp ink strokes in SVG z-order.
    expect(dopplerHtml.indexOf("tc-ink-wash")).toBeLessThan(dopplerHtml.indexOf("tc-ink-accent"));
  });

  it("parses and renders ScatterPlot with true Pareto frontier (excluding dominated points)", () => {
    const code = [
      "root = Surface([sc])",
      '$sel = ""',
      'sc = ScatterPlot("Benchmark IA", "Coût $/1M tok", "Score", "low", "high", $sel, [m1, m2, m3, m4])',
      'm1 = ScatterPoint("flash", "Flash", 0.35, 74, 240, "fast", "Économique")',
      'm2 = ScatterPoint("pro", "Pro-Lite", 1.2, 86, 145, "balanced", "Meilleur ratio")',
      'm3 = ScatterPoint("legacy", "Legacy-M", 3.4, 76, 70, "old", "Dominé")',
      'm4 = ScatterPoint("ultra", "Ultra-XL", 6.0, 93, 58, "max", "Plafond qualité")',
    ].join("\n");
    const html = renderProgram(code);
    expect(html).toContain('data-testid="trait-scatter-plot"');
    expect(html).toContain("Zone idéale");
    expect(html).toContain("Pro-Lite");

    const pareto = computeParetoIds([
      { id: "flash", label: "Flash", x: 0.35, y: 74, size: 240 },
      { id: "pro", label: "Pro-Lite", x: 1.2, y: 86, size: 145 },
      { id: "legacy", label: "Legacy-M", x: 3.4, y: 76, size: 70 },
      { id: "ultra", label: "Ultra-XL", x: 6.0, y: 93, size: 58 },
    ], "low", "high");
    expect([...pareto].sort()).toEqual(["flash", "pro", "ultra"]);
    expect(pareto.has("legacy")).toBe(false);
  });

  it("parses and renders StepFlow, AnnotatedExcerpt, AxisCompare, and LiveFormula", () => {
    const flow = [
      "root = Surface([fl])",
      '$act = "break"',
      'fl = StepFlow("Port 4319 fermé", "vertical", $act, [n1, n2, n3], ["client->break", "break->fix", "client->fix"])',
      'n1 = FlowNode("client", "App TRAIT", "start", "Envoie POST /api/live")',
      'n2 = FlowNode("break", "Port 4319", "error", "Connexion refusée", "lsof -i :4319")',
      'n3 = FlowNode("fix", "Relancer", "fix", "Démarre le serveur local")',
    ].join("\n");
    const flowHtml = renderProgram(flow);
    expect(flowHtml).toContain('data-testid="trait-step-flow"');
    expect(flowHtml).toContain("lsof -i :4319");
    expect(flowHtml).toContain('data-ink-key="client-fix:');

    const flow4 = [
      "root = Surface([fl])",
      '$act = "n1"',
      'fl = StepFlow("Pipeline 4 étapes", "horizontal", $act, [n1, n2, n3, n4])',
      'n1 = FlowNode("n1", "Client", "start", "Init")',
      'n2 = FlowNode("n2", "Proxy", "step", "Route")',
      'n3 = FlowNode("n3", "Engine", "step", "Parse")',
      'n4 = FlowNode("n4", "Render", "ok", "Done")',
    ].join("\n");
    expect(renderProgram(flow4)).toContain('data-stack="true"');

    const excerpt = [
      "root = Surface([ex])",
      '$f = ""',
      'ex = AnnotatedExcerpt("Rayon X contrat", "Conditions.pdf", $f, [s1, s2])',
      's1 = TextSpan("good", "14 jours remboursés intégralement.", "good", "Acquis", "Essai sans risque")',
      's2 = TextSpan("trap", " Reconduit tacitement sauf préavis 60 jours.", "warn", "Piège", "Résilier avant J-60")',
    ].join("\n");
    const exHtml = renderProgram(excerpt);
    expect(exHtml).toContain('data-testid="trait-annotated-excerpt"');
    expect(exHtml).toContain('data-tone="warn"');
    expect(exHtml).toContain("Piège");

    const axis = [
      "root = Surface([ax])",
      '$p = "60"',
      'ax = AxisCompare("Train × Bus", "Train", "Bus", $p, [r1, r2], "7,50 € par heure gagnée")',
      'r1 = AxisRow("prix", "Prix", "40 €", "25 €", "right")',
      'r2 = AxisRow("temps", "Durée", "3 h", "5 h", "left")',
    ].join("\n");
    const axHtml = renderProgram(axis);
    expect(axHtml).toContain('data-testid="trait-axis-compare"');
    expect(axHtml).toContain("7,50 € par heure gagnée");
    expect(axHtml).toContain('data-ink-draw="true"');
    expect(axHtml).toContain("tc-ink-nib");

    const formula = [
      "root = Surface([lf])",
      '$vals = ""',
      'lf = LiveFormula("Coût API mensuel", "tokens * rate", "Coût estimé", "$", [v1, v2], $vals)',
      'v1 = FormulaVar("tokens", "Volume", 20, 1, 200, 1, "M tok")',
      'v2 = FormulaVar("rate", "Tarif", 1.2, 0.1, 10, 0.1, "$/1M")',
    ].join("\n");
    const fmHtml = renderProgram(formula);
    expect(fmHtml).toContain('data-testid="trait-live-formula"');
    expect(fmHtml).toContain("$24");
  });

  it("blocks XSS/script/malformed SVG paths in sanitizeInkPath and unsafe expressions in evalSafeFormula", () => {
    expect(sanitizeInkPath("M 10 20 L 100 40 A 10 10 0 0 1 120 60 Z")).toContain("M 10 20");
    expect(sanitizeInkPath("M 182 92 m -28 0 a 28 28 0 10 56 0")).toBe("M 182 92 m -28 0 a 28 28 0 1 0 56 0");
    expect(sanitizeInkPath("M 10 10 A28,28 0 0156,0")).toBe("M 10 10 A 28 28 0 0 1 56 0");
    expect(sanitizeInkPath("M 0 0 H 40 V 20 Q 50 10 60 20 S 80 30 90 20 C 1 2 3 4 5 6 T 10 10 Z")).toContain("H 40");
    expect(sanitizeInkPath("M 0 0 <script>alert(1)</script>")).toBe("");
    expect(sanitizeInkPath("javascript:alert(1)")).toBe("");
    expect(sanitizeInkPath("L 10 20")).toBe("");
    expect(sanitizeInkPath("M 10")).toBe("");
    expect(sanitizeInkPath("M 0 0 L 10")).toBe("");
    expect(sanitizeInkPath("M 0 0 H")).toBe("");
    expect(sanitizeInkPath("M 0 0 Q 1 2 3")).toBe("");
    expect(sanitizeInkPath("M 0 0 C 1 2 3 4 5")).toBe("");
    expect(sanitizeInkPath("M 0 0 A 10 10 0 0 1 20")).toBe("");
    expect(sanitizeInkPath("M 0 0 A 10 10 0 2 5 20 20")).toBe("");
    expect(sanitizeInkPath("M 0 0 L 10 20 eee")).toBe("");
    expect(sanitizeInkPath("M 0 0 L 10e+ 20")).toBe("");
    expect(sanitizeInkPath("M 0 0 L 1..2 20")).toBe("");
    expect(sanitizeInkPath("M 0 0 Z 5")).toBe("");
    expect(sanitizeInkPath(`M 0 0 ${"L 1 1 ".repeat(1000)}`)).toBe("");

    expect(evalSafeFormula("tokens * rate + 5", { tokens: 20, rate: 1.2 })).toBeCloseTo(29, 5);
    expect(evalSafeFormula("round(pow(2, 3) + sqrt(16))", {})).toBe(12);
    expect(evalSafeFormula("10 / 0", {})).toBeNull();
    expect(evalSafeFormula("process.exit(1)", {})).toBeNull();
    expect(evalSafeFormula("constructor.constructor('return 1')()", {})).toBeNull();
    expect(evalSafeFormula("a + b", { a: 1 })).toBeNull();
  });

  it("enforces InkScene stroke/callout caps, AxisCompare WebKit pivot & no dead slider, ScatterPlot AA, 0px Replay occlusion & CSS craft", () => {
    // InkScene caps strokes <= 28 and callouts <= 8 with deduplicated keys.
    const manyPaths = Array.from({ length: 34 }, (_, i) => `p${i} = InkPath("dup", "M ${i} 10 L ${i + 10} 20", "stroke")`);
    const manyCalls = Array.from({ length: 12 }, (_, i) => `c${i} = InkCallout("dup", "L${i}", "D${i}", ${10 + i * 20}, 20)`);
    const cappedCode = [
      "root = Surface([scene])",
      '$f = ""',
      `scene = InkScene(320, 160, "amber", $f, [${manyPaths.map((_, i) => `p${i}`).join(", ")}], [${manyCalls.map((_, i) => `c${i}`).join(", ")}])`,
      ...manyPaths,
      ...manyCalls,
    ].join("\n");
    const cappedHtml = renderProgram(cappedCode);
    expect((cappedHtml.match(/data-ink-draw="true"/g) ?? []).length).toBe(28);
    expect((cappedHtml.match(/class="tc-callout"/g) ?? []).length).toBe(8);
    // Replay bar sits AFTER </svg> (0 px floating occlusion over strokes).
    expect(cappedHtml.indexOf("</svg>")).toBeLessThan(cappedHtml.indexOf('class="tc-sketch-bar"'));

    // AxisCompare: WebKit translate(190 42) + transform-origin:0 0, zero dynamic rotate in React style, omits slider when one side wins all rows.
    const oneSided = [
      "root = Surface([ax])",
      '$p = "50"',
      'ax = AxisCompare("A × B", "A", "B", $p, [r1, r2])',
      'r1 = AxisRow("p", "Prix", "10 €", "20 €", "left")',
      'r2 = AxisRow("t", "Durée", "1 h", "2 h", "left")',
    ].join("\n");
    const oneSidedHtml = renderProgram(oneSided);
    expect(oneSidedHtml).toContain('transform="translate(190 42)"');
    expect(oneSidedHtml).toContain("transform-origin:0 0");
    expect((oneSidedHtml.match(/data-ink-nib-host="true"/g) ?? []).length).toBe(2);
    expect(oneSidedHtml).not.toMatch(/transform:rotate\(/);
    expect(oneSidedHtml).not.toContain('class="tc-diptych-bar"');
    expect(oneSidedHtml.indexOf("</svg>")).toBeLessThan(oneSidedHtml.indexOf('class="tc-sketch-bar"'));

    // ScatterPlot: zero opacity:0.48 dimming on non-Pareto points (WCAG AA) and non-overlapping Replay bar.
    const scCode = [
      "root = Surface([sc])",
      '$sel = ""',
      'sc = ScatterPlot("Bench", "Cost", "Score", "low", "high", $sel, [m1, m2, m3])',
      'm1 = ScatterPoint("a", "A", 1, 90)',
      'm2 = ScatterPoint("b", "B", 2, 70)',
      'm3 = ScatterPoint("c", "C", 3, 95)',
    ].join("\n");
    const scHtml = renderProgram(scCode);
    expect(scHtml).not.toContain("opacity:0.48");
    expect(scHtml.indexOf("</svg>")).toBeLessThan(scHtml.indexOf('class="tc-sketch-bar"'));

    // CSS contracts: break-word, non-absolute Replay bar, stroke halo, no will-change on nib, sans tabular diptych, AA ink-text, reduced-motion press guard.
    const css = readFileSync(path.resolve(process.cwd(), "src/styles/traitCanvas.css"), "utf8");
    expect(css).toContain("overflow-wrap: break-word;");
    expect(css).not.toContain("overflow-wrap: anywhere");
    expect(css).not.toMatch(/\.tc-sketch-bar\s*\{[^}]*position:\s*absolute/);
    expect(css).toContain("paint-order: stroke;");
    expect(css).not.toContain("will-change: opacity");
    expect(css).toContain("--tc-ink-text: color-mix(in srgb, var(--tc-ink) 72%, var(--fg));");
    expect(css).toContain(".tc-pill-btn:active:not(:disabled)");
    expect(css).toContain("transform: none !important;");
    expect(css).toMatch(/\.tc-diptych-val\s*\{[^}]*var\(--font-sans\)/);
  });
});
