import type { JSX } from "react";
import { ArrowRight, Check, Globe, Lock, X } from "lucide-react";
import type { DesktopFileNode } from "./desktopTypes";
import { parseCsv, parseMarkdown, parsePdf, PngArtwork, urlPreviewParts } from "./ExplorerCardThumb";
import { DailyNotesSheet } from "./DailyNotesSheet";
import { isPrivateFileName } from "./explorerLink";

export interface ExplorerPreviewPaneProps {
  node: DesktopFileNode;
  lang: "fr" | "en";
  open?: boolean;
  onClose: () => void;
  onOpenUrl: (url: string, title?: string) => void;
  onUpdateContent?: (id: string, text: string) => void;
}

function MarkdownView({ node, fr }: { node: DesktopFileNode; fr: boolean }): JSX.Element {
  const blocks = parseMarkdown(node.content ?? "");
  if (blocks.length === 0) return <p className="wd-ex-pv-empty">{fr ? "Document vide" : "Empty document"}</p>;
  return (
    <article className="wd-ex-md">
      {blocks.map((block, index) => {
        if (block.kind === "h1") return <h1 key={index}>{block.text}</h1>;
        if (block.kind === "h2") return <h2 key={index}>{block.text}</h2>;
        if (block.kind === "rule") return <hr key={index} />;
        if (block.kind === "task") return <div key={index} className="wd-ex-md-task" data-done={block.done}><span className="wd-ex-md-check">{block.done && <Check size={11} strokeWidth={3} aria-hidden="true" />}</span><span>{block.text}</span></div>;
        if (block.kind === "bullet") return <div key={index} className="wd-ex-md-bullet">{block.text}</div>;
        return <p key={index}>{block.text}</p>;
      })}
    </article>
  );
}

function CsvView({ node, fr }: { node: DesktopFileNode; fr: boolean }): JSX.Element {
  const table = parseCsv(node.content ?? "");
  if (table.headers.length === 0) return <p className="wd-ex-pv-empty">{fr ? "Tableau vide" : "Empty table"}</p>;
  const isNum = (value: string): boolean => /^[+-]?[\d\s.,\u00a0]+(?:€|%)?$/.test(value.trim());
  const numeric = table.headers.map((_, col) => table.rows.some((row) => Boolean(row[col])) && table.rows.every((row) => !row[col] || isNum(row[col] ?? "")));
  return (
    <div className="wd-ex-table-wrap">
      <table className="wd-ex-table">
        <thead><tr>{table.headers.map((cell, col) => <th key={col} className={numeric[col] ? "is-num" : undefined}>{cell}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{table.headers.map((_, col) => <td key={col} className={numeric[col] ? "is-num" : undefined}>{row[col] ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function PdfView({ node }: { node: DesktopFileNode }): JSX.Element {
  const doc = parsePdf(node.content);
  return (
    <article className="wd-ex-pdf-sheet">
      <header className="wd-ex-pdf-head"><span>TRAIT</span><span>PDF</span></header>
      <h3>{doc.title}</h3>
      {doc.subtitle && <p className="wd-ex-pdf-sub">{doc.subtitle}</p>}
      {doc.sections.map((section, index) => (
        <section key={index} className="wd-ex-pdf-sec">
          {section.heading && <h4>{section.heading}</h4>}
          {section.lines.map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
        </section>
      ))}
      <footer className="wd-ex-pdf-foot"><span>TRAIT · Windows 11</span><span>1 / 4</span></footer>
    </article>
  );
}

function TextView({ node, fr, onUpdate }: { node: DesktopFileNode; fr: boolean; onUpdate?: (id: string, text: string) => void }): JSX.Element {
  return (
    <div className="wd-ex-txt-sheet">
      <textarea key={node.id} className="wd-ex-txt-edit" defaultValue={node.content ?? ""} spellCheck={false} aria-label={fr ? "Contenu du fichier" : "File content"} placeholder={fr ? "Écrire ici..." : "Write here..."} onBlur={(event) => onUpdate?.(node.id, event.currentTarget.value)} />
    </div>
  );
}

function UrlView({ node, fr, onOpenUrl }: { node: DesktopFileNode; fr: boolean; onOpenUrl: (url: string, title?: string) => void }): JSX.Element {
  const { host, title } = urlPreviewParts(node.url, node.name);
  return (
    <div className="wd-ex-url-card">
      <span className="wd-ex-url-ico"><Globe size={24} strokeWidth={1.6} aria-hidden="true" /></span>
      <strong>{title}</strong>
      <span>{host}</span>
      <button type="button" className="wd-ex-open" onClick={() => onOpenUrl(node.url ?? "", node.name)}>{fr ? "Ouvrir dans Chrome" : "Open in Chrome"}<ArrowRight size={13} aria-hidden="true" /></button>
    </div>
  );
}

export function ExplorerPreviewPane({ node, lang, open = true, onClose, onOpenUrl, onUpdateContent }: ExplorerPreviewPaneProps): JSX.Element {
  const fr = lang === "fr";
  const ext = node.ext ?? "txt";
  const isPrivate = isPrivateFileName(node.name);
  return (
    <aside
      className="wd-ex-preview"
      data-testid="explorer-preview-pane"
      data-open={open ? "true" : "false"}
      data-ext={ext}
      data-private={isPrivate ? "" : undefined}
      aria-label={fr ? "Prévisualisation" : "Preview"}
    >
      <header className="wd-ex-pv-head">
        <span className="wd-ex-pv-name" title={isPrivate ? undefined : node.name}>{isPrivate ? (fr ? "Fichier privé" : "Private file") : node.name}</span>
        <button type="button" className="wd-ex-pv-close" onClick={onClose} aria-label={fr ? "Fermer la prévisualisation" : "Close preview"}><X size={14} aria-hidden="true" /></button>
      </header>
      <div className="wd-ex-pv-canvas">
        <div className="wd-ex-pv-content" data-ext={ext} key={node.id}>
          {isPrivate ? (
            <div className="wd-ex-pv-empty" data-private="" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <Lock size={20} strokeWidth={1.7} aria-hidden="true" />
              <span>{fr ? "Aperçu masqué" : "Preview hidden"}</span>
            </div>
          ) : node.id === "doc-daily-notes" ? <DailyNotesSheet lang={lang} />
            : ext === "html" ? <iframe className="wd-ex-pv-frame" title={node.name} sandbox="allow-scripts" srcDoc={node.content ?? ""} />
            : ext === "png" ? <div className="wd-ex-pv-art"><PngArtwork node={node} /></div>
            : ext === "md" ? <MarkdownView node={node} fr={fr} />
            : ext === "csv" ? <CsvView node={node} fr={fr} />
            : ext === "pdf" ? <PdfView node={node} />
            : ext === "url" ? <UrlView node={node} fr={fr} onOpenUrl={onOpenUrl} />
            : <TextView node={node} fr={fr} onUpdate={onUpdateContent} />}
        </div>
      </div>
    </aside>
  );
}
