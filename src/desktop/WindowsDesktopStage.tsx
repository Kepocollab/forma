/**
 * The bot's PC. Boots by burning the Forma screen away (the whole desktop is
 * already there under the fire), then runs a live wallpaper, real window
 * physics, a taskbar, a Start menu and a desktop menu.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { LogOut, Moon, Sun, Wallpaper } from "lucide-react";
import type { DesktopAppId } from "./desktopTypes";
import { ChromeLogoIcon, WinExplorerIcon, WinTrashIcon } from "./WinIcons";
import { WindowsWallpaper } from "./WindowsWallpaper";
import { WindowsWindow } from "./WindowsWindow";
import { WindowsTaskbar } from "./WindowsTaskbar";
import { ChromeTabStrip, useChromeController, WindowsChromeApp } from "./WindowsChromeApp";
import { ExplorerTabStrip, useExplorerController, WindowsExplorerApp } from "./WindowsExplorerApp";
import { WindowsTrashApp } from "./WindowsTrashApp";
import { DesktopIcons } from "./DesktopIcons";
import { buildDesktopIcons, handleDesktopStageDrop, hasDesktopStageDrag, sendDesktopFileToAvatar, STAGE_DROP_BLOCKERS } from "./desktopStageIcons";
import { DesktopContextMenu, type DesktopMenuItem } from "./DesktopContextMenu";
import { useDesktopWindows } from "./useDesktopWindows";
import { computeOpenWindowRects, currentTopWindowZ, type DesktopAvoidBox } from "./desktopLayout";
import type { DesktopOpenUiMode } from "./companionAction";
import { DesktopCompanion, type DesktopPromptLaunch } from "./DesktopCompanion";
import { DesktopOpenUiOverlay, type DesktopOpenUiTask, type DesktopOverlayBounds } from "./DesktopOpenUiOverlay";
import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart, LiveErrorInfo } from "@/engine/types";
import type { SavedCreation } from "@/storage/savedCreations";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import { useBootPhase } from "./useBootPhase";
import { isInsideStageZone, STAGE_INTERACTIVE_ZONES, useMarquee } from "./useMarquee";
import { lookAt, WALL_LOOKS } from "./fx/palettes";
import { desktopHost } from "./fx/burnDirector";
import { useDesktopTerminal } from "./terminal/DesktopTerminal";
import { LinkLayer } from "./link/LinkLayer";
import { useDesktopStageEvents } from "./useDesktopStageEvents";
import "@/styles/windowsDesktop.css"; import "@/styles/windowsFrame.css";
import "@/styles/windowsTaskbar.css"; import "@/styles/windowsBoot.css";

export { STAGE_INTERACTIVE_ZONES };

export interface WindowsDesktopStageProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  offline?: boolean;
  onToggleTheme: () => void;
  onExit: () => void;
  initialPrompt?: DesktopPromptLaunch | null;
  onClearInitialPrompt?: () => void;
  initialCreation?: SavedCreation | null;
  onClearInitialCreation?: () => void;
  /** Incrementing D1 trigger: opens the everyday 4-in-1 document (`Carnet_Jour.html` / `Daily_Notes.html`) for empty-stage "Tracé" / "Link Trait". */
  fallbackDocSeq?: number;
  skipBurn?: boolean; entryOrigin?: { readonly x: number; readonly y: number } | null;
  onReadyChange?: (ready: boolean) => void;
  onAvatarMountedChange?: (mounted: boolean) => void;
  sourceSlot?: HomeSourceProps;
}

const LOOK_KEY = "forma-desktop-look";
const NONE: ReadonlySet<string> = new Set();

function readLook(): number {
  try { const v = Number(window.localStorage.getItem(LOOK_KEY)); return Number.isInteger(v) && v >= 0 ? v % WALL_LOOKS.length : 0; }
  catch { return 0; }
}

export function WindowsDesktopStage({
  lang, theme, offline = false, onToggleTheme, onExit, initialPrompt = null, onClearInitialPrompt,
  initialCreation = null, onClearInitialCreation, fallbackDocSeq = 0, skipBurn = false, entryOrigin = null,
  onReadyChange, onAvatarMountedChange, sourceSlot,
}: WindowsDesktopStageProps) {
  const fr = lang === "fr";
  const stageRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<(() => void) | null>(null);
  const activeSurfaceGetterRef = useRef<(() => string) | null>(null);
  const companionCancelRef = useRef<(() => void) | null>(null);
  const taskSeqRef = useRef(0);
  const nextTaskId = useCallback((): number => {
    taskSeqRef.current = (taskSeqRef.current + 1) % 1000;
    return Date.now() * 1000 + taskSeqRef.current;
  }, []);
  const [routingPrompt, setRoutingPrompt] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [look, setLook] = useState(readLook);
  const [draggingWin, setDraggingWin] = useState(false);
  const [openUiTask, setOpenUiTask] = useState<DesktopOpenUiTask | null>(null);
  const [openUiPhase, setOpenUiPhase] = useState<"idle" | "think" | "work" | "done" | "error">("idle");
  const [hasActiveSurface, setHasActiveSurface] = useState(false);
  const [overlayBounds, setOverlayBounds] = useState<DesktopOverlayBounds | null>(null);
  const [toast, setToast] = useState<FormaToastData | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => (
    typeof window === "undefined" ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight }
  ));
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const { phase, leave, notePointer } = useBootPhase(stageRef, onExit, initialPrompt?.origin ?? null, skipBurn);

  const onActivate = useCallback(() => { setStartOpen(false); setSelected(NONE); setMenuAt(null); }, []);
  const wm = useDesktopWindows(fr, onActivate);
  const { open: openApp, close: closeApp } = wm;
  const closeChromeWindow = useCallback(() => closeApp("chrome"), [closeApp]);
  const closeExplorerWindow = useCallback(() => closeApp("explorer"), [closeApp]);
  const chrome = useChromeController(lang, closeChromeWindow);
  const explorer = useExplorerController(lang, "home", closeExplorerWindow);
  const marquee = useMarquee(useCallback((ids: string[]) => setSelected(new Set(ids)), []));

  const { openExplorerFolder, openChromeUrl, openDesktopFile } = useDesktopStageEvents({
    lang, phase, initialCreation, onClearInitialCreation, onReadyChange,
    chrome, explorer, openApp, setOpenUiTask, setToast,
  });

  const handledFallbackSeqRef = useRef(0);
  const explorerNodesRef = useRef(explorer.nodes);
  explorerNodesRef.current = explorer.nodes;
  useEffect(() => {
    if (!fallbackDocSeq || fallbackDocSeq === handledFallbackSeqRef.current || phase !== "ready") return;
    handledFallbackSeqRef.current = fallbackDocSeq;
    const nodes = explorerNodesRef.current;
    const doc = nodes.find((n) => n.id === "doc-daily-notes" && n.parentId !== "trash")
      ?? nodes.find((n) => n.id === "doc-budget-csv" && n.parentId !== "trash")
      ?? nodes.find((n) => n.kind === "file" && n.parentId !== "trash" && Boolean(n.content));
    if (doc?.parentId) {
      explorer.navigateTo(doc.parentId, "in");
      explorer.openPreviewNode(doc.id);
    }
    openApp("explorer");
  }, [fallbackDocSeq, phase, explorer.navigateTo, explorer.openPreviewNode, openApp]);

  const nextLook = useCallback(() => {
    setLook((cur) => {
      const next = (cur + 1) % WALL_LOOKS.length;
      try { window.localStorage.setItem(LOOK_KEY, String(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const exitDesktop = useCallback(() => { setStartOpen(false); setMenuAt(null); leave(); }, [leave]);

  const terminal = useDesktopTerminal({ lang, topZ: () => Math.max(...Object.values(wm.windows).map((w) => w.zIndex), currentTopWindowZ()) });
  const hasTerminal = Boolean(terminal.element);
  const openWindowRects = useMemo(() => {
    const extra: DesktopAvoidBox[] = [];
    if (hasTerminal && typeof document !== "undefined") {
      const r = document.querySelector<HTMLElement>('.ft-win:not([data-closing="true"])')?.getBoundingClientRect();
      extra.push(r && r.width > 0 && r.height > 0
        ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
        : { left: Math.round((viewport.w - 600) / 2), top: 100, right: Math.round((viewport.w + 600) / 2), bottom: 480 });
    }
    return computeOpenWindowRects(wm.windows, viewport.w, viewport.h, extra);
  }, [wm.windows, viewport.w, viewport.h, hasTerminal]);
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

  const handleCloseOpenUi = useCallback(() => { setOpenUiTask(null); setOpenUiPhase("idle"); setHasActiveSurface(false); }, []);
  const handleCancelGeneration = useCallback(() => { companionCancelRef.current?.(); setRoutingPrompt(null); setOpenUiTask(null); setOpenUiPhase("idle"); setHasActiveSurface(false); }, []);
  const handleChunkOpenUi = useCallback(() => { pulseRef.current?.(); }, []);
  const handleRunOpenUi = useCallback((text: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[], liveError?: LiveErrorInfo) => { setRoutingPrompt(null); setOpenUiTask({ id: nextTaskId(), prompt: text, extraContext, mode, targetToolId, attachments, liveError }); }, [nextTaskId]);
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
        ref={stageRef} className="wd-stage" data-testid="windows-desktop-stage"
        data-phase={phase} data-instant-enter={skipBurn ? "true" : undefined}
        data-burning={phase !== "ready" ? "true" : undefined}
        data-openui-open={hasActiveSurface || Boolean(openUiTask) ? "true" : undefined}
        data-exiting={phase === "leaving" ? "true" : "false"} style={stageStyle}
        onPointerDownCapture={(e) => notePointer(e.clientX, e.clientY)}
        onPointerDown={(e) => { if (isInsideStageZone(e.target, STAGE_INTERACTIVE_ZONES)) return; setSelected(NONE); setStartOpen(false); marquee.handlers.onPointerDown(e); }}
        onPointerMove={marquee.handlers.onPointerMove} onPointerUp={marquee.handlers.onPointerUp} onPointerCancel={marquee.handlers.onPointerCancel}
        onContextMenu={(e) => { if (isInsideStageZone(e.target, STAGE_INTERACTIVE_ZONES)) return; e.preventDefault(); setStartOpen(false); setMenuAt({ x: e.clientX, y: e.clientY }); }}
        onDragOver={(e) => { if (isInsideStageZone(e.target, STAGE_DROP_BLOCKERS)) return; if (hasDesktopStageDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
        onDrop={(e) => handleDesktopStageDrop(e, explorer)}
      >
        <WindowsWallpaper theme={theme} look={look} state={openUiPhase} paused={wm.anyMaximized} />
        <div ref={marquee.boxRef} className="wd-marquee" data-on="false" aria-hidden="true" />
        <DesktopIcons
          items={icons} selected={selected} label={fr ? "Icônes du bureau" : "Desktop icons"}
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
            <WindowsWindow {...frame("explorer")} appIcon={<WinExplorerIcon size={16} />} titlebarContent={<ExplorerTabStrip controller={explorer} lang={lang} />}>
              <WindowsExplorerApp controller={explorer} lang={lang} onOpenUrl={openChromeUrl} />
            </WindowsWindow>
          )}
          {wm.windows.chrome.open && (
            <WindowsWindow {...frame("chrome")} appIcon={<ChromeLogoIcon size={16} />} titlebarContent={<ChromeTabStrip controller={chrome} lang={lang} />}>
              <WindowsChromeApp controller={chrome} lang={lang} draggingWindow={draggingWin} />
            </WindowsWindow>
          )}
          {wm.windows.trash.open && (
            <WindowsWindow {...frame("trash")} customTitlebar={false} appIcon={<WinTrashIcon size={16} />}>
              <WindowsTrashApp nodes={explorer.nodes} lang={lang} onRestore={explorer.restoreNode}
                onDeleteForever={explorer.deleteNodeById} onEmpty={explorer.emptyTrash} onDropFile={explorer.deleteNodeById} />
            </WindowsWindow>
          )}
        </div>
        <WindowsTaskbar
          lang={lang} windows={wm.windows} activeApp={wm.activeApp} startOpen={startOpen}
          onToggleStart={() => { setMenuAt(null); setStartOpen((v) => !v); }} onCloseStart={() => setStartOpen(false)}
          onTaskbarAppClick={wm.taskbarClick} onOpenApp={openApp} onOpenFolder={openExplorerFolder} onExitDesktop={exitDesktop}
          onToggleTheme={onToggleTheme} theme={theme} autoHide={wm.anyMaximized}
        />
        <DesktopContextMenu at={menuAt} items={menu} label={fr ? "Menu du bureau" : "Desktop menu"} onClose={closeMenu} />
      </div>
      <FormaToast toast={toast} lang={lang} onDismiss={() => setToast(null)} />
      <DesktopOpenUiOverlay task={openUiTask} lang={lang} offline={offline} burning={phase === "burn"} routingPrompt={routingPrompt} onCancelGeneration={handleCancelGeneration} onClose={handleCloseOpenUi}
        onStatus={setOpenUiPhase} onChunk={handleChunkOpenUi} onOverlayBounds={setOverlayBounds} onActiveSurfaceChange={setHasActiveSurface} activeSurfaceGetterRef={activeSurfaceGetterRef} />
      <DesktopCompanion phase={phase} lang={lang} offline={offline} initialPrompt={initialPrompt} onConsumePrompt={onClearInitialPrompt} sourceSlot={sourceSlot}
        desktopNodes={explorer.nodes} openUiPhase={openUiPhase} hasActiveSurface={hasActiveSurface} activeSurfaceCodeRef={activeSurfaceGetterRef} pulseRef={pulseRef} avoidRect={overlayBounds} windowRects={openWindowRects}
        onRoutingChange={setRoutingPrompt} cancelRef={companionCancelRef}
        onMountedChange={onAvatarMountedChange} onRunOpenUiPrompt={handleRunOpenUi} homeOrigin={entryOrigin ?? undefined}
        onOpenChromeSearch={handleChromeSearch} onOpenExplorer={handleOpenExplorer} />
    </>,
    desktopHost(),
  );
}
