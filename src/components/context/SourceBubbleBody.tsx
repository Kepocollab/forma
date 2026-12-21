import { AlertCircle, ChevronLeft, ChevronRight, Film } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { createTrackedObjectUrl, revokeTrackedObjectUrl } from "@/context/sources/mediaUtils";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";

export type PreviewView = "preview" | "code";

const HTML_MARKUP_RE = /^\s*(?:<!doctype\s+html\b|<html[\s>])/i;
const TAG_RE = /<[a-z!/][^>]*>/i;
const SVG_START_RE = /^\s*(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/i;
const MD_HINT = /(?:^|\n)\s{0,3}(?:#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s|>\s|```)|\*\*[^*\n]+\*\*|`[^`\n]+`/u;
const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/u;
const AUDIO_BARS = [10, 18, 26, 14, 22, 30, 16, 24, 12, 20, 28, 15, 9];

const mimeOf = (source: LocalSource): string => source.mimeType?.trim().toLowerCase() ?? "";
const isHtmlSource = (source: LocalSource, fallback: string): boolean =>
  /\.html?$/i.test(source.title) || mimeOf(source) === "text/html" || HTML_MARKUP_RE.test(fallback);
const isSvgSource = (source: LocalSource, rawSvg: string): boolean =>
  /\.svg$/i.test(source.title) || mimeOf(source) === "image/svg+xml" || SVG_START_RE.test(rawSvg);
const isJsonSource = (source: LocalSource, fallback: string): boolean =>
  /\.json$/i.test(source.title) || mimeOf(source) === "application/json" || mimeOf(source).endsWith("+json")
  || (source.kind === "code" && /^\s*[\[{]/u.test(fallback));

function htmlDocument(raw: string): string {
  if (TAG_RE.test(raw)) return raw;
  const text = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>body{margin:0;padding:22px;font:15px/1.6 system-ui,-apple-system,sans-serif;color:#1c1a17;background:#fff}'
    + 'article{max-width:68ch;margin:0 auto;white-space:pre-wrap}</style></head><body><article>' + text + '</article></body></html>';
}
function prettyJson(raw: string): string {
  try { return JSON.stringify(JSON.parse(raw), null, 2) ?? raw; } catch { return raw; }
}
function svgSourceText(source: LocalSource, fallback: string): string {
  if (source.rawText?.trim()) return source.rawText;
  return source.kind === "image" ? "" : fallback;
}

type DocBlock = { kind: "heading"; level: 3 | 4; text: string } | { kind: "list"; ordered: boolean; items: string[] } | { kind: "quote" | "code" | "para"; text: string };

function parseDocBlocks(raw: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  let para: string[] = [], fence: string[] | null = null;
  let list: { ordered: boolean; items: string[] } | null = null;
  const flushPara = () => { if (para.length) { blocks.push({ kind: "para", text: para.join(" ") }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ kind: "list", ordered: list.ordered, items: list.items }); list = null; } };
  for (const line of raw.replace(/\r\n?/gu, "\n").split("\n")) {
    const text = line.trim();
    if (/^```/u.test(text)) {
      if (fence) { blocks.push({ kind: "code", text: fence.join("\n") }); fence = null; } else { flushPara(); flushList(); fence = []; }
      continue;
    }
    if (fence) { fence.push(line); continue; }
    if (!text || /^(?:[-*_]\s*){3,}$/u.test(text)) { flushPara(); flushList(); continue; }
    const heading = /^#{1,6}\s+(.*?)(?:\s+#+)?$/u.exec(text);
    if (heading) {
      flushPara(); flushList();
      blocks.push({ kind: "heading", level: /^#{1,2}\s/u.test(text) ? 3 : 4, text: (heading[1] ?? "").trim() }); continue;
    }
    const bullet = /^[-*+]\s+(.*)$/u.exec(text);
    const ordered = bullet ? null : /^\d{1,3}[.)]\s+(.*)$/u.exec(text);
    if (bullet || ordered) {
      flushPara();
      const wanted = Boolean(ordered);
      if (list && list.ordered !== wanted) flushList();
      if (!list) list = { ordered: wanted, items: [] };
      list.items.push((bullet?.[1] ?? ordered?.[1] ?? "").trim());
      continue;
    }
    const quote = /^>\s?(.*)$/u.exec(text);
    if (quote) { flushPara(); flushList(); blocks.push({ kind: "quote", text: (quote[1] ?? "").trim() }); continue; }
    flushList(); para.push(text);
  }
  if (fence) blocks.push({ kind: "code", text: fence.join("\n") });
  flushPara(); flushList();
  return blocks;
}

function inlineNodes(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text, index = 0;
  for (;;) {
    const match = INLINE_RE.exec(rest);
    if (!match) { if (rest) nodes.push(rest); return nodes; }
    if (match.index > 0) nodes.push(rest.slice(0, match.index));
    const token = match[0], key = `${prefix}${index++}`;
    if (token.startsWith("`")) nodes.push(<code key={key} className="fcb-inline-code">{token.slice(1, -1)}</code>);
    else if (token.startsWith("**") || token.startsWith("__")) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    rest = rest.slice(match.index + token.length);
  }
}

function DocPreview({ text }: { text: string }) {
  return (
    <div className="fcb-doc fcb-md">
      {parseDocBlocks(text).map((block, i) => {
        if (block.kind === "heading") {
          return block.level === 3 ? <h3 key={i}>{inlineNodes(block.text, `${i}-`)}</h3> : <h4 key={i}>{inlineNodes(block.text, `${i}-`)}</h4>;
        }
        if (block.kind === "list") {
          const items = block.items.map((item, j) => <li key={j}>{inlineNodes(item, `${i}-${j}-`)}</li>);
          return block.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        if (block.kind === "code") return <pre key={i} className="fcb-md-code"><code>{block.text}</code></pre>;
        if (block.kind === "quote") return <blockquote key={i}>{inlineNodes(block.text, `${i}-`)}</blockquote>;
        return <p key={i}>{inlineNodes(block.text, `${i}-`)}</p>;
      })}
    </div>
  );
}

export function CodeBlock({ text }: { text: string }) {
  return <pre className="fcb-code" tabIndex={0}><code>{text}</code></pre>;
}

export function PreviewToggle({ view, lang, onChange }: { view: PreviewView; lang: ContextLang; onChange: (view: PreviewView) => void }) {
  const fr = lang === "fr";
  const roving = useRovingHighlight(".fcb-seg-btn");
  const lens = useTravelLens(view, lang);
  const setRef = useCallback((el: HTMLDivElement | null) => {
    roving.containerRef.current = el; lens.containerRef.current = el;
  }, [roving.containerRef, lens.containerRef]);
  const options: ReadonlyArray<readonly [PreviewView, string]> = [["preview", fr ? "Aperçu" : "Preview"], ["code", "Code"]];
  return (
    <div ref={setRef} className="fcb-seg forma-roving-host forma-lens-group" role="group" aria-label={fr ? "Mode d’aperçu" : "Preview mode"}
      data-has-lens={lens.lensStyle ? "true" : undefined} onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <RovingPill style={roving.pillStyle} className="rounded-full" />
      {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
      {options.map(([id, label]) => (
        <button key={id} ref={lens.setItemRef(id)} type="button" className="fcb-seg-btn forma-press" data-testid={`bubble-mode-${id}`}
          aria-pressed={view === id} onClick={() => onChange(id)}>{label}</button>
      ))}
    </div>
  );
}

export function HtmlPreviewView({ source, html, sourceText, lang, view, onViewChange }: {
  source: LocalSource; html: string; sourceText?: string; lang: ContextLang; view: PreviewView; onViewChange: (view: PreviewView) => void;
}) {
  const fr = lang === "fr";
  const code = sourceText ?? html;
  return (
    <div className="fcb-visual">
      <PreviewToggle view={view} lang={lang} onChange={onViewChange} />
      <div key={view} className="forma-tab-enter">
        {view === "code" ? (
          code.trim() ? <CodeBlock text={code} /> : <p className="fcb-note forma-tab-enter">{fr ? "Aucun code source à afficher." : "No source code to show."}</p>
        ) : (
          <iframe className="fcb-html-frame" data-testid="bubble-html-frame" title={source.title} sandbox="allow-scripts" srcDoc={html} />
        )}
      </div>
    </div>
  );
}

function SvgPreview({ source, rawSvg, lang, view, onViewChange }: {
  source: LocalSource; rawSvg: string; lang: ContextLang; view: PreviewView; onViewChange: (view: PreviewView) => void;
}) {
  const fr = lang === "fr";
  const external = source.objectUrl ?? source.previewDataUrl;
  const [blobUrl, setBlobUrl] = useState<string>();
  useEffect(() => {
    if (external || !rawSvg.trim() || typeof Blob === "undefined") { setBlobUrl(undefined); return; }
    const url = createTrackedObjectUrl(new Blob([rawSvg], { type: "image/svg+xml" }));
    setBlobUrl(url);
    return () => revokeTrackedObjectUrl(url);
  }, [external, rawSvg]);
  const src = external ?? blobUrl, hasRaw = rawSvg.trim().length > 0;
  return (
    <div className="fcb-visual">
      {hasRaw ? <PreviewToggle view={view} lang={lang} onChange={onViewChange} /> : null}
      <div key={hasRaw ? view : "img"} className="forma-tab-enter">
        {hasRaw && view === "code" ? <CodeBlock text={rawSvg} /> : src ? (
          <img src={src} alt={source.title} className="fcb-image forma-img-reveal" draggable={false} />
        ) : <p className="fcb-note forma-tab-enter">{fr ? "Aperçu SVG indisponible." : "No SVG preview available."}</p>}
      </div>
    </div>
  );
}

function CsvView({ source, lang, fallback }: { source: LocalSource; lang: ContextLang; fallback: string }) {
  const fr = lang === "fr";
  const rawRows = source.csvRows ?? [];
  const hasHeaders = Boolean(source.csvHeaders?.length);
  const headers = hasHeaders ? source.csvHeaders ?? [] : rawRows[0] ?? [];
  const rows = hasHeaders ? rawRows : rawRows.slice(1);
  if (!headers.length && !rows.length) {
    return fallback.trim() ? <pre className="fcb-text">{fallback}</pre> : <p className="fcb-note forma-tab-enter">{fr ? "Aucune ligne à afficher." : "No rows to preview."}</p>;
  }
  const preview = rows.slice(0, 25), total = source.rowCount ?? rows.length;
  const truncated = rows.length > 25 || Boolean(source.csvTruncated);
  return (
    <div className="fcb-csv">
      <div className="fcb-table-wrap" tabIndex={0}>
        <table className="fcb-table">
          <thead><tr>{headers.map((head, i) => <th key={i} title={head}>{head}</th>)}</tr></thead>
          <tbody>{preview.map((row, r) => <tr key={r}>{headers.map((_, c) => <td key={c}>{row[c] ?? ""}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {truncated ? <p className="fcb-caption">{fr ? `Aperçu : ${preview.length} sur ${total} lignes` : `Preview: ${preview.length} of ${total} rows`}{source.csvTruncated ? (fr ? " · tronqué" : " · truncated") : ""}</p> : null}
    </div>
  );
}

function PdfView({ source, lang, fallback }: { source: LocalSource; lang: ContextLang; fallback: string }) {
  const fr = lang === "fr";
  const pages = source.pdfPages ?? [];
  const total = Math.max(pages.length, source.pageCount ?? 0, 1);
  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, Math.max(0, pages.length - 1));
  const page = pages[safeIndex], pageNum = page?.page ?? safeIndex + 1;
  const image = page?.previewDataUrl ?? (pageNum === 1 ? source.previewDataUrl : undefined);
  if (!image && source.objectUrl) {
    return <div className="fcb-pdf"><iframe className="fcb-pdf-frame" data-testid="bubble-pdf-frame" src={`${source.objectUrl}#toolbar=0&navpanes=0`} title={source.title} /></div>;
  }
  const text = (page?.text ?? (pages.length === 0 ? fallback : "")).trim();
  const go = (next: number) => setIndex(Math.max(0, Math.min(pages.length - 1, next)));
  return (
    <div className="fcb-pdf">
      {image ? <img key={pageNum} src={image} alt={`Page ${pageNum}`} className="fcb-pdf-page" draggable={false} /> : null}
      {total > 1 ? (
        <div className="fcb-pager">
          <button type="button" className="fcb-pager-btn forma-press" aria-label={fr ? "Page précédente" : "Previous page"} disabled={safeIndex <= 0} onClick={() => go(safeIndex - 1)}><ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" /></button>
          <span className="fcb-pager-label"><b><LiquidTime text={String(pageNum)} running={false} done={false} /></b> / {total}</span>
          <button type="button" className="fcb-pager-btn forma-press" aria-label={fr ? "Page suivante" : "Next page"} disabled={safeIndex >= pages.length - 1} onClick={() => go(safeIndex + 1)}><ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" /></button>
        </div>
      ) : null}
      {text ? <pre key={`t-${pageNum}`} className="fcb-text fcb-pdf-text forma-tab-enter">{text}</pre> : <p className="fcb-note forma-tab-enter">{fr ? "Pas de texte lisible sur cette page." : "No readable text on this page."}</p>}
    </div>
  );
}

export function SourceBubbleBody({ source, excerpts, lang }: { source: LocalSource; excerpts: ReadonlyArray<SourceExcerpt>; lang: ContextLang }) {
  const fr = lang === "fr";
  const [view, setView] = useState<PreviewView>("preview");
  if (source.availability === "error") return <div className="fcb-empty fcb-error forma-tab-enter" role="status"><AlertCircle size={17} strokeWidth={1.8} aria-hidden="true" /><p>{source.errorMessage ?? (fr ? "Lecture impossible" : "Could not read this file.")}</p></div>;
  if (source.availability === "detached") return <div className="fcb-empty forma-tab-enter" role="status"><p>{fr ? "L’original n’est pas conservé après rechargement." : "The original wasn’t kept after reload."}</p></div>;
  const fallback = source.rawText ?? excerpts.filter((e) => e.sourceId === source.id).map((e) => e.text).join("\n\n");
  const rawSvg = svgSourceText(source, fallback);
  if (isHtmlSource(source, fallback)) {
    return <HtmlPreviewView source={source} html={htmlDocument(fallback)} sourceText={source.rawText ?? fallback} lang={lang} view={view} onViewChange={setView} />;
  }
  if (isSvgSource(source, rawSvg)) return <SvgPreview source={source} rawSvg={rawSvg} lang={lang} view={view} onViewChange={setView} />;
  if (isJsonSource(source, fallback)) {
    return fallback.trim() ? <CodeBlock text={prettyJson(fallback)} /> : <p className="fcb-note forma-tab-enter">{fr ? "Aucun JSON à afficher." : "Nothing to preview."}</p>;
  }
  if (source.kind === "image") {
    const src = source.objectUrl || source.previewDataUrl;
    return src ? <img src={src} alt={source.title} className="fcb-image forma-img-reveal" draggable={false} /> : <p className="fcb-note forma-tab-enter">{fr ? "Aucun aperçu d’image." : "No image preview."}</p>;
  }
  if (source.kind === "video") {
    const poster = source.previewDataUrl?.startsWith("data:image/") ? source.previewDataUrl : undefined;
    return source.objectUrl
      ? <video key={source.objectUrl} src={`${source.objectUrl}#t=0.01`} poster={poster} controls playsInline preload="metadata" className="fcb-video" aria-label={source.title} />
      : <div className="fcb-empty forma-tab-enter"><Film size={18} strokeWidth={1.7} aria-hidden="true" /><p>{fr ? "Lecture vidéo indisponible pour cette source." : "Video playback unavailable for this source."}</p></div>;
  }
  if (source.kind === "audio") {
    return (
      <div className="fcb-audio-stage">
        <div className="fcb-wave" aria-hidden="true">{AUDIO_BARS.map((h, i) => <span key={i} style={{ height: `${h}px` }} />)}</div>
        {source.objectUrl ? <audio key={source.objectUrl} src={source.objectUrl} controls preload="metadata" className="fcb-audio" aria-label={source.title} /> : <p className="fcb-note forma-tab-enter">{fr ? "Lecture audio indisponible pour cette source." : "Audio playback unavailable for this source."}</p>}
      </div>
    );
  }
  if (source.kind === "csv") return <CsvView source={source} lang={lang} fallback={fallback} />;
  if (source.kind === "pdf") return <PdfView key={source.id} source={source} lang={lang} fallback={fallback} />;
  if (source.kind === "code") return fallback.trim() ? <CodeBlock text={fallback} /> : <p className="fcb-note forma-tab-enter">{fr ? "Aucun code à afficher." : "Nothing to preview."}</p>;
  const markdown = source.kind === "markdown" || source.kind === "doc" || (source.kind === "text" && MD_HINT.test(fallback));
  if (markdown) return fallback.trim() ? <DocPreview text={fallback} /> : <p className="fcb-note forma-tab-enter">{fr ? "Document vide." : "Empty document."}</p>;
  return fallback.trim() ? <pre className="fcb-text">{fallback}</pre> : <p className="fcb-note forma-tab-enter">{fr ? "Aucun texte à afficher." : "Nothing to preview."}</p>;
}
