/**
 * The bot's PC. Boots by burning the Forma screen away (the whole desktop is
 * already there under the fire), then runs a live wallpaper, real window
 * physics, a taskbar, a Start menu and a desktop menu.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { LogOut, Moon, Sun, Wallpaper } from "lucide-react";
import type { DesktopAppId, DesktopFileNode } from "./desktopTypes";
import { ChromeLogoIcon, WinExplorerIcon, WinTrashIcon } from "./WinIcons";
import { WindowsWallpaper } from "./WindowsWallpaper";
import { WindowsWindow } from "./WindowsWindow";
import { WindowsTaskbar } from "./WindowsTaskbar";
import { ChromeTabStrip, useChromeController, WindowsChromeApp } from "./WindowsChromeApp";
import { ExplorerTabStrip, useExplorerController, WindowsExplorerApp } from "./WindowsExplorerApp";
import { WindowsTrashApp } from "./WindowsTrashApp";
import { DesktopIcons } from "./DesktopIcons";
import { buildDesktopIcons, handleDesktopStageDrop, hasDesktopStageDrag, sendDesktopFileToAvatar } from "./desktopStageIcons";
import { DesktopContextMenu, type DesktopMenuItem } from "./DesktopContextMenu";
import { useDesktopWindows } from "./useDesktopWindows";
import { currentTopWindowZ } from "./desktopLayout";
import { DesktopCompanion, type DesktopPromptLaunch } from "./DesktopCompanion";
import { DesktopOpenUiOverlay, type DesktopOpenUiTask, type DesktopOverlayBounds } from "./DesktopOpenUiOverlay";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { useDesktopCreationsListeners } from "./creationsBridge";
import type { SavedCreation } from "@/storage/savedCreations";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { SAVE_NOTE_EVENT, type SavedNotePayload } from "./savedNotes";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import { useBootPhase } from "./useBootPhase";
import { useMarquee } from "./useMarquee";
import { lookAt, WALL_LOOKS } from "./fx/palettes";
import { desktopHost } from "./fx/burnDirector";
import { useDesktopTerminal } from "./terminal/DesktopTerminal";
import { LinkLayer } from "./link/LinkLayer";
import { LINK_DRAW_EVENT, type LinkDrawDetail } from "./link/useReperes";
import "@/styles/windowsDesktop.css"; import "@/styles/windowsFrame.css";
import "@/styles/windowsTaskbar.css"; import "@/styles/windowsBoot.css";

export interface WindowsDesktopStageProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onExit: () => void;
  initialPrompt?: DesktopPromptLaunch | null;
  onClearInitialPrompt?: () => void;
  initialCreation?: SavedCreation | null;
  onClearInitialCreation?: () => void;
  skipBurn?: boolean;
  onReadyChange?: (ready: boolean) => void;
  onAvatarMountedChange?: (mounted: boolean) => void;
  sourceSlot?: HomeSourceProps;
}

const LOOK_KEY = "forma-desktop-look";
const NONE: ReadonlySet<string> = new Set();
const CHROME_ZONES = ".wd-icon, .wd-win, .ft-win, .rp-card, .rp-dock, .rp-pin, .wd-taskbar, .wd-start, .wd-start-scrim, .wd-menu, .forma-toast-anchor, .sf-modal-panel, .outil-ctx-menu";

function readLook(): number {
  try {
    const v = Number(window.localStorage.getItem(LOOK_KEY));
    return Number.isInteger(v) && v >= 0 ? v % WALL_LOOKS.length : 0;
  } catch {
    return 0;
  }
}

export function WindowsDesktopStage({ lang, theme, onToggleTheme, onExit, initialPrompt = null, onClearInitialPrompt, initialCreation = null, onClearInitialCreation, skipBurn = false, onReadyChange, onAvatarMountedChange, sourceSlot }: WindowsDesktopStageProps) {
  const fr = lang === "fr";
  const stageRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<(() => void) | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [look, setLook] = useState(readLook);
  const [draggingWin, setDraggingWin] = useState(false);
  const [openUiTask, setOpenUiTask] = useState<DesktopOpenUiTask | null>(null);
  useEffect(() => { const onLinkDraw = (e: Event) => { const d = (e as CustomEvent<LinkDrawDetail>).detail;
    if (d?.brief) setOpenUiTask({ id: Date.now(), prompt: d.brief, extraContext: d.context, mode: "auto" }); };
    window.addEventListener(LINK_DRAW_EVENT, onLinkDraw); return () => window.removeEventListener(LINK_DRAW_EVENT, onLinkDraw); }, []);
  const [openUiPhase, setOpenUiPhase] = useState<"idle" | "think" | "work" | "done" | "error">("idle");
  const [overlayBounds, setOverlayBounds] = useState<DesktopOverlayBounds | null>(null);
  const [toast, setToast] = useState<FormaToastData | null>(null);
  const { phase, leave, notePointer } = useBootPhase(stageRef, onExit, initialPrompt?.origin ?? null, skipBurn);
  useDesktopCreationsListeners({ fr, onOpenCreation: (c) => setOpenUiTask({ id: Date.now(), prompt: c.title, savedCreation: c }), onToast: setToast });
  useEffect(() => { if (!initialCreation || phase !== "ready") return; setOpenUiTask({ id: Date.now(), prompt: initialCreation.title, savedCreation: initialCreation }); onClearInitialCreation?.(); }, [initialCreation, phase, onClearInitialCreation]);
  useEffect(() => {
    // Once the desktop covers everything, Forma's own loops can rest. No CSS keys
    // off this flag on purpose: a document-wide selector would restyle all of Forma.
    const root = document.documentElement;
    const isReady = phase === "ready";
    if (isReady) root.setAttribute("data-forma-desktop", "on");
    else root.removeAttribute("data-forma-desktop");
    onReadyChange?.(isReady);
    return () => {
      root.removeAttribute("data-forma-desktop");
      onReadyChange?.(false);
    };
  }, [phase, onReadyChange]);
  const onActivate = useCallback(() => {
    setStartOpen(false);
    setSelected(NONE);
    setMenuAt(null);
  }, []);
  const wm = useDesktopWindows(fr, onActivate);
  const { open: openApp, close: closeApp } = wm;
  const closeChromeWindow = useCallback(() => closeApp("chrome"), [closeApp]);
  const closeExplorerWindow = useCallback(() => closeApp("explorer"), [closeApp]);
  const chrome = useChromeController(lang, closeChromeWindow);
  const explorer = useExplorerController(lang, "home", closeExplorerWindow);
  const marquee = useMarquee(useCallback((ids: string[]) => setSelected(new Set(ids)), []));

  const openExplorerFolder = useCallback((folderId: string, from?: DOMRect) => {
    explorer.navigateTo(folderId, "in");
    openApp("explorer", from);
  }, [explorer, openApp]);

  const openChromeUrl = useCallback((url: string, title?: string) => {
    chrome.openUrl(url, title);
    openApp("chrome");
  }, [chrome, openApp]);

  useEffect(() => {
    const onSearch = (event: Event) => {
      const q = (event as CustomEvent<{ query?: string }>).detail?.query?.trim();
      if (!q) return;
      chrome.navigateActive(q);
      openApp("chrome");
    };
    const onSaveNote = (event: Event) => {
      const payload = (event as CustomEvent<SavedNotePayload>).detail;
      if (!payload?.content) return;
      explorer.saveNoteToDownloads(payload);
      setToast({
        id: Date.now(),
        message: fr ? `« ${payload.title} » enregistré` : `“${payload.title}” saved`,
        durationMs: 4200,
      });
    };
    window.addEventListener("forma:chrome-search", onSearch);
    window.addEventListener(SAVE_NOTE_EVENT, onSaveNote);
    return () => {
      window.removeEventListener("forma:chrome-search", onSearch);
      window.removeEventListener(SAVE_NOTE_EVENT, onSaveNote);
    };
  }, [chrome, explorer, fr, openApp]);

  const nextLook = useCallback(() => {
    setLook((cur) => {
      const next = (cur + 1) % WALL_LOOKS.length;
      try { window.localStorage.setItem(LOOK_KEY, String(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);

  const closeMenu = useCallback(() => setMenuAt(null), []);

  const exitDesktop = useCallback(() => {
    setStartOpen(false);
    setMenuAt(null);
    leave();
  }, [leave]);

  const openDesktopFile = useCallback((node: DesktopFileNode, from?: DOMRect) => {
    explorer.navigateTo("desktop", "in");
    explorer.selectNode(node.id);
    explorer.setPreviewOpen(true);
    openApp("explorer", from);
  }, [explorer, openApp]);

  const terminal = useDesktopTerminal({ lang, topZ: () => Math.max(...Object.values(wm.windows).map((w) => w.zIndex), currentTopWindowZ()) });
  const icons = useMemo(
    () => [...buildDesktopIcons(explorer.nodes, fr, openExplorerFolder, openApp, openChromeUrl, openDesktopFile), terminal.icon],
    [explorer.nodes, fr, openExplorerFolder, openApp, openChromeUrl, openDesktopFile, terminal.icon],
  );

  const menu = useMemo<DesktopMenuItem[]>(() => [
    { key: "look", label: fr ? "Fond d'écran suivant" : "Next wallpaper", icon: <Wallpaper size={15} strokeWidth={1.8} />, run: nextLook },
    { key: "theme", label: theme === "dark" ? (fr ? "Mode clair" : "Light mode") : fr ? "Mode sombre" : "Dark mode", icon: theme === "dark" ? <Sun size={15} strokeWidth={1.8} /> : <Moon size={15} strokeWidth={1.8} />, run: onToggleTheme },
    { key: "exit", label: fr ? "Quitter le bureau" : "Exit desktop", icon: <LogOut size={15} strokeWidth={1.8} />, run: exitDesktop, separated: true },
  ], [fr, theme, nextLook, onToggleTheme, exitDesktop]);

  const current = lookAt(look);
  const stageStyle = useMemo(() => ({ position: "fixed", inset: 0, zIndex: 60, "--wd-tint": current.tint[theme], "--wd-accent": current.accent[theme] }) as CSSProperties, [current, theme]);

  const handleCloseOpenUi = useCallback(() => { setOpenUiTask(null); setOpenUiPhase("idle"); }, []);
  const handleChunkOpenUi = useCallback(() => { pulseRef.current?.(); }, []);
  const handleRunOpenUi = useCallback((text: string, extraContext?: string, mode?: "auto" | "notebook" | "rich", targetToolId?: DrawableToolId) => setOpenUiTask({ id: Date.now(), prompt: text, extraContext, mode, targetToolId }), []);
  const handleChromeSearch = useCallback((q: string) => { chrome.navigateActive(q); openApp("chrome"); }, [chrome, openApp]);
  const handleOpenExplorer = useCallback(() => openExplorerFolder("home"), [openExplorerFolder]);

  const frame = (id: DesktopAppId) => ({
    win: wm.windows[id], active: wm.activeApp === id && !wm.windows[id].minimized, lang, customTitlebar: true,
    onFocus: () => wm.focus(id), onClose: () => wm.close(id), onMinimize: () => wm.minimize(id),
    onToggleMaximize: () => wm.toggleMaximize(id), onMove: (x: number, y: number) => wm.move(id, x, y),
    onResize: (w: number, h: number) => wm.resize(id, w, h), onDragStateChange: setDraggingWin,
  });

  // Rendered outside Forma's tree: mounting the desktop never restyles Forma.
  return createPortal(
    <>
    <div
      ref={stageRef}
      className="wd-stage"
      data-testid="windows-desktop-stage"
      data-phase={phase}
      data-instant-enter={skipBurn ? "true" : undefined}
      data-burning={phase !== "ready" ? "true" : undefined}
      data-exiting={phase === "leaving" ? "true" : "false"}
      style={stageStyle}
      onPointerDownCapture={(e) => notePointer(e.clientX, e.clientY)}
      onPointerDown={(e) => {
        if ((e.target as Element).closest(CHROME_ZONES)) return;
        setSelected(NONE);
        setStartOpen(false);
        marquee.handlers.onPointerDown(e);
      }}
      onPointerMove={marquee.handlers.onPointerMove}
      onPointerUp={marquee.handlers.onPointerUp}
      onPointerCancel={marquee.handlers.onPointerCancel}
      onContextMenu={(e) => {
        if ((e.target as Element).closest(".wd-win, .wd-taskbar, .wd-start, .wd-menu")) return;
        e.preventDefault();
        setStartOpen(false);
        setMenuAt({ x: e.clientX, y: e.clientY });
      }}
      onDragOver={(e) => {
        if ((e.target as Element).closest('.wd-win, .wd-taskbar, [data-testid="desktop-icon-trash"], [data-testid="desktop-companion-orb"]')) return;
        if (hasDesktopStageDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
      }}
      onDrop={(e) => handleDesktopStageDrop(e, explorer)}
    >
      <WindowsWallpaper theme={theme} look={look} paused={wm.anyMaximized} />
      <div ref={marquee.boxRef} className="wd-marquee" data-on="false" aria-hidden="true" />

      <DesktopIcons
        items={icons}
        selected={selected}
        label={fr ? "Icônes du bureau" : "Desktop icons"}
        onDropFileToTrash={(fileId) => explorer.deleteNodeById(fileId)}
        onDropFileToAvatar={(fileId) => sendDesktopFileToAvatar(explorer.nodes.find((n) => n.id === fileId), sourceSlot)}
        onSelect={(id, additive) => setSelected((cur) => {
          if (!additive) return new Set([id]);
          const next = new Set(cur);
          if (next.has(id)) next.delete(id); else next.add(id);
          return next;
        })}
      />

      <div className="wd-window-layer">
        {terminal.element}<LinkLayer lang={lang} enabled={phase === "ready"} />
        {wm.windows.explorer.open && (
          <WindowsWindow {...frame("explorer")} appIcon={<WinExplorerIcon size={16} />}
            titlebarContent={<ExplorerTabStrip controller={explorer} lang={lang} />}>
            <WindowsExplorerApp controller={explorer} lang={lang} onOpenUrl={openChromeUrl} />
          </WindowsWindow>
        )}
        {wm.windows.chrome.open && (
          <WindowsWindow {...frame("chrome")} appIcon={<ChromeLogoIcon size={16} />}
            titlebarContent={<ChromeTabStrip controller={chrome} lang={lang} />}>
            <WindowsChromeApp controller={chrome} lang={lang} draggingWindow={draggingWin} />
          </WindowsWindow>
        )}
        {wm.windows.trash.open && (
          <WindowsWindow {...frame("trash")} customTitlebar={false} appIcon={<WinTrashIcon size={16} />}>
            <WindowsTrashApp nodes={explorer.nodes} lang={lang} onRestore={explorer.restoreNode}
              onDeleteForever={explorer.deleteNodeById} onEmpty={explorer.emptyTrash} />
          </WindowsWindow>
        )}
      </div>

      <WindowsTaskbar
        lang={lang}
        windows={wm.windows}
        activeApp={wm.activeApp}
        startOpen={startOpen}
        onToggleStart={() => { setMenuAt(null); setStartOpen((v) => !v); }}
        onCloseStart={() => setStartOpen(false)}
        onTaskbarAppClick={wm.taskbarClick}
        onOpenApp={openApp}
        onExitDesktop={exitDesktop}
        onToggleTheme={onToggleTheme}
        theme={theme}
        autoHide={wm.anyMaximized}
      />

      <DesktopContextMenu at={menuAt} items={menu} label={fr ? "Menu du bureau" : "Desktop menu"} onClose={closeMenu} />
    </div>
    <FormaToast toast={toast} lang={lang} onDismiss={() => setToast(null)} />
    <DesktopOpenUiOverlay task={openUiTask} lang={lang} onClose={handleCloseOpenUi}
      onStatus={setOpenUiPhase} onChunk={handleChunkOpenUi} onOverlayBounds={setOverlayBounds} />
    <DesktopCompanion phase={phase} lang={lang} initialPrompt={initialPrompt} onConsumePrompt={onClearInitialPrompt} sourceSlot={sourceSlot}
      desktopNodes={explorer.nodes} openUiPhase={openUiPhase} pulseRef={pulseRef} avoidRect={overlayBounds}
      onMountedChange={onAvatarMountedChange} onRunOpenUiPrompt={handleRunOpenUi}
      onOpenChromeSearch={handleChromeSearch} onOpenExplorer={handleOpenExplorer} />
    </>,
    desktopHost(),
  );
}
