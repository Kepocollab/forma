import { renderToStaticMarkup } from "react-dom/server";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { SourceThumbChip } from "./SourceThumbChip";
import { SourceReaderContent } from "./SourceReaderContent";
import { HtmlPreviewView, SourceBubbleBody } from "./SourceBubbleBody";
import { isExcludedPdfPageText } from "@/context/sources/pdfReader";

const source: LocalSource = {
  id:"s", ownerWorkspaceId:"draft", kind:"pdf", availability:"ready", retention:"memory", title:"Print.pdf",
  version:1, sizeBytes:1500, fingerprint:"local", addedAt:1, pageCount:3, previewDataUrl:"data:image/png;base64,DONTUSE",
  pdfPages:[1,2,3].map(page => ({page, text:"Numéro " + page, height:400, width:300})),
};
function passages(selection: number[]): SourceExcerpt[] {
  return [1,2,3].map(page => ({
    id:"p"+page, sourceId:source.id, version:1, selected:selection.includes(page),
    label:"Page " + page, anchor:{ kind:"pdf", page, rect:[0,0,1,1], quote:"Numéro " + page },
    text:"Numéro " + page, includedPages:[page],
  }));
}
const noop = () => undefined;
function thumb(selection: number[]) {
  return renderToStaticMarkup(<SourceThumbChip source={source} excerpts={passages(selection)} lang="fr" onRemove={noop} onInspect={noop} />);
}
describe("only the current page can appear as a selected PDF preview", () => {
  it("counts all, one, and zero checked pages rather than counting the first excerpt", () => {
    expect(thumb([2,3])).toContain("2/3 p.");
    expect(thumb([2])).toContain("1/3 p.");
    expect(thumb([])).toContain("0/3 p.");
  });
  it("does not reuse the excluded cover for a thumbnail or a later restored page", () => {
    expect(thumb([2])).not.toContain("DONTUSE");
    const selected = { ...source, pageCount:1, pdfPages:source.pdfPages?.slice(1,2) };
    expect(renderToStaticMarkup(<SourceReaderContent source={selected} excerpts={passages([2])} lang="en" />)).not.toContain("DONTUSE");
  });
  it("without selected passage metadata a CSV preview cannot expose all columns", () => {
    const table: LocalSource = { ...source, kind:"csv", csvHeaders:["A","B"], columnCount:2, rowCount:3 };
    expect(renderToStaticMarkup(<SourceThumbChip source={table} excerpts={[]} lang="en" onRemove={noop} onInspect={noop} />)).toContain("3×0");
  });
  it("recognises a private appendix in either product language without hiding a negative quantity", () => {
    expect(isExcludedPdfPageText("INTERNAL APPENDIX\nCosts")).toBe(true);
    expect(isExcludedPdfPageText("Notes – do not include this page")).toBe(true);
    expect(isExcludedPdfPageText("Annexe interne – juin")).toBe(true);
    expect(isExcludedPdfPageText("Prices do not include VAT.")).toBe(false);
  });
});

function previewSource(overrides: Partial<LocalSource>): LocalSource {
  return {
    id: "preview", ownerWorkspaceId: "draft", kind: "text", availability: "ready", retention: "memory",
    title: "fichier.txt", version: 1, sizeBytes: 100, fingerprint: "local", addedAt: 1, ...overrides,
  };
}
function renderBody(src: LocalSource, lang: ContextLang = "fr"): string {
  return renderToStaticMarkup(<SourceBubbleBody source={src} excerpts={[]} lang={lang} />);
}
type ClickableElement = ReactElement<{ children?: ReactNode; onClick?: () => void }>;
function findButton(node: ReactNode, label: string): ClickableElement | null {
  if (Array.isArray(node)) {
    for (const child of node as ReadonlyArray<ReactNode>) {
      const hit = findButton(child, label);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const element = node as ClickableElement;
  if (typeof element.type === "function") {
    const render = element.type as (props: ClickableElement["props"]) => ReactNode;
    return findButton(render(element.props), label);
  }
  if (element.type === "button" && element.props.children === label) return element;
  return findButton(element.props.children, label);
}

describe("floating preview bubble renders every real file type without a header bar", () => {
  it("renders HTML files live inside a sandboxed iframe by default", () => {
    const html = "<!doctype html><html><body><h1>Bonjour</h1></body></html>";
    const markup = renderBody(previewSource({ title: "landing.html", rawText: html }));
    expect(markup).toContain('class="fcb-html-frame"');
    expect(markup).toContain('sandbox="allow-scripts"');
    expect(markup).toContain('title="landing.html"');
    expect(markup).toContain("&lt;h1&gt;Bonjour&lt;/h1&gt;");
    expect(markup).toContain("Aperçu");
    expect(markup).toContain("Code");
    expect(markup).not.toContain('class="fcb-code"');
    expect(markup).not.toContain("fcb-head");
  });

  it("toggles an HTML preview to its source code on click", () => {
    const onViewChange = vi.fn();
    const html = "<h1>Hello</h1>";
    const demo = previewSource({ title: "demo.html", rawText: html });
    const button = findButton(<HtmlPreviewView source={demo} html={html} lang="en" view="preview" onViewChange={onViewChange} />, "Code");
    expect(button).not.toBeNull();
    button?.props.onClick?.();
    expect(onViewChange).toHaveBeenCalledWith("code");
    const codeMarkup = renderToStaticMarkup(<HtmlPreviewView source={demo} html={html} lang="en" view="code" onViewChange={onViewChange} />);
    expect(codeMarkup).toContain('class="fcb-code"');
    expect(codeMarkup).toContain("&lt;h1&gt;Hello&lt;/h1&gt;");
    expect(codeMarkup).not.toContain("<iframe");
  });

  it("pretty-prints minified JSON so it is readable immediately", () => {
    const markup = renderBody(previewSource({ kind: "code", title: "data.json", mimeType: "application/json", rawText: '{"name":"Forma","items":[1,2]}' }));
    expect(markup).toContain('class="fcb-code"');
    expect(markup).toContain("&quot;name&quot;: &quot;Forma&quot;");
    expect(markup).toContain("\n  &quot;items&quot;: [\n    1,\n    2\n  ]");
  });

  it("falls back to a real embedded PDF viewer when no rasterized page image exists", () => {
    const markup = renderBody(previewSource({
      kind: "pdf", title: "contrat.pdf", objectUrl: "blob:forma-pdf", rawText: "Texte brut",
      pdfPages: [{ page: 1, text: "Texte brut", width: 300, height: 400 }],
    }));
    expect(markup).toContain('class="fcb-pdf-frame"');
    expect(markup).toContain("blob:forma-pdf#toolbar=0&amp;navpanes=0");
    expect(markup).toContain('title="contrat.pdf"');
    expect(markup).not.toContain("fcb-pdf-text");
    const raster = renderBody(previewSource({
      kind: "pdf", title: "scan.pdf", objectUrl: "blob:scan", previewDataUrl: "data:image/png;base64,AAAA",
      pdfPages: [{ page: 1, text: "", previewDataUrl: "data:image/png;base64,AAAA", width: 300, height: 400 }],
    }));
    expect(raster).toContain('class="fcb-pdf-page"');
    expect(raster).not.toContain("fcb-pdf-frame");
  });

  it("never squashes video before playback by using a timestamped source and no blob poster", () => {
    const markup = renderBody(previewSource({
      kind: "video", title: "clip.mp4", mimeType: "video/mp4", objectUrl: "blob:clip", previewDataUrl: "blob:clip",
    }));
    expect(markup).toContain('src="blob:clip#t=0.01"');
    expect(markup).toContain('class="fcb-video"');
    expect(markup).toContain('preload="metadata"');
    expect(markup).not.toContain("poster=");
    const withPoster = renderBody(previewSource({
      kind: "video", title: "clip.mp4", objectUrl: "blob:clip", previewDataUrl: "data:image/jpeg;base64,AAAA",
    }));
    expect(withPoster).toContain('poster="data:image/jpeg;base64,AAAA"');
  });

  it("renders markdown emphasis, inline code, fenced blocks, lists and quotes as pure React nodes", () => {
    const md = "# Titre\n\nUn **mot** et `code`.\n\n```ts\nconst a = 1;\n```\n\n- un\n- deux\n\n> citation";
    const markup = renderBody(previewSource({ kind: "markdown", title: "notes.md", rawText: md }));
    expect(markup).toContain("<h3>Titre</h3>");
    expect(markup).toContain("<strong>mot</strong>");
    expect(markup).toContain('class="fcb-inline-code">code</code>');
    expect(markup).toContain('class="fcb-md-code"');
    expect(markup).toContain("const a = 1;");
    expect(markup).toContain("<ul><li>un</li><li>deux</li></ul>");
    expect(markup).toContain("<blockquote>citation</blockquote>");
  });
});
