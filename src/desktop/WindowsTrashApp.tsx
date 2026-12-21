import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as RDragEvent } from "react";
import { FileCode2, FileSpreadsheet, FileText, Folder, Image as ImageIcon, Link2, RotateCcw, Trash2, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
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

interface LeavingEntry {
  node: DesktopFileNode;
  nextIds: readonly string[];
  index: number;
}

interface TrashRow {
  node: DesktopFileNode;
  ghost: boolean;
}

const LEAVE_MS = 220;
const MAX_LINK_ITEMS = 24;

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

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

function mergeTrashRows(items: readonly DesktopFileNode[], ghosts: readonly LeavingEntry[]): TrashRow[] {
  const merged: TrashRow[] = items.map((node) => ({ node, ghost: false }));
  for (const ghost of ghosts) {
    let insertAt = -1;
    for (const nextId of ghost.nextIds) {
      const idx = merged.findIndex((row) => row.node.id === nextId);
      if (idx !== -1) { insertAt = idx; break; }
    }
    if (insertAt === -1) insertAt = Math.min(ghost.index, merged.length);
    merged.splice(insertAt, 0, { node: ghost.node, ghost: true });
  }
  return merged;
}

export function WindowsTrashApp({ nodes, lang, onRestore, onDeleteForever, onEmpty, onDropFile }: WindowsTrashAppProps) {
  const fr = lang === "fr";
  const items = useMemo(() => nodes.filter((node) => node.parentId === "trash"), [nodes]);
  const [leaving, setLeaving] = useState<readonly LeavingEntry[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const timers = useRef(new Map<string, number>());
  const dragDepthRef = useRef(0);

  useEffect(() => {
    const map = timers.current;
    return () => { map.forEach((timer) => window.clearTimeout(timer)); map.clear(); };
  }, []);

  useEffect(() => {
    if (!dragOver) return;
    const resetDrag = () => { dragDepthRef.current = 0; setDragOver(false); };
    window.addEventListener("dragend", resetDrag, true);
    return () => window.removeEventListener("dragend", resetDrag, true);
  }, [dragOver]);

  // If an item is restored and re-deleted before LEAVE_MS finishes, drop its stale ghost cleanly.
  const itemIds = useMemo(() => new Set(items.map((node) => node.id)), [items]);
  useEffect(() => {
    const restoredBack = leaving.filter((entry) => itemIds.has(entry.node.id));
    if (restoredBack.length === 0) return;
    for (const entry of restoredBack) {
      const t = timers.current.get(entry.node.id);
      if (t !== undefined) { window.clearTimeout(t); timers.current.delete(entry.node.id); }
    }
    setLeaving((cur) => cur.filter((entry) => !itemIds.has(entry.node.id)));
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

  const activeGhosts = useMemo(() => leaving.filter((entry) => !itemIds.has(entry.node.id)), [leaving, itemIds]);
  const rows = useMemo(() => mergeTrashRows(items, activeGhosts), [items, activeGhosts]);

  const leave = (gone: readonly DesktopFileNode[], run: () => void) => {
    if (gone.length === 0) return;
    if (isReducedMotion()) { run(); return; }
    const goneIds = new Set(gone.map((node) => node.id));
    const snapshotIds = rows.map((row) => row.node.id);
    const entries: LeavingEntry[] = gone.map((node) => {
      const idx = snapshotIds.indexOf(node.id);
      const index = idx >= 0 ? idx : rows.length;
      const nextIds = idx >= 0 ? snapshotIds.slice(idx + 1) : [];
      return { node, nextIds, index };
    });
    setLeaving((current) => [...current.filter((entry) => !goneIds.has(entry.node.id)), ...entries]);
    run();
    for (const node of gone) {
      const previous = timers.current.get(node.id);
      if (previous !== undefined) window.clearTimeout(previous);
      const timer = window.setTimeout(() => {
        timers.current.delete(node.id);
        setLeaving((current) => current.filter((entry) => entry.node.id !== node.id));
      }, LEAVE_MS);
      timers.current.set(node.id, timer);
    }
  };

  const acceptsDrop = (event: RDragEvent<HTMLDivElement>): boolean =>
    Boolean(onDropFile) && Array.from(event.dataTransfer.types ?? []).includes(DESKTOP_FILE_MIME);

  const onDragEnter = (event: RDragEvent<HTMLDivElement>) => {
    if (!acceptsDrop(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    if (dragDepthRef.current === 1) setDragOver(true);
  };
  const onDragOver = (event: RDragEvent<HTMLDivElement>) => {
    if (!acceptsDrop(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (dragDepthRef.current === 0) dragDepthRef.current = 1;
    if (!dragOver) setDragOver(true);
  };
  const onDragLeave = () => {
    if (dragDepthRef.current <= 0) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };
  const onDrop = (event: RDragEvent<HTMLDivElement>) => {
    dragDepthRef.current = 0;
    setDragOver(false);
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
  const emptyPresent = usePanelPresence(isEmpty, 180);

  return (
    <div
      className="wd-tr-shell"
      data-drag-over={dragOver ? "true" : "false"}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="wd-tr-top">
        <span className="wd-tr-count" role="status"><LiquidValue text={countLabel} numericOnly /></span>
        <button type="button" className="wd-tr-empty-btn" disabled={count === 0} onClick={() => leave(items, onEmpty)}>
          <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
          <span>{fr ? "Vider la corbeille" : "Empty Recycle Bin"}</span>
        </button>
      </header>

      {emptyPresent && (
        <div className="wd-tr-empty" data-closing={!isEmpty ? "true" : undefined} aria-hidden={!isEmpty || undefined}>
          <span className="wd-tr-halo" aria-hidden="true"><Trash2 size={27} strokeWidth={1.55} /></span>
          <h3>{fr ? "La corbeille est vide" : "Recycle Bin is empty"}</h3>
        </div>
      )}
      {!isEmpty && (
        <ul className="wd-tr-list" aria-label={fr ? "Éléments dans la corbeille" : "Items in the Recycle Bin"}>
          {rows.map(({ node, ghost }, index) => {
            const Icon = glyphFor(node);
            const priv = node.kind === "file" && isPrivateFileName(node.name);
            return (
              <li
                key={node.id}
                className="wd-tr-item"
                data-leaving={ghost ? "true" : "false"}
                aria-hidden={ghost || undefined}
                inert={ghost || undefined}
                data-private={priv ? "" : undefined}
                style={{ "--i": Math.min(index, 8) } as CSSProperties}
              >
                <div className="wd-tr-item-clip">
                  <div className="wd-tr-row">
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
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
