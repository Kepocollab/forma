import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkCanvasSlot } from "./LinkCanvasSlot";
import { linkCanvasPromptRules, parseLinkCanvas, stripLinkCanvas } from "./linkCanvasProtocol";
import { detectUnambiguousLinkDraw, type LinkDrawSnapshot } from "./linkDrawIntent";
import { fallbackReplyMark, parseReperes } from "./repereProtocol";

const known = (id: string) => ["b1", "b2", "b3"].includes(id);

const SNAP: LinkDrawSnapshot = {
  title: "Benchmark IA & Contrat.pdf",
  app: "Safari",
  blocks: [
    { text: "Flash $0.35/1M · 74 · 240 tok/s" },
    { text: "Pro-Lite $1.20/1M · 86 · 145 tok/s" },
    { text: "Reconduit tacitement sauf préavis 60 jours" },
  ],
};

describe("Link TRAIT Canvas enrichment (keeps existing pins + adds priority visual plates)", () => {
  it("extracts <<<CANVAS ... >>> alongside pinned MARKs without leaking OpenUI into prose", () => {
    const raw = [
      "VERDICT|warn|1 piège",
      "MARK|b3|faire|warn|Reconduction auto|Préavis obligatoire 60 jours avant.|||",
      "<<<CANVAS",
      "root = Surface([ex])",
      '$f = ""',
      'ex = AnnotatedExcerpt("Rayon X contrat", "Contrat.pdf", $f, [s1])',
      's1 = TextSpan("s1", "Reconduit tacitement sauf préavis 60 jours.", "warn", "Piège", "Résilier avant J-60")',
      ">>>",
    ].join("\n");

    const reply = parseReperes(raw, known, true);
    expect(reply.verdict).toEqual({ tone: "warn", label: "1 piège" });
    expect(reply.marks).toHaveLength(1);
    expect(reply.marks[0]?.anchor).toBe("b3");
    expect(reply.canvasCode).toContain("AnnotatedExcerpt(");
    expect(reply.canvasCode).not.toContain("MARK|");
  });

  it("streams partial <<<CANVAS safely before closing >>> and drops broken final OpenUI cleanly", () => {
    const streaming = [
      "VERDICT|ok|Traduction",
      "MARK|b1|reponse|info|Traduction prête|Voir la carte ci-dessous.|||",
      "<<<CANVAS",
      "root = Surface([tr])",
      'tr = TranslateCard("Bonjour le monde", "EN → FR")',
      'partial_incomplete = InkPath("x"',
    ].join("\n");
    const mid = parseReperes(streaming, known, false);
    expect(mid.marks).toHaveLength(1);
    expect(mid.canvasCode).toContain("TranslateCard(");
    expect(mid.canvasCode).not.toContain("partial_incomplete");

    expect(parseLinkCanvas("root = Surface([nope])\nnope = NonExistent(1)", true)).toBeUndefined();
    expect(stripLinkCanvas("VERDICT|ok|RAS").rawCanvas).toBe("");

    // Bare root TRAIT Canvas component emitted without Surface([...]) auto-wraps cleanly.
    const bare = parseLinkCanvas(
      '$focus = ""\nroot = AnnotatedExcerpt("Clause", "Contrat", $focus, [TextSpan("s1", "Préavis 90 jours", "warn")])',
      true,
    );
    expect(bare).toContain("root = Surface([canvas0])");
    expect(bare).toContain("AnnotatedExcerpt(");

    // Unclosed <<<CANVAS at final EOF validates the complete program without dropping the last line.
    const unclosedFinal = [
      "VERDICT|ok|Traduction",
      "MARK|b1|reponse|info|Traduit|Prêt ci-dessous.|||",
      "<<<CANVAS openui",
      "root = Surface([tr])",
      'tr = TranslateCard("Bonjour le monde", "EN → FR")',
    ].join("\n");
    const unclosedRes = parseReperes(unclosedFinal, known, true);
    expect(unclosedRes.canvasCode).toContain("TranslateCard(");

    // <<<PATCH emitted BEFORE <<<CANVAS still preserves both marks and canvas cleanly.
    const patchThenCanvas = [
      "VERDICT|warn|1 erreur",
      "MARK|b1|faire|err|Port fermé|Corriger le port.||Corriger|fix:src/app.ts",
      "<<<PATCH src/app.ts",
      "<<<FIND",
      "const port = 4318;",
      "<<<REPLACE",
      "const port = 4319;",
      ">>>",
      "<<<CANVAS",
      "root = Surface([fl])",
      '$a = "e1"',
      'fl = StepFlow("Port 4319", "horizontal", $a, [n1, n2])',
      'n1 = FlowNode("e1", "Client", "error", "Refusé")',
      'n2 = FlowNode("f1", "Relancer", "fix", "Port 4319")',
      ">>>",
    ].join("\n");
    const bothRes = parseReperes(patchThenCanvas, known, true);
    expect(bothRes.marks).toHaveLength(1);
    expect(bothRes.marks[0]?.action?.kind).toBe("fix");
    expect(bothRes.canvasCode).toContain("StepFlow(");

    // Closed <<<CANVAS ... >>> preceding an in-progress <<<PATCH keeps its final statement while streaming (`final = false`).
    const closedCanvasBeforePatch = [
      "VERDICT|warn|1 erreur",
      "MARK|b1|faire|err|Port fermé|Corriger le port.||Corriger|fix:src/app.ts",
      "<<<CANVAS",
      "root = Surface([tr])",
      'tr = TranslateCard("Connexion refusée.", "EN → FR")',
      ">>>",
      "<<<PATCH src/app.ts",
      "<<<FIND",
      "const port = 4318",
    ].join("\n");
    const midClosed = parseReperes(closedCanvasBeforePatch, known, false);
    expect(midClosed.canvasCode).toContain("TranslateCard(");

    // Newline-terminated streaming statement emits immediately without waiting for closing >>>.
    expect(parseLinkCanvas('root = Surface([tr])\ntr = TranslateCard("Bonjour", "EN → FR")\n', false)).toContain("TranslateCard(");

    // Bare Canvas & $state declarations without <<<CANVAS fence never leak into marks or fallbackReplyMark.
    const bareDecl = 'VERDICT|ok|Bien\n$focus = ""\nsc = ScatterPlot("B", "X", "Y", "low", "high", $focus, [])\nroot = Surface([sc])';
    const bareParsed = parseReperes(bareDecl, known, true);
    expect(bareParsed.marks).toHaveLength(1);
    expect(bareParsed.marks[0]?.body).toBe("");
    expect(parseReperes('$focus = ""\nsc = ScatterPlot("B", "X", "Y", "low", "high", $focus, [])', known, true).marks).toEqual([]);
    expect(fallbackReplyMark('$focus = ""\ntr = TranslateCard("Salut", "EN → FR")')).toBeNull();
  });

  it("renders LinkCanvasSlot via real OpenUI Renderer with 0-CLS Grid Expand bar, data-testid, and single-contour CSS", () => {
    const code = [
      "root = Surface([tr])",
      'tr = TranslateCard("On devrait livrer le prototype.", "EN → FR", "Sens courant.")',
    ].join("\n");
    const html = renderToStaticMarkup(createElement(LinkCanvasSlot, { code, lang: "fr", streaming: false, title: "Traduction" }));
    expect(html).toContain('data-testid="link-canvas-slot"');
    expect(html).toContain('data-testid="trait-translate-card"');
    expect(html).toContain('data-testid="link-canvas-expand"');
    expect(html).toContain('class="rp-canvas-bar-wrap" data-open="true"');
    expect(html).toContain('data-auto-motion="true"');
    expect(html).toContain("Ouvrir en grand");

    const streamHtml = renderToStaticMarkup(createElement(LinkCanvasSlot, { code, lang: "fr", streaming: true, title: "Traduction" }));
    expect(streamHtml).toContain('class="rp-canvas-bar-wrap" data-open="false"');
    expect(streamHtml).toContain("inert");
    expect(streamHtml).not.toContain('data-testid="link-canvas-expand"');

    const css = readFileSync(path.resolve(process.cwd(), "src/styles/reperes.css"), "utf8");
    expect(css).toContain(".rp-canvas-slot .tc-plate { border: 0; border-radius: 0; background: transparent; box-shadow: none; }");
    expect(css).toContain(".rp-canvas-slot .tc-plate::before { display: none; }");
    expect(css).toContain("grid-template-rows: 0fr;");
  });

  it("routes explicit Link visual-canvas commands to mode 'canvas' while keeping plain Q&A in repères", () => {
    expect(detectUnambiguousLinkDraw("fais un schéma de l'effet Doppler ici", SNAP, "fr")?.mode).toBe("canvas");
    expect(detectUnambiguousLinkDraw("trace un pareto de ce benchmark", SNAP, "fr")?.mode).toBe("canvas");
    expect(detectUnambiguousLinkDraw("fais un rayon x de ce contrat", SNAP, "fr")?.mode).toBe("canvas");
    expect(detectUnambiguousLinkDraw("build a live calculator from these rates", SNAP, "en")?.mode).toBe("canvas");
    expect(detectUnambiguousLinkDraw("draw a diagram of this error flow", SNAP, "en")?.mode).toBe("canvas");

    // Plain Q&A stays in linked repères (now enriched with <<<CANVAS!).
    expect(detectUnambiguousLinkDraw("explique ce paragraphe", SNAP, "fr")).toBeNull();
    expect(detectUnambiguousLinkDraw("traduis ce texte", SNAP, "fr")).toBeNull();
    expect(linkCanvasPromptRules("fr")).toContain("<<<CANVAS");
    expect(linkCanvasPromptRules("en")).toContain("ScatterPlot");
  });
});
