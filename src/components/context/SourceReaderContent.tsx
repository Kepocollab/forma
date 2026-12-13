import { Check } from "lucide-react";
import { includedPageNumbers, PdfPageView } from "./PdfPageView";
import { useState } from "react";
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
    return (
      <ImageInspector
        source={source}
        excerpts={props.excerpts}
        lang={props.lang}
        onUpdateImageRegion={props.onUpdateImageRegion}
      />
    );
  }
  if (source.kind === "workspace" && source.referencedWorkspaceId) {
    return (
      <WorkspaceInspector
        source={source}
        excerpts={props.excerpts}
        lang={props.lang}
        workspaceHasUpdates={props.workspaceHasUpdates} draftReview={props.draftReview}
        onViewWorkspaceChanges={props.onViewWorkspaceChanges}
      />
    );
  }
  return <TextInspector {...props} />;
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
      <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
        {copy.pagesSelected(included.size, source.pageCount ?? pages.length)}
      </p>

      {current && <PdfPageView key={source.id + ":" + current.page} current={current} pages={pages} lang={lang} />}

      <div className="space-y-1.5" role="group" aria-label={lang === "fr" ? "Pages incluses" : "Included pages"}>
        {pages.map((page) => {
          const checked = included.has(page.page);
          return (
            <div
              key={page.page}
              data-testid={`reader-pdf-page-${page.page}`}
              className={`fc-reader-row ${activePage === page.page ? "fc-reader-row-active" : ""}`}
            >
              <label className="relative flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!page.text.trim()}
                  onChange={() => togglePage(page.page)}
                  className="fc-checkbox-input"
                />
                <span className="fc-checkbox-box" data-checked={checked} aria-hidden="true">
                  {checked ? <Check size={11} strokeWidth={2.5} /> : null}
                </span>
                <span className="text-[13px] font-medium tabular-nums text-[var(--fg)]">Page {page.page}</span>
              </label>
              <button
                type="button"
                aria-current={current === page ? "page" : undefined}
                onClick={() => setActivePage(page.page)}
                className="min-w-0 flex-1 truncate text-left text-[12px] text-[var(--fg-muted)] hover:text-[var(--fg)]"
              >
                {page.text.trim().slice(0, 72) || (lang === "fr" ? "Sans texte lisible" : "No readable text")}
              </button>
            </div>
          );
        })}
      </div>

      {current?.text ? (
        <div className="rounded-[14px] bg-[var(--surface-alt)] p-3 text-[13px] leading-relaxed text-[var(--fg)]">
          {current.text}
        </div>
      ) : null}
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
    <div className="space-y-3">
      <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
        {copy.colsSelected(included.size, headers.length)}
        {rows.length > 24 && (lang === "fr" ? ` · Aperçu : 24 lignes sur ${rows.length}` : ` · Preview: 24 of ${rows.length} rows`)}
        {source.csvTruncated && (lang === "fr" ? " · Fichier tronqué à l’import" : " · File truncated on import")}
      </p>
      <div className="overflow-x-auto rounded-[14px] border border-[var(--line)]">
        <table className="w-full border-collapse text-left text-[12.5px] tabular-nums">
          <thead>
            <tr className="border-b border-[var(--line)] bg-[var(--surface-alt)]">
              {headers.map((header, idx) => {
                const checked = included.has(idx);
                return (
                  <th key={idx} className="whitespace-nowrap px-2.5 py-2 font-medium">
                    <label
                      data-testid={`reader-csv-col-${idx}`}
                      className={`relative inline-flex cursor-pointer items-center gap-2 ${checked ? "text-[var(--fg)]" : "text-[var(--fg)]"}`}
                    >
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
          <tbody className="divide-y divide-[var(--line)]">
            {rows.slice(0, 24).map((row, rowIdx) => (
              <tr key={rowIdx}>
                {headers.map((_, colIdx) => {
                  const checked = included.has(colIdx);
                  return (
                    <td
                      key={colIdx}
                      data-excluded={!checked}
                      className={`whitespace-nowrap px-2.5 py-1.5 ${checked ? "text-[var(--fg)]" : "text-[var(--fg)] line-through"}`}
                    >
                      {row[colIdx] ?? ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TextInspector({
  source,
  excerpts,
  highlightedExcerptId,
  onToggleExcerpt,
  onUpdateExcerptText,
  lang,
}: SourceReaderContentProps) {
  const sourceExcerpts = excerpts.filter((e) => e.sourceId === source.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  return (
    <div className="space-y-3">
      {source.author || source.timestamp ? (
        <p className="text-[12px] text-[var(--fg-muted)]">
          {[source.author, source.timestamp].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      {sourceExcerpts.length > 0 ? (
        <div className="space-y-2">
          {sourceExcerpts.map((ex) => {
            const isHighlighted = ex.id === highlightedExcerptId;
            const isEditing = editingId === ex.id;
            return (
              <div
                key={ex.id}
                data-testid={`reader-excerpt-${ex.id}`}
                data-highlighted={isHighlighted}
                className={`fc-reader-excerpt ${isHighlighted ? "fc-reader-excerpt-hi" : ""}`}
              >
                <div className="flex items-start gap-2.5">
                  <label className="relative mt-0.5 flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={ex.selected}
                      aria-label={lang === "fr" ? `Inclure : ${ex.label}` : `Include: ${ex.label}`}
                      onChange={(e) => onToggleExcerpt?.(ex.id, e.target.checked)}
                      className="fc-checkbox-input"
                    />
                    <span className="fc-checkbox-box" data-checked={ex.selected} aria-hidden="true">
                      {ex.selected ? <Check size={11} strokeWidth={2.5} /> : null}
                    </span>
                  </label>
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea aria-label={lang === "fr" ? "Texte de l’extrait" : "Excerpt text"} rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} className="fc-textarea" />
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => setEditingId(null)} className="fc-btn-text">{lang === "fr" ? "Annuler" : "Cancel"}</button>
                          <button
                            type="button"
                            onClick={() => { onUpdateExcerptText?.(ex.id, draft.trim()); setEditingId(null); }}
                            className="fc-btn-primary"
                          >
                            OK
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { if (!onUpdateExcerptText) return; setEditingId(ex.id); setDraft(ex.text); }}
                        className={`block w-full text-left text-[13px] leading-relaxed ${ex.selected ? "text-[var(--fg)]" : "text-[var(--fg)]"}`}
                      >
                        {ex.text}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[14px] bg-[var(--surface-alt)] p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--fg)]">
          {source.rawText ?? ""}
        </div>
      )}
    </div>
  );
}
