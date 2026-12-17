import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { FileCode2, FileSpreadsheet, FileText, Folder, Image as ImageIcon, Link2, RotateCcw, Trash2, X } from "lucide-react";
import type { DesktopFileNode } from "./desktopTypes";
import "@/styles/windowsTrash.css";

export interface WindowsTrashAppProps {
  nodes: readonly DesktopFileNode[];
  lang: "fr" | "en";
  onRestore: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onEmpty: () => void;
}

const LEAVE_MS = 180;

function glyphFor(node: DesktopFileNode) {
  if (node.kind === "folder") return Folder;
  switch (node.ext) {
    case "png": return ImageIcon;
    case "url": return Link2;
    case "csv": return FileSpreadsheet;
    case "html": return FileCode2;
    default: return FileText;
  }
}

export function WindowsTrashApp({ nodes, lang, onRestore, onDeleteForever, onEmpty }: WindowsTrashAppProps) {
  const fr = lang === "fr";
  const items = useMemo(() => nodes.filter((node) => node.parentId === "trash"), [nodes]);
  const [leaving, setLeaving] = useState<readonly DesktopFileNode[]>([]);
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const map = timers.current;
    return () => { map.forEach((timer) => window.clearTimeout(timer)); map.clear(); };
  }, []);

  const leavingIds = useMemo(() => new Set(leaving.map((node) => node.id)), [leaving]);
  const rows = useMemo(() => [
    ...items.filter((node) => !leavingIds.has(node.id)).map((node) => ({ node, ghost: false })),
    ...leaving.map((node) => ({ node, ghost: true })),
  ], [items, leaving, leavingIds]);

  const leave = (gone: readonly DesktopFileNode[], run: () => void) => {
    if (gone.length === 0) return;
    const goneIds = new Set(gone.map((node) => node.id));
    setLeaving((current) => [...current.filter((node) => !goneIds.has(node.id)), ...gone]);
    run();
    for (const node of gone) {
      const previous = timers.current.get(node.id);
      if (previous !== undefined) window.clearTimeout(previous);
      const timer = window.setTimeout(() => {
        timers.current.delete(node.id);
        setLeaving((current) => current.filter((item) => item.id !== node.id));
      }, LEAVE_MS);
      timers.current.set(node.id, timer);
    }
  };

  const count = items.length;
  const countLabel = count === 0
    ? (fr ? "Vide" : "Empty")
    : count === 1 ? (fr ? "1 élément" : "1 item") : fr ? `${count} éléments` : `${count} items`;
  const isEmpty = count === 0 && rows.length === 0;

  return (
    <div className="wd-tr-shell">
      <header className="wd-tr-top">
        <span className="wd-tr-count" role="status">{countLabel}</span>
        <button type="button" className="wd-tr-empty-btn" disabled={count === 0} onClick={() => leave(items, onEmpty)}>
          <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
          <span>{fr ? "Vider la corbeille" : "Empty Recycle Bin"}</span>
        </button>
      </header>

      {isEmpty ? (
        <div className="wd-tr-empty">
          <span className="wd-tr-halo" aria-hidden="true"><Trash2 size={27} strokeWidth={1.55} /></span>
          <h3>{fr ? "La corbeille est vide" : "Recycle Bin is empty"}</h3>
          <p>{fr ? "Les fichiers supprimés ou glissés ici apparaissent dans cet espace." : "Deleted files or files dropped here appear in this space."}</p>
        </div>
      ) : (
        <ul className="wd-tr-list" aria-label={fr ? "Éléments dans la corbeille" : "Items in the Recycle Bin"}>
          {rows.map(({ node, ghost }, index) => {
            const Icon = glyphFor(node);
            return (
              <li key={node.id} className="wd-tr-row" data-leaving={ghost ? "true" : "false"} style={{ "--i": Math.min(index, 8) } as CSSProperties}>
                <span className="wd-tr-glyph" data-kind={node.kind} data-ext={node.ext ?? "txt"} aria-hidden="true">
                  <Icon size={17} strokeWidth={1.75} />
                </span>
                <span className="wd-tr-copy">
                  <strong className="wd-tr-name" title={node.name}>{node.name}</strong>
                  <span className="wd-tr-date">{node.modified}</span>
                </span>
                <span className="wd-tr-actions" inert={ghost || undefined}>
                  <button type="button" className="wd-tr-act" disabled={ghost} onClick={() => leave([node], () => onRestore(node.id))}
                    aria-label={fr ? `Restaurer ${node.name}` : `Restore ${node.name}`} title={fr ? "Restaurer" : "Restore"}>
                    <RotateCcw size={14} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                  <button type="button" className="wd-tr-act wd-tr-act-danger" disabled={ghost} onClick={() => leave([node], () => onDeleteForever(node.id))}
                    aria-label={fr ? `Supprimer définitivement ${node.name}` : `Delete ${node.name} forever`} title={fr ? "Supprimer" : "Delete"}>
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
