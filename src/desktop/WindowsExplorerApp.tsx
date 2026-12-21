import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as RDragEvent, type JSX, type KeyboardEvent as RKeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, ClipboardPaste, Copy, Download, Eye, FileText, Folder, HardDrive, Home, Image, LayoutGrid, Link2, List, Monitor, PencilLine, Plus, Search, Trash2, X } from "lucide-react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { fileTypeLabel, getBreadcrumbs, getFolderChildren, getNodeById } from "./explorerFs";
import type { DesktopFileNode } from "./desktopTypes";
import { DESKTOP_FILE_MIME } from "./desktopTools";
import { ExplorerCardThumb } from "./ExplorerCardThumb";
import { ExplorerPreviewPane } from "./ExplorerPreviewPane";
import { ExplorerTabStrip } from "./ExplorerTabStrip";
import { buildExplorerLinkSummary, isPrivateFileName } from "./explorerLink";
import { useLinkProvider } from "./link/linkProviders";
import { useExplorerController, type ExplorerController, type ExplorerTab } from "./useExplorerController";
import "@/styles/windowsExplorer.css";

export { ExplorerTabStrip, useExplorerController, type ExplorerController, type ExplorerTab };

type NavEntry = { id: string; icon: typeof Home } | { id: string; icon: null };
const NAV: NavEntry[] = [{ id: "home", icon: Home }, { id: "desktop", icon: Monitor }, { id: "downloads", icon: Download }, { id: "documents", icon: FileText }, { id: "pictures", icon: Image }, { id: "sep", icon: null }, { id: "thispc", icon: HardDrive }];
const NAV_IDS = new Set(NAV.filter((entry) => entry.icon !== null).map((entry) => entry.id));

function FolderGlyph({ size = 48 }: { size?: number }): JSX.Element { return <svg className="wd-ex-fold" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M4 11a3 3 0 0 1 3-3h10.2l4.1 5H41a3 3 0 0 1 3 3v21a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z" fill="#E3A21B" /><path d="M4 17h40v20a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z" fill="#FFD04F" /><path d="M4 17h40v3.4H4Z" fill="#FFE6A0" /></svg>; }
function NodeGlyph({ node, size = 48 }: { node: DesktopFileNode; size?: number }): JSX.Element {
  if (node.id === "drive-c") return <span className="wd-ex-drive-glyph" style={{ width: size, height: size }}><HardDrive size={Math.round(size * 0.7)} /></span>;
  if (node.kind === "folder") return <FolderGlyph size={size} />;
  const Icon = node.ext === "url" ? Link2 : node.ext === "png" ? Image : FileText;
  return <span className="wd-ex-page" data-ext={node.ext ?? "txt"} style={{ width: size, height: size }}><Icon size={Math.round(size * 0.52)} strokeWidth={1.7} /></span>;
}
function DriveCard({ lang }: { lang: "fr" | "en" }): JSX.Element {
  const fr = lang === "fr";
  return <div className="wd-ex-drive"><span className="wd-ex-drive-ico"><HardDrive size={24} /></span><div className="wd-ex-drive-copy"><strong>{fr ? "Disque local (C:)" : "Local Disk (C:)"}</strong><span>{fr ? "Système · NTFS" : "System · NTFS"}</span></div><div className="wd-ex-meter" role="progressbar" aria-valuemin={0} aria-valuemax={476} aria-valuenow={334} aria-label={fr ? "142 Go libres sur 476 Go" : "142 GB free of 476 GB"}><span className="wd-ex-meter-fill" /></div><p>{fr ? "142 Go libres sur 476 Go" : "142 GB free of 476 GB"}</p></div>;
}
function RenameField({ initial, label, onCommit }: { initial: string; label: string; onCommit: (value: string) => void }): JSX.Element {
  return <input className="wd-ex-rename" defaultValue={initial} autoFocus aria-label={label} spellCheck={false} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onFocus={(event) => { const dot = initial.lastIndexOf("."); event.currentTarget.setSelectionRange(0, dot > 0 ? dot : initial.length); }} onBlur={(event) => onCommit(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.currentTarget.value = initial; event.currentTarget.blur(); } }} />;
}
function PreviewSwitch({ on, label, title, onToggle }: { on: boolean; label: string; title: string; onToggle: () => void }): JSX.Element {
  return <button type="button" className="wd-ex-switch" role="switch" aria-checked={on} data-testid="explorer-preview-toggle" data-active={on} onClick={onToggle} title={title}><Eye size={13} aria-hidden="true" /><span className="wd-ex-switch-label">{label}</span><span className="wd-ex-switch-track" aria-hidden="true"><span className="wd-ex-switch-thumb" /></span></button>;
}
function sectionFor(nodes: DesktopFileNode[], folderId: string): string {
  let node = getNodeById(nodes, folderId);
  for (let depth = 0; node && depth < 16; depth += 1, node = node.parentId ? getNodeById(nodes, node.parentId) : undefined) if (node.id === "trash" || NAV_IDS.has(node.id)) return node.id;
  return "home";
}

const PANE_EXIT_MS = 240;

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function WindowsExplorerApp({ controller, lang, onOpenUrl }: { controller: ExplorerController; lang: "fr" | "en"; onOpenUrl: (url: string, title?: string) => void }): JSX.Element {
  const fr = lang === "fr";
  const { currentFolderId, nodes, selectedId, search, viewMode, previewOpen, paneShown, setPaneShown } = controller;
  const linkSummary = useMemo(() => buildExplorerLinkSummary(nodes, currentFolderId, selectedId, lang, search), [nodes, currentFolderId, selectedId, lang, search]);
  useLinkProvider("explorer", { place: linkSummary.place, read: () => linkSummary.text });

  const items = useMemo(() => getFolderChildren(nodes, currentFolderId, search), [nodes, currentFolderId, search]);
  const visible = useMemo(() => items.filter((node) => node.id !== "drive-c" || Boolean(search.trim())), [items, search]);
  const folders = visible.filter((node) => node.kind === "folder"), files = visible.filter((node) => node.kind === "file");

  const [menuOpen, setMenuOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [paneMounted, setPaneMounted] = useState(false);
  const [cachedPreview, setCachedPreview] = useState<DesktopFileNode | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef(0);
  const prevItemRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevStageScopeRef = useRef("");
  const prevVisibleKeyRef = useRef("");
  const itemFlipAnimsRef = useRef<Animation[]>([]);
  const deleteByIdRef = useRef(controller.deleteNodeById); deleteByIdRef.current = controller.deleteNodeById;
  const pendingDeleteRef = useRef<{ id: string; timer: number } | null>(null);
  const popRoving = useRovingHighlight('[role="menuitem"]');
  const { clear: clearPopRoving } = popRoving;
  const segLens = useTravelLens(viewMode, String(previewOpen));

  const selected = selectedId ? getNodeById(nodes, selectedId) ?? null : null;
  const selectedVisible = selected && visible.some((node) => node.id === selected.id) ? selected : null;
  const previewNode = paneShown && selectedVisible?.kind === "file" ? selectedVisible : null;
  const paneOpen = paneShown && Boolean(previewNode);
  const paneRendered = paneOpen || paneMounted;
  const shownNode = paneOpen ? previewNode : (paneMounted ? cachedPreview : null);
  const crumbs = getBreadcrumbs(nodes, currentFolderId), section = sectionFor(nodes, currentFolderId);
  const grouped = currentFolderId === "home" && !search.trim() && viewMode === "icons" && !previewOpen;

  useEffect(() => { if (previewNode) setCachedPreview(previewNode); }, [previewNode]);
  useEffect(() => { setRenamingId(null); }, [currentFolderId, controller.activeTabId, controller.navSeq]);
  useEffect(() => { if (paneShown && selectedVisible?.kind !== "file") setPaneShown(false); }, [paneShown, selectedVisible, setPaneShown]);
  useEffect(() => {
    if (paneOpen) { setPaneMounted(true); return; }
    if (isReducedMotion()) { setPaneMounted(false); return; }
    const timer = window.setTimeout(() => setPaneMounted(false), PANE_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [paneOpen]);
  useEffect(() => { if (!menuOpen) clearPopRoving(); }, [menuOpen, clearPopRoving]);
  useEffect(() => () => {
    window.clearTimeout(copyTimerRef.current);
    for (const anim of itemFlipAnimsRef.current) anim.cancel();
    itemFlipAnimsRef.current = [];
    const pending = pendingDeleteRef.current;
    if (pending) { window.clearTimeout(pending.timer); pendingDeleteRef.current = null; deleteByIdRef.current(pending.id); }
  }, []);
  const stageScope = `${currentFolderId}:${controller.navSeq}:${viewMode}:${previewOpen}`;
  const visibleKey = visible.map((node) => node.id).join("|");
  useLayoutEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    for (const anim of itemFlipAnimsRef.current) anim.cancel();
    itemFlipAnimsRef.current = [];
    const sameScope = prevStageScopeRef.current === stageScope;
    const changed = prevVisibleKeyRef.current !== visibleKey;
    const reduced = isReducedMotion();
    const nextRects = new Map<string, DOMRect>();
    for (const el of host.querySelectorAll<HTMLElement>("[data-ex-node]")) {
      const id = el.dataset.exNode;
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      nextRects.set(id, rect);
      if (!sameScope || !changed || reduced || typeof el.animate !== "function") continue;
      const prev = prevItemRectsRef.current.get(id);
      if (!prev) continue;
      const dx = prev.left - rect.left;
      const dy = prev.top - rect.top;
      if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
        itemFlipAnimsRef.current.push(el.animate(
          [{ transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        ));
      }
    }
    prevItemRectsRef.current = nextRects;
    prevStageScopeRef.current = stageScope;
    prevVisibleKeyRef.current = visibleKey;
  }, [stageScope, visibleKey]);
  useEffect(() => { navRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "center" }); }, [section]);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: PointerEvent) => { if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenuOpen(false); };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [menuOpen]);

  const scheduleDelete = (id: string | null) => {
    if (!id) return;
    if (pendingDeleteRef.current) {
      window.clearTimeout(pendingDeleteRef.current.timer);
      const prevId = pendingDeleteRef.current.id;
      pendingDeleteRef.current = null;
      if (prevId !== id) deleteByIdRef.current(prevId);
    }
    if (isReducedMotion()) {
      deleteByIdRef.current(id);
      setDeletingId(null);
      return;
    }
    setDeletingId(id);
    const timer = window.setTimeout(() => { pendingDeleteRef.current = null; deleteByIdRef.current(id); setDeletingId(null); }, 170);
    pendingDeleteRef.current = { id, timer };
  };

  const openNode = (node: DesktopFileNode) => {
    if (node.kind === "folder") return controller.navigateTo(node.id, "in");
    if (node.ext === "url" && node.url) return onOpenUrl(node.url, node.name);
    controller.openPreviewNode(node.id);
  };
  const select = (id: string) => { controller.selectNode(id); setRenamingId(null); };
  const commitRename = (id: string, value: string) => { controller.renameNode(id, value); setRenamingId(null); };
  const handleCopy = () => {
    controller.copySelected();
    setCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
  };
  const varStyle = (index: number) => ({ "--i": Math.min(index, 6) } as CSSProperties);
  const tileProps = (node: DesktopFileNode) => ({
    "data-ex-node": node.id,
    "data-private": node.kind === "file" && isPrivateFileName(node.name) ? "" : undefined,
    onClick: () => select(node.id),
    onDoubleClick: () => openNode(node),
    onKeyDown: (event: RKeyboardEvent<HTMLButtonElement>) => { if (event.key === "Enter" && event.target === event.currentTarget) openNode(node); },
    ...(node.kind === "file" ? { draggable: true, onDragStart: (event: RDragEvent<HTMLButtonElement>) => { event.dataTransfer.setData(DESKTOP_FILE_MIME, node.id); event.dataTransfer.setData("text/plain", node.name); event.dataTransfer.effectAllowed = "copy"; } } : {}),
  });
  const navIndex = NAV.findIndex((entry) => entry.id === section), navOffset = NAV.slice(0, Math.max(0, navIndex)).reduce((sum, entry) => sum + (entry.icon === null ? 12 : 36), 0);
  const removable = Boolean(selected && selected.parentId && selected.parentId !== "thispc" && selected.id !== "trash");
  const copyable = Boolean(selectedId && selected?.parentId !== "thispc" && section !== "trash"), canPaste = controller.hasClipboard && section !== "trash";
  const tile = (node: DesktopFileNode, index: number) => (
    <button type="button" key={node.id} className="wd-ex-tile" data-selected={selectedId === node.id} data-deleting={deletingId === node.id} data-renaming={renamingId === node.id ? "true" : undefined} style={varStyle(index)} title={node.name} {...tileProps(node)}>
      <span className="wd-ex-tile-glyph"><NodeGlyph node={node} size={46} /></span>
      {renamingId === node.id ? <RenameField initial={node.name} label={fr ? "Renommer" : "Rename"} onCommit={(v) => commitRename(node.id, v)} /> : <span className="wd-ex-tile-name">{node.name}</span>}
    </button>
  );
  const card = (node: DesktopFileNode, index: number) => (
    <button type="button" key={node.id} className="wd-ex-card" data-selected={selectedId === node.id} data-deleting={deletingId === node.id} data-renaming={renamingId === node.id ? "true" : undefined} style={varStyle(index)} title={node.name} {...tileProps(node)}>
      <span className="wd-ex-card-thumb">{node.kind === "folder" ? <span className="wd-ex-card-folder"><FolderGlyph size={62} /></span> : <ExplorerCardThumb node={node} />}</span>
      {renamingId === node.id ? <RenameField initial={node.name} label={fr ? "Renommer" : "Rename"} onCommit={(v) => commitRename(node.id, v)} /> : <span className="wd-ex-card-name">{node.name}</span>}
    </button>
  );
  const row = (node: DesktopFileNode, index: number) => (
    <button type="button" key={node.id} className="wd-ex-drow" data-selected={selectedId === node.id} data-deleting={deletingId === node.id} data-renaming={renamingId === node.id ? "true" : undefined} style={varStyle(index)} title={node.name} {...tileProps(node)}>
      <span className="wd-ex-dname"><NodeGlyph node={node} size={17} />{renamingId === node.id ? <RenameField initial={node.name} label={fr ? "Renommer" : "Rename"} onCommit={(v) => commitRename(node.id, v)} /> : <span className="wd-ex-ellipsis">{node.name}</span>}</span>
      <span className="wd-ex-num">{node.modified}</span><span className="wd-ex-ellipsis wd-ex-dim">{fileTypeLabel(node, lang)}</span><span className="wd-ex-num">{node.sizeLabel ?? "—"}</span>
    </button>
  );

  return (
    <div className="wd-ex-shell"><div className="wd-ex-body">
      <div className="wd-ex-addr">
        <div className="wd-ex-navbtns">
          <button type="button" className="wd-ex-iconbtn" disabled={!controller.canBack} aria-label={fr ? "Précédent" : "Back"} title={fr ? "Précédent" : "Back"} onClick={controller.goBack}><ArrowLeft size={16} /></button>
          <button type="button" className="wd-ex-iconbtn" disabled={!controller.canForward} aria-label={fr ? "Suivant" : "Forward"} title={fr ? "Suivant" : "Forward"} onClick={controller.goForward}><ArrowRight size={16} /></button>
          <button type="button" className="wd-ex-iconbtn" disabled={!controller.canUp} aria-label={fr ? "Dossier parent" : "Up"} title={fr ? "Dossier parent" : "Up"} onClick={controller.goUp}><ArrowUp size={15} /></button>
        </div>
        <div className="wd-ex-crumbs">{crumbs.map((crumb, index) => <span className="wd-ex-crumb-wrap" key={crumb.id}>{index > 0 && <ChevronRight size={11} className="wd-ex-crumb-sep" aria-hidden="true" />}<button type="button" className="wd-ex-crumb" aria-current={index === crumbs.length - 1 ? "page" : undefined} onClick={() => controller.navigateTo(crumb.id, index === crumbs.length - 1 ? "in" : "back")}>{crumb.name}</button></span>)}</div>
        <label className="wd-ex-search"><Search size={13} aria-hidden="true" /><input className="forma-field-flat" value={search} onChange={(event) => controller.setSearch(event.currentTarget.value)} placeholder={fr ? "Rechercher..." : "Search..."} aria-label={fr ? "Rechercher dans ce dossier" : "Search this folder"} />{search && <button type="button" onClick={() => controller.setSearch("")} aria-label={fr ? "Effacer la recherche" : "Clear search"}><X size={11} aria-hidden="true" /></button>}</label>
      </div>
      <div className="wd-ex-cmd">
        <div className="wd-ex-new" ref={menuRef} onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.stopPropagation(); setMenuOpen(false); } }}>
          <button type="button" className="wd-ex-btn wd-ex-newbtn" disabled={section === "trash"} aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setMenuOpen((open) => !open)}><Plus size={15} /><span>{fr ? "Nouveau" : "New"}</span><ChevronDown size={11} className="wd-ex-chev" data-open={menuOpen} /></button>
          <div ref={popRoving.containerRef} className="wd-ex-pop" role="menu" data-open={menuOpen} inert={!menuOpen} onPointerMove={popRoving.onPointerMove} onPointerLeave={popRoving.onPointerLeave} onFocusCapture={popRoving.onFocusCapture} onBlurCapture={popRoving.onBlurCapture}>
            <RovingPill style={popRoving.pillStyle} className="wd-ex-pop-pill" />
            <button type="button" role="menuitem" onClick={() => { controller.createItem("folder"); setMenuOpen(false); }}><Folder size={15} />{fr ? "Dossier" : "Folder"}</button>
            <button type="button" role="menuitem" onClick={() => { controller.createItem("file", "txt"); setMenuOpen(false); }}><FileText size={15} />{fr ? "Document texte (.txt)" : "Text document (.txt)"}</button>
            <button type="button" role="menuitem" onClick={() => { controller.createItem("file", "md"); setMenuOpen(false); }}><FileText size={15} />{fr ? "Note Markdown (.md)" : "Markdown note (.md)"}</button>
          </div>
        </div>
        <div className="wd-ex-acts">
          <button type="button" className="wd-ex-btn wd-ex-iconact" disabled={!copyable} data-copied={copied ? "true" : undefined} onClick={handleCopy} aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy")} title={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy")}>
            <span className="forma-copy-icon" style={{ width: 14, height: 14 }} aria-hidden="true"><Copy size={14} className="forma-copy-glyph" /><Check size={14} strokeWidth={2.2} className="forma-check-glyph" /></span>
          </button>
          <button type="button" className="wd-ex-btn wd-ex-iconact" disabled={!canPaste} onClick={controller.pasteHere} aria-label={fr ? "Coller" : "Paste"} title={fr ? "Coller" : "Paste"}><ClipboardPaste size={14} /></button>
          <span className="wd-ex-cmd-sep" aria-hidden="true" />
          <button type="button" className="wd-ex-btn" disabled={!removable} onClick={() => setRenamingId(selectedId)} aria-label={fr ? "Renommer" : "Rename"} title={fr ? "Renommer" : "Rename"}><PencilLine size={14} /><span>{fr ? "Renommer" : "Rename"}</span></button>
          <button type="button" className="wd-ex-btn" disabled={!removable} onClick={() => scheduleDelete(selectedId)} aria-label={fr ? "Supprimer" : "Delete"} title={fr ? "Supprimer" : "Delete"}><Trash2 size={14} /><span>{fr ? "Supprimer" : "Delete"}</span></button>
        </div>
        <div className="wd-ex-cmd-right">
          <div ref={segLens.containerRef} className="wd-ex-seg forma-lens-group" data-lens={segLens.lensStyle ? "true" : "false"} role="group" aria-label={fr ? "Mode d'affichage" : "View mode"}>
            {segLens.lensStyle && <span aria-hidden="true" className="wd-ex-seg-lens forma-travel-lens" data-hidden={previewOpen ? "true" : "false"} style={segLens.lensStyle} />}
            <button ref={segLens.setItemRef("icons")} type="button" data-active={!previewOpen && viewMode === "icons"} aria-pressed={!previewOpen && viewMode === "icons"} aria-label={fr ? "Grandes icônes" : "Large icons"} title={fr ? "Grandes icônes" : "Large icons"} onClick={() => { controller.setViewMode("icons"); controller.setPreviewOpen(false); }}><LayoutGrid size={14} /></button>
            <button ref={segLens.setItemRef("details")} type="button" data-active={!previewOpen && viewMode === "details"} aria-pressed={!previewOpen && viewMode === "details"} aria-label={fr ? "Détails" : "Details"} title={fr ? "Détails" : "Details"} onClick={() => { controller.setViewMode("details"); controller.setPreviewOpen(false); }}><List size={14} /></button>
          </div>
          <PreviewSwitch on={previewOpen} label={fr ? "Prévisualisation" : "Preview"} title={fr ? "Afficher les aperçus réels des fichiers" : "Show real file previews"} onToggle={() => controller.setPreviewOpen(!previewOpen)} />
        </div>
      </div>
      <div className="wd-ex-workspace" data-preview={previewOpen ? "true" : "false"} data-pane={paneOpen ? "open" : "closed"}>
        <aside className="wd-ex-nav" ref={navRef} aria-label={fr ? "Volet de navigation" : "Navigation pane"}>
          {navIndex >= 0 && <span className="wd-ex-nav-pill" style={{ transform: `translate3d(0, ${18 + navOffset}px, 0)` }} aria-hidden="true" />}
          {NAV.map((entry) => entry.icon === null ? <span key="nav-sep" className="wd-ex-nav-sep" aria-hidden="true" /> : (() => { const Icon = entry.icon; return <button type="button" key={entry.id} className="wd-ex-nav-item" data-active={section === entry.id} aria-current={section === entry.id ? "page" : undefined} onClick={() => controller.navigateTo(entry.id, "in")}><Icon size={16} className={`wd-ex-nav-ico is-${entry.id}`} aria-hidden="true" /><span>{getNodeById(nodes, entry.id)?.name ?? entry.id}</span></button>; })())}
        </aside>
        <div className="wd-ex-main">
          <div ref={stageRef} className="wd-ex-stage" key={`${currentFolderId}:${controller.navSeq}`} data-dir={controller.navDirection}>
            {currentFolderId === "thispc" && !search.trim() && <DriveCard lang={lang} />}
            {previewOpen ? <div className="wd-ex-gallery">{folders.map(card)}{files.map((node, index) => card(node, folders.length + index))}</div>
              : grouped ? <>{folders.length > 0 && <><h4 className="wd-ex-group">{fr ? "Épinglé" : "Pinned"}</h4><div className="wd-ex-grid">{folders.map(tile)}</div></>}{files.length > 0 && <><h4 className="wd-ex-group">{fr ? "Récent" : "Recent"}</h4><div className="wd-ex-grid">{files.map(tile)}</div></>}</>
              : viewMode === "icons" ? <div className="wd-ex-grid">{visible.map(tile)}</div>
              : <div className="wd-ex-details"><div className="wd-ex-dhead"><span>{fr ? "Nom" : "Name"}</span><span>{fr ? "Modifié le" : "Date modified"}</span><span>{fr ? "Type" : "Type"}</span><span>{fr ? "Taille" : "Size"}</span></div>{visible.map(row)}</div>}
            {visible.length === 0 && <div className="wd-ex-empty"><Folder size={28} /><p>{search.trim() ? (fr ? "Aucun résultat pour cette recherche." : "No results for this search.") : (fr ? "Ce dossier est vide." : "This folder is empty.")}</p></div>}
          </div>
        </div>
        <div className="wd-ex-preview-slot" data-open={paneOpen ? "true" : "false"} aria-hidden={!paneOpen} inert={!paneOpen}>
          {paneRendered && shownNode && <ExplorerPreviewPane node={shownNode} lang={lang} open={paneOpen} onClose={() => setPaneShown(false)} onOpenUrl={onOpenUrl} onUpdateContent={controller.updateContent} />}
        </div>
      </div>
      <div className="wd-ex-status"><span><LiquidValue text={`${visible.length} ${fr ? (visible.length > 1 ? "éléments" : "élément") : (visible.length === 1 ? "item" : "items")}`} numericOnly /></span>{selected && <span className="wd-ex-status-sel">{fr ? "1 élément sélectionné" : "1 item selected"}</span>}</div>
    </div></div>
  );
}
