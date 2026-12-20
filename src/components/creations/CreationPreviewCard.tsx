import { memo, useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import {
  GitBranch, Heart, Layers, LayoutGrid, Pencil, ShoppingBag, Timer, Trash2, TrendingUp, Wallet,
} from "lucide-react";
import { HomeOutilThumb } from "@/components/companion/HomeOutilThumb";
import { ALL_OUTIL_IDS, OUTIL_META, type OutilId } from "@/engine/outilsCatalog";
import { formatRelativeTime } from "@/storage/creationPreview";
import type { SavedCreation } from "@/storage/savedCreations";
import { inkCssVar } from "./SavedFolderIcon";

const OUTIL_SET: ReadonlySet<string> = new Set<string>(ALL_OUTIL_IDS);
type LineKind = "check" | "bullet" | "section" | "plain";

function classifyLine(raw: string): { kind: LineKind; checked: boolean; text: string } {
  const check = raw.match(/^\[(x| )\]\s*(.*)$/i);
  if (check) return { kind: "check", checked: (check[1] ?? "").toLowerCase() === "x", text: check[2] ?? "" };
  const bullet = raw.match(/^•\s*(.*)$/);
  if (bullet) return { kind: "bullet", checked: false, text: bullet[1] ?? "" };
  const trimmed = raw.trim();
  if (trimmed.length > 0 && trimmed === trimmed.toUpperCase() && /[A-ZÀ-Ý]/.test(trimmed))
    return { kind: "section", checked: false, text: trimmed };
  return { kind: "plain", checked: false, text: raw };
}

function MiniLine({ raw }: { raw: string }): JSX.Element {
  const l = classifyLine(raw);
  if (l.kind === "check") return <span className={`sf-nb-chk${l.checked ? " is-done" : ""}`}><i /><b>{l.text}</b></span>;
  if (l.kind === "bullet") return <span className="sf-nb-dot"><i /><b>{l.text}</b></span>;
  if (l.kind === "section") return <span className="sf-nb-sec">{l.text}</span>;
  return <span className="sf-nb-line">{l.text}</span>;
}

function NotebookMini({ item, lang }: { item: SavedCreation; lang: "fr" | "en" }): JSX.Element {
  const lines = item.preview.lines.slice(0, 5);
  const pages = item.preview.pageCount ?? 1;
  const isGrid = item.preview.paperStyle === "grid";
  const paperLabel = isGrid ? (lang === "fr" ? "Grille" : "Grid") : (lang === "fr" ? "Ligné" : "Lined");
  return (
    <div className="sf-nb">
      <div className="sf-nb-spine" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => <span key={i} />)}
      </div>
      <div className="sf-nb-paper" data-paper={isGrid ? "grid" : "lined"}>
        <div className="sf-nb-head">
          <span className="sf-nb-tag">{paperLabel}</span>
          {pages > 1 ? <span className="sf-nb-pages">{pages} p.</span> : null}
        </div>
        <div className="sf-nb-lines">
          {lines.length > 0
            ? lines.map((raw, i) => <MiniLine key={i} raw={raw} />)
            : Array.from({ length: 3 }, (_, i) => <span key={i} className="sf-nb-ghost" />)}
        </div>
      </div>
    </div>
  );
}

const FAMILY_ICON = { temps: Timer, argent: Wallet, maison: ShoppingBag, vivant: Heart } as const;
const KIND_ICON = { dev: GitBranch, workspace: Layers, monid: TrendingUp, rich: LayoutGrid } as const;

function SheetMini({ item, lang }: { item: SavedCreation; lang: "fr" | "en" }): JSX.Element {
  const isOutil = item.kind === "outil" && Boolean(item.toolId && OUTIL_SET.has(item.toolId));
  const bars = (item.preview.bars ?? []).slice(0, 5);
  const lines = item.preview.lines.slice(0, bars.length > 0 ? 3 : 5);
  const headline = item.preview.headline ?? (lines.length >= 2 ? String(item.preview.totalCount ?? item.preview.lines.length) : undefined);
  if (isOutil && !headline && lines.length === 0 && bars.length === 0) {
    return (
      <div className="sf-outil-fallback">
        <HomeOutilThumb toolId={item.toolId as OutilId} title={item.title} lang={lang} />
      </div>
    );
  }
  const Icon = isOutil
    ? FAMILY_ICON[OUTIL_META[item.toolId as OutilId].family]
    : KIND_ICON[item.kind === "dev" || item.kind === "workspace" || item.kind === "monid" ? item.kind : "rich"];
  const kindLabel = isOutil
    ? (lang === "fr" ? OUTIL_META[item.toolId as OutilId].titleFr : OUTIL_META[item.toolId as OutilId].titleEn)
    : item.kind === "dev" ? "Git" : item.kind === "workspace" ? "Workspace" : item.kind === "monid" ? "Monid" : (lang === "fr" ? "Vue" : "View");
  const showTag = kindLabel.toLowerCase() !== item.title.toLowerCase();
  return (
    <div className="sf-sheet-mini" style={{ "--sf-ink": inkCssVar(item.ink) } as CSSProperties}>
      <div className="sf-sheet-head">
        <span className="sf-sheet-glyph"><Icon size={13} strokeWidth={2} aria-hidden="true" />{showTag ? <span>{kindLabel}</span> : null}</span>
        {headline ? <span className="sf-sheet-headline">{headline}</span> : null}
      </div>
      {bars.length > 0 ? (
        <div className="sf-bars" aria-hidden="true">
          {bars.map((v, i) => <span key={i} className="sf-bar" style={{ height: `${Math.min(100, Math.max(10, v))}%` }} />)}
        </div>
      ) : null}
      <div className="sf-sheet-lines">
        {lines.length > 0
          ? lines.map((raw, i) => <MiniLine key={i} raw={raw} />)
          : Array.from({ length: 3 }, (_, i) => <span key={i} className="sf-nb-ghost" />)}
      </div>
    </div>
  );
}

type CardProps = {
  item: SavedCreation;
  lang: "fr" | "en";
  index: number;
  onOpen: (item: SavedCreation, rect: DOMRect) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  deleting?: boolean;
};

function buildCardSummary(item: SavedCreation): string {
  const headline = item.preview.headline?.trim() ?? "";
  const firstRaw = item.preview.lines[0]?.replace(/^\[[ x]\]\s*|^•\s*/i, "").trim() ?? "";
  const titleLow = item.title.trim().toLowerCase();
  const firstLine = firstRaw && firstRaw.toLowerCase() !== titleLow ? firstRaw : "";
  if (headline && firstLine) return `${headline} · ${firstLine}`;
  return headline || firstLine;
}

/** Visual miniature drawer row for a saved note, tool, or view — never a raw filename list. */
export const CreationPreviewCard = memo(function CreationPreviewCard({
  item, lang, index, onOpen, onRename, onDelete, deleting = false,
}: CardProps): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const summary = buildCardSummary(item);

  useEffect(() => {
    if (!editing || !inputRef.current) return;
    inputRef.current.focus();
    inputRef.current.select();
  }, [editing]);

  const startEdit = (): void => { setDraft(item.title); setEditing(true); };
  const commit = (): void => {
    const next = draft.trim();
    if (next.length > 0 && next !== item.title) onRename(item.id, next.slice(0, 60));
    setEditing(false);
  };

  const stage = (
    <div className="sf-stage" aria-hidden="true">
      {item.kind === "notebook" ? <NotebookMini item={item} lang={lang} /> : <SheetMini item={item} lang={lang} />}
    </div>
  );

  return (
    <article className="sf-card" data-layout="row" data-card-id={item.id} data-testid={`creation-card-${item.id}`}
      data-deleting={deleting ? "true" : undefined} aria-hidden={deleting || undefined}
      style={{ "--sf-delay": `${Math.min(index * 26, 208)}ms` } as CSSProperties}>
      {editing ? (
        <div className="sf-open-btn is-editing">
          {stage}
          <div className="sf-card-meta">
            <span className="sf-rename-wrap">
              <input ref={inputRef} className="sf-rename-input forma-field-flat" value={draft} maxLength={60}
                aria-label={lang === "fr" ? "Renommer la création" : "Rename creation"}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); commit(); }
                  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setDraft(item.title); setEditing(false); }
                }}
                onBlur={commit} />
            </span>
            {summary ? <span className="sf-card-summary" title={summary}>{summary}</span> : null}
            <span className="sf-card-time">{formatRelativeTime(item.updatedAt, lang)}</span>
          </div>
        </div>
      ) : (
        <button type="button" className="sf-open-btn" data-testid={`creation-card-open-${item.id}`} disabled={deleting}
          aria-label={lang === "fr" ? `Ouvrir ${item.title}` : `Open ${item.title}`}
          onClick={(e) => onOpen(item, e.currentTarget.getBoundingClientRect())}>
          {stage}
          <div className="sf-card-meta">
            <span className="sf-card-title" title={item.title}>{item.title}</span>
            {summary ? <span className="sf-card-summary" title={summary}>{summary}</span> : null}
            <span className="sf-card-time">{formatRelativeTime(item.updatedAt, lang)}</span>
          </div>
        </button>
      )}
      <div className="sf-card-actions">
        <button type="button" className="sf-icon-btn" data-testid={`creation-rename-${item.id}`} disabled={deleting}
          aria-label={lang === "fr" ? `Renommer ${item.title}` : `Rename ${item.title}`} onClick={startEdit}>
          <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button type="button" className="sf-icon-btn sf-icon-danger" data-testid={`creation-delete-${item.id}`} disabled={deleting}
          aria-label={lang === "fr" ? `Supprimer ${item.title}` : `Delete ${item.title}`} onClick={() => onDelete(item.id)}>
          <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
});
