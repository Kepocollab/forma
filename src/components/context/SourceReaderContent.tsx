import { Check } from "lucide-react";
import { includedPageNumbers, PdfPageView } from "./PdfPageView";
import { useState, type ReactNode } from "react";
import type { DraftReview } from "@/hooks/workspaceChoices";
import type { ContextLang, LocalSource, NormalizedRect, SourceExcerpt } from "@/context/types";
import { getSourceCopy } from "./contextLabels";
import { ImageInspector, WorkspaceInspector } from "./SourceReaderMedia";

export interface SourceReaderContentProps {
  source: LocalSource;
  excerpts: ReadonlyArray<SourceExcerpt>;
  highlightedExcerptId?: string | null;
  lang: ContextLang;
  workspaceHasUpdates?: boolean;
  draftReview?: DraftReview;
  onChangeIncludedPages?: (sourceId: string, pages: number[]) => void;
  onChangeIncludedColumns?: (sourceId: string, columns: number[]) => void;
  onToggleExcerpt?: (excerptId: string, selected: boolean) => void;
  onUpdateExcerptText?: (excerptId: string, text: string) => void;
  onUpdateImageRegion?: (sourceId: string, region: NormalizedRect, text: string) => void;
  onViewWorkspaceChanges?: (workspaceId: string) => void;
}

export function SourceReaderContent(props: SourceReaderContentProps) {
  const { source } = props;
  if (source.kind === "pdf") return <PdfInspector {...props} />;
  if (source.kind === "csv") return <CsvInspector {...props} />;
  if (source.kind === "image" && !props.excerpts.some(ex => ex.sourceId === source.id && ex.anchor.kind === "text")) {
    return <ImageInspector source={source} excerpts={props.excerpts} lang={props.lang} onUpdateImageRegion={props.onUpdateImageRegion} />;
  }
  if (source.kind === "workspace" && source.referencedWorkspaceId) {
    return <WorkspaceInspector source={source} excerpts={props.excerpts} lang={props.lang}
      workspaceHasUpdates={props.workspaceHasUpdates} draftReview={props.draftReview}
      onViewWorkspaceChanges={props.onViewWorkspaceChanges} />;
  }
  return <TextInspector {...props} />;
}

/* --- Safe Markdown: semantic React only, zero innerHTML. --- */
type MdBlock = { kind: "heading"; level: 3 | 4; text: string } | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string } | { kind: "code"; text: string } | { kind: "para"; text: string };

const MD_HINT = /(?:^|\n)\s{0,3}(?:#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s)|\*\*[^*\n]+\*\*|`[^`\n]+`/u;
const MD_HEADING = /^#{1,6}\s+(.*?)(?:\s+#+)?$/u;
const MD_BULLET = /^[-*+]\s+(.*)$/u;
const MD_ORDERED = /^\d{1,3}[.)]\s+(.*)$/u;
const MD_QUOTE = /^>\s?(.*)$/u;
const MD_RULE = /^(?:[-*_]\s*){3,}$/u;
const MD_INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\))/u;

function isMarkdownSource(source: LocalSource, excerpts: ReadonlyArray<SourceExcerpt>): boolean {
  if (source.kind === "markdown") return true;
  return source.kind === "text" && MD_HINT.test(source.rawText ?? excerpts.map((ex) => ex.text).join("\n"));
}

/** Heading, list, quote, fenced code and paragraph awareness — no HTML parsing. */
function markdownBlocks(raw: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let fence: string[] | null = null;
  const flushPara = () => { if (para.length) blocks.push({ kind: "para", text: para.join(" ") }); para = []; };
  const flushList = () => { if (list) { blocks.push({ kind: "list", ordered: list.ordered, items: list.items }); list = null; } };
  const pushQuote = (text: string) => { flushPara(); flushList(); blocks.push({ kind: "quote", text }); };
  for (const line of raw.replace(/\r\n?/gu, "\n").split("\n")) {
    const text = line.trim();
    if (/^```/u.test(text)) {
      if (fence) { blocks.push({ kind: "code", text: fence.join("\n") }); fence = null; }
      else { flushPara(); flushList(); fence = []; }
      continue;
    }
    if (fence) { fence.push(line); continue; }
    if (!text) { flushPara(); flushList(); continue; }
    if (MD_RULE.test(text)) { flushPara(); flushList(); continue; }
    const heading = MD_HEADING.exec(text);
    if (heading) {
      flushPara(); flushList();
      const level = text.startsWith("# ") ? 3 : 4;
      blocks.push({ kind: "heading", level, text: (heading[1] ?? "").trim() });
      continue;
    }
    const bullet = MD_BULLET.exec(text);
    const ordered = bullet ? null : MD_ORDERED.exec(text);
    if (bullet || ordered) {
      flushPara();
      const wanted = Boolean(ordered);
      if (list && list.ordered !== wanted) flushList();
      if (!list) list = { ordered: wanted, items: [] };
      list.items.push((bullet?.[1] ?? ordered?.[1] ?? "").trim());
      continue;
    }
    const quote = MD_QUOTE.exec(text);
    if (quote) { pushQuote((quote[1] ?? "").trim()); continue; }
    flushList();
    para.push(text);
  }
  if (fence) blocks.push({ kind: "code", text: fence.join("\n") });
  flushPara(); flushList();
  return blocks;
}

function inlineNodes(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  let index = 0;
  for (;;) {
    const match = MD_INLINE.exec(rest);
    if (!match) { if (rest) nodes.push(rest); return nodes; }
    if (match.index > 0) nodes.push(rest.slice(0, match.index));
    const token = match[0];
    const key = `${prefix}${index++}`;
    if (token.startsWith("`")) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("[")) nodes.push(<span key={key} className="fc-md-link">{token.slice(1, token.indexOf("]"))}</span>);
    else if (token.startsWith("*") && !token.startsWith("**")) nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    else nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    rest = rest.slice(match.index + token.length);
  }
}

function MarkdownBody({ text }: { text: string }) {
  return (
    <div className="fc-md">
      {markdownBlocks(text).map((block, index) => {
        if (block.kind === "heading") {
          return block.level === 3 ? <h3 key={index}>{inlineNodes(block.text, `${index}-`)}</h3>
            : <h4 key={index}>{inlineNodes(block.text, `${index}-`)}</h4>;
        }
        if (block.kind === "list") {
          const items = block.items.map((item, i) => <li key={i}>{inlineNodes(item, `${index}-${i}-`)}</li>);
          return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
        }
        if (block.kind === "code") return <pre key={index}><code>{block.text}</code></pre>;
        if (block.kind === "quote") return <blockquote key={index}>{inlineNodes(block.text, `${index}-`)}</blockquote>;
        return <p key={index}>{inlineNodes(block.text, `${index}-`)}</p>;
      })}
    </div>
  );
}

function TextInspector({ source, excerpts, highlightedExcerptId, onToggleExcerpt, onUpdateExcerptText, lang }: SourceReaderContentProps) {
  const sourceExcerpts = excerpts.filter((e) => e.sourceId === source.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const fr = lang === "fr";
  const markdown = isMarkdownSource(source, sourceExcerpts);
  if (sourceExcerpts.length === 0) {
    return <div className="fc-reader-plain">{markdown
      ? <MarkdownBody text={source.rawText ?? ""} />
      : <p className="whitespace-pre-wrap">{source.rawText ?? ""}</p>}</div>;
  }
  return (
    <div className="fc-reader-doc" data-markdown={markdown ? "true" : undefined}>
      {sourceExcerpts.map((ex) => {
        const editing = editingId === ex.id;
        return (
          <article key={ex.id} data-testid={`reader-excerpt-${ex.id}`} data-selected={ex.selected}
            data-highlighted={ex.id === highlightedExcerptId} className="fc-reader-block">
            <label className="fc-reader-include" title={ex.label}>
              <input type="checkbox" checked={ex.selected} aria-label={fr ? `Inclure : ${ex.label}` : `Include: ${ex.label}`}
                onChange={(e) => onToggleExcerpt?.(ex.id, e.target.checked)} className="fc-checkbox-input" />
              <span className="fc-checkbox-box" data-checked={ex.selected} aria-hidden="true">
                {ex.selected ? <Check size={11} strokeWidth={2.5} /> : null}
              </span>
            </label>
            <div className="fc-reader-block-body">
              {editing ? (
                <div className="space-y-2">
                  <textarea aria-label={fr ? "Texte de l’extrait" : "Excerpt text"} rows={3} value={draft}
                    onChange={(e) => setDraft(e.target.value)} className="fc-textarea" />
                  <div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => setEditingId(null)} className="fc-btn-text">{fr ? "Annuler" : "Cancel"}</button>
                    <button type="button" className="fc-btn-primary"
                      onClick={() => { onUpdateExcerptText?.(ex.id, draft.trim()); setEditingId(null); }}>OK</button>
                  </div>
                </div>
              ) : onUpdateExcerptText ? (
                <button type="button" className="fc-reader-block-text" title={fr ? "Modifier l’extrait" : "Edit excerpt"}
                  onClick={() => { setEditingId(ex.id); setDraft(ex.text); }}>
                  {markdown ? <MarkdownBody text={ex.text} /> : <span className="whitespace-pre-wrap">{ex.text}</span>}
                </button>
              ) : (
                <div className="fc-reader-block-text">
                  {markdown ? <MarkdownBody text={ex.text} /> : <span className="whitespace-pre-wrap">{ex.text}</span>}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function PdfInspector({ source, excerpts, lang, onChangeIncludedPages }: SourceReaderContentProps) {
  const copy = getSourceCopy(lang);
  const pages = source.pdfPages ?? [];
  const included = includedPageNumbers(source, excerpts);
  const [activePage, setActivePage] = useState<number>(pages[0]?.page ?? 1);
  const current = pages.find((p) => p.page === activePage) ?? pages[0];
  function togglePage(pageNum: number): void {
    setActivePage(pageNum);
    const next = new Set(included);
    if (next.has(pageNum)) next.delete(pageNum);
    else next.add(pageNum);
    onChangeIncludedPages?.(source.id, [...next].sort((a, b) => a - b));
  }
  return (
    <div className="space-y-4">
      <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">{copy.pagesSelected(included.size, source.pageCount ?? pages.length)}</p>
      {current && <PdfPageView key={source.id + ":" + current.page} current={current} pages={pages} lang={lang} />}
      <div className="space-y-1.5" role="group" aria-label={lang === "fr" ? "Pages incluses" : "Included pages"}>
        {pages.map((page) => {
          const checked = included.has(page.page);
          return (
            <div key={page.page} data-testid={`reader-pdf-page-${page.page}`}
              className={`fc-reader-row ${activePage === page.page ? "fc-reader-row-active" : ""}`}>
              <label className="relative flex cursor-pointer items-center gap-2.5">
                <input type="checkbox" checked={checked} disabled={!page.text.trim()}
                  onChange={() => togglePage(page.page)} className="fc-checkbox-input" />
                <span className="fc-checkbox-box" data-checked={checked} aria-hidden="true">
                  {checked ? <Check size={11} strokeWidth={2.5} /> : null}
                </span>
                <span className="text-[13px] font-medium tabular-nums text-[var(--fg)]">Page {page.page}</span>
              </label>
              <button type="button" aria-current={current === page ? "page" : undefined} onClick={() => setActivePage(page.page)}
                className="min-w-0 flex-1 truncate text-left text-[12px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
                {page.text.trim().slice(0, 72) || (lang === "fr" ? "Sans texte lisible" : "No readable text")}
              </button>
            </div>
          );
        })}
      </div>
      {current?.text ? <div className="fc-reader-quote">{current.text}</div> : null}
    </div>
  );
}

function CsvInspector({ source, excerpts, lang, onChangeIncludedColumns }: SourceReaderContentProps) {
  const copy = getSourceCopy(lang);
  const headers = source.csvHeaders ?? [];
  const rows = source.csvRows ?? [];
  const primary = excerpts.find((e) => e.sourceId === source.id);
  const included = new Set(primary?.selected ? primary.includedColumns ?? [] : []);
  function toggleCol(colIdx: number): void {
    const next = new Set(included);
    if (next.has(colIdx)) next.delete(colIdx);
    else next.add(colIdx);
    onChangeIncludedColumns?.(source.id, [...next].sort((a, b) => a - b));
  }
  return (
    <div className="fc-reader-stack">
      <p className="fc-reader-meta">
        {copy.colsSelected(included.size, headers.length)}
        {rows.length > 24 && (lang === "fr" ? ` · Aperçu : 24 lignes sur ${rows.length}` : ` · Preview: 24 of ${rows.length} rows`)}
        {source.csvTruncated && (lang === "fr" ? " · Fichier tronqué à l’import" : " · File truncated on import")}
      </p>
      <div className="fc-reader-table-wrap">
        <table className="fc-reader-table">
          <thead>
            <tr>
              {headers.map((header, idx) => {
                const checked = included.has(idx);
                return (
                  <th key={idx}>
                    <label data-testid={`reader-csv-col-${idx}`} className="relative inline-flex cursor-pointer items-center gap-2 text-[var(--fg)]">
                      <input type="checkbox" checked={checked} onChange={() => toggleCol(idx)} className="fc-checkbox-input" />
                      <span className="fc-checkbox-box" data-checked={checked} aria-hidden="true">
                        {checked ? <Check size={11} strokeWidth={2.5} /> : null}
                      </span>
                      <span>{header}</span>
                    </label>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 24).map((row, rowIdx) => (
              <tr key={rowIdx}>
                {headers.map((_, colIdx) => (
                  <td key={colIdx} data-excluded={!included.has(colIdx)}>{row[colIdx] ?? ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
