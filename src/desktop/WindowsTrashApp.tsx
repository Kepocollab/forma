import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as RDragEvent } from "react";
import { FileCode2, FileSpreadsheet, FileText, Folder, Image as ImageIcon, Link2, RotateCcw, Trash2, X } from "lucide-react";
import type { DesktopFileNode } from "./desktopTypes";
import { DESKTOP_FILE_MIME } from "./desktopTools";
import { isPrivateFileName } from "./explorerLink";
import { useLinkProvider } from "./link/linkProviders";
import "@/styles/windowsTrash.css";

export interface WindowsTrashAppProps {
  nodes: readonly DesktopFileNode[];
  lang: "fr" | "en";
  onRestore: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onEmpty: () => void;
  onDropFile?: (id: string) => void;
}

const LEAVE_MS = 180;
const MAX_LINK_ITEMS = 24;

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

export function WindowsTrashApp({ nodes, lang, onRestore, onDeleteForever, onEmpty, onDropFile }: WindowsTrashAppProps) {
  const fr = lang === "fr";
  const items = useMemo(() => nodes.filter((node) => node.parentId === "trash"), [nodes]);
  const [leaving, setLeaving] = useState<readonly DesktopFileNode[]>([]);
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const map = timers.current;
    return () => { map.forEach((timer) => window.clearTimeout(timer)); map.clear(); };
  }, []);

  // If an item is restored and re-deleted before LEAVE_MS finishes, drop its stale ghost cleanly.
  const itemIds = useMemo(() => new Set(items.map((node) => node.id)), [items]);
  useEffect(() => {
    const restoredBack = leaving.filter((node) => itemIds.has(node.id));
    if (restoredBack.length === 0) return;
    for (const node of restoredBack) {
      const t = timers.current.get(node.id);
      if (t !== undefined) { window.clearTimeout(t); timers.current.delete(node.id); }
    }
    setLeaving((cur) => cur.filter((node) => !itemIds.has(node.id)));
  }, [itemIds, leaving]);

  const linkText = useMemo(() => {
    const safe = items.filter((node) => node.kind === "folder" || !isPrivateFileName(node.name));
    const hidden = items.length - safe.length;
    const lines = [
      fr ? `Corbeille : ${items.length} élément(s)` : `Recycle Bin: ${items.length} item(s)`,
      ...safe.slice(0, MAX_LINK_ITEMS).map((node) => `${node.kind === "folder" ? (fr ? "[Dossier]" : "[Folder]") : `[${node.ext?.toUpperCase() ?? (fr ? "FICHIER" : "FILE")}]`} ${node.name} — ${node.modified}`),
    ];
    if (safe.length > MAX_LINK_ITEMS) lines.push(fr ? `… et ${safe.length - MAX_LINK_ITEMS} autre(s)` : `… and ${safe.length - MAX_LINK_ITEMS} more`);
    if (hidden > 0) lines.push(fr ? `${hidden} fichier(s) privé(s) masqué(s)` : `${hidden} private file(s) hidden`);
    return lines.join("\n");
  }, [items, fr]);
  useLinkProvider("trash", { place: fr ? "Corbeille" : "Recycle Bin", read: () => linkText });

  const ghostRows = useMemo(() => leaving.filter((node) => !itemIds.has(node.id)), [leaving, itemIds]);
  const rows = useMemo(() => [
    ...items.map((node) => ({ node, ghost: false })),
    ...ghostRows.map((node) => ({ node, ghost: true })),
  ], [items, ghostRows]);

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

  const onDragOver = (event: RDragEvent<HTMLDivElement>) => {
    if (!onDropFile || !Array.from(event.dataTransfer.types ?? []).includes(DESKTOP_FILE_MIME)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: RDragEvent<HTMLDivElement>) => {
    if (!onDropFile) return;
    const fileId = event.dataTransfer.getData(DESKTOP_FILE_MIME);
    if (!fileId) return;
    event.preventDefault();
    event.stopPropagation();
    onDropFile(fileId);
  };

  const count = items.length;
  // Use "0 élément"/"0 items" instead of "Vide" so a pin near it never mimics a cropped "Vider" button.
  const countLabel = count === 1
    ? (fr ? "1 élément" : "1 item")
    : fr ? `${count} élément${count > 1 ? "s" : ""}` : `${count} items`;
  const isEmpty = count === 0 && rows.length === 0;

  return (
    <div className="wd-tr-shell" onDragOver={onDragOver} onDrop={onDrop}>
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
            const priv = node.kind === "file" && isPrivateFileName(node.name);
            return (
              <li key={node.id} className="wd-tr-row" data-leaving={ghost ? "true" : "false"}
                aria-hidden={ghost || undefined} inert={ghost || undefined}
                data-private={priv ? "" : undefined} style={{ "--i": Math.min(index, 8) } as CSSProperties}>
                <span className="wd-tr-glyph" data-kind={node.kind} data-ext={node.ext ?? "txt"} aria-hidden="true">
                  <Icon size={17} strokeWidth={1.75} />
                </span>
                <span className="wd-tr-copy">
                  <strong className="wd-tr-name" title={node.name} data-private={priv ? "" : undefined}>{node.name}</strong>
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
