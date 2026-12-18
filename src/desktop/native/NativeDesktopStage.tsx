/**
 * The real desktop layer: same Forma apps, link layer, Trait companion and OpenUI tools as
 * the web sandbox ("Essayer ici"), mounted over the actual PC desktop (transparent window,
 * no fake wallpaper, taskbar or icons). No fake start menu / desktop menu either: the real
 * OS desktop stays right underneath and the native dock launches everything.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { DesktopAppId } from "../desktopTypes";
import { ChromeLogoIcon, WinExplorerIcon, WinTrashIcon } from "../WinIcons";
import { WindowsWindow } from "../WindowsWindow";
import { ChromeTabStrip, useChromeController, WindowsChromeApp } from "../WindowsChromeApp";
import { ExplorerTabStrip, useExplorerController, WindowsExplorerApp } from "../WindowsExplorerApp";
import { WindowsTrashApp } from "../WindowsTrashApp";
import { DesktopCompanion, type DesktopPromptLaunch } from "../DesktopCompanion";
import { DesktopOpenUiOverlay, type DesktopOpenUiTask, type DesktopOverlayBounds } from "../DesktopOpenUiOverlay";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { useDesktopCreationsListeners } from "../creationsBridge";
import { SavedCreationsHost } from "@/components/creations/SavedFolderModal";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { SAVE_NOTE_EVENT, type SavedNotePayload } from "../savedNotes";
import { useDesktopTerminal } from "../terminal/DesktopTerminal";
import { LinkLayer } from "../link/LinkLayer";
import { LINK_DRAW_EVENT, type LinkDrawDetail } from "../link/useReperes";
import { currentTopWindowZ } from "../desktopLayout";
import { lookAt } from "../fx/palettes";
import { desktopHost } from "../fx/burnDirector";
import { useDesktopWindows } from "../useDesktopWindows";
import { openCreationsFolder } from "@/storage/savedCreations";
import { NativeDock, type NativeDockWindow } from "./NativeDock";
import { NativeSourceOverlays } from "./NativeSourceOverlays";
import { useNativeRealWindows } from "./realWindows";
import { useNativeSources } from "./useNativeSources";
import "@/styles/windowsDesktop.css";
import "@/styles/windowsFrame.css";
import "@/styles/windowsTaskbar.css";
import "@/styles/windowsBoot.css";

export interface NativeDesktopStageProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onHide: () => void;
  stageRef: RefObject<HTMLDivElement | null>;
  initialPrompt?: DesktopPromptLaunch | null;
  onConsumeInitialPrompt?: () => void;
  /** Cover-time prewarm: mounted under the snapshot curtain, inert and masked until open. */
  prewarm?: boolean;
  /** First prewarm paint mounts only the Trait shell; true adds the remaining layers + dock. */
  hydrated?: boolean;
  /** Clip-path keeping the prewarmed Trait inside the snapshot cover rect on wide displays. */
  prewarmClip?: string | null;
}

const NO_WINDOWS: readonly NativeDockWindow[] = [];

export function NativeDesktopStage({
  lang, theme, onToggleTheme, onHide, stageRef, initialPrompt = null, onConsumeInitialPrompt,
  prewarm = false, hydrated = true, prewarmClip = null,
}: NativeDesktopStageProps) {
  const fr = lang === "fr";
  const [toast, setToast] = useState<FormaToastData | null>(null);
  const [openUiTask, setOpenUiTask] = useState<DesktopOpenUiTask | null>(null);
  const [openUiPhase, setOpenUiPhase] = useState<"idle" | "think" | "work" | "done" | "error">("idle");
  const [overlayBounds, setOverlayBounds] = useState<DesktopOverlayBounds | null>(null);
  const pulseRef = useRef<(() => void) | null>(null);
  const onActivate = useCallback(() => undefined, []);
  const wm = useDesktopWindows(fr, onActivate);
  const { open: openApp, close: closeApp } = wm;
  const nativeSources = useNativeSources(lang);
  useNativeRealWindows(hydrated);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-forma-desktop", "on");
    return () => root.removeAttribute("data-forma-desktop");
  }, []);

  useEffect(() => {
    const onLinkDraw = (event: Event) => {
      const detail = (event as CustomEvent<LinkDrawDetail>).detail;
      if (detail?.brief) setOpenUiTask({ id: Date.now(), prompt: detail.brief, extraContext: detail.context, mode: "auto" });
    };
    window.addEventListener(LINK_DRAW_EVENT, onLinkDraw);
    return () => window.removeEventListener(LINK_DRAW_EVENT, onLinkDraw);
  }, []);

  const closeChromeWindow = useCallback(() => closeApp("chrome"), [closeApp]);
  const closeExplorerWindow = useCallback(() => closeApp("explorer"), [closeApp]);
  const chrome = useChromeController(lang, closeChromeWindow);
  const explorer = useExplorerController(lang, "home", closeExplorerWindow);

  const openExplorerFolder = useCallback((folderId: string) => {
    explorer.navigateTo(folderId, "in");
    openApp("explorer");
  }, [explorer, openApp]);

  const openChromeUrl = useCallback((url: string, title?: string) => {
    chrome.openUrl(url, title);
    openApp("chrome");
  }, [chrome, openApp]);

  useEffect(() => {
    const onSearch = (event: Event) => {
      const query = (event as CustomEvent<{ query?: string }>).detail?.query?.trim();
      if (!query) return;
      chrome.navigateActive(query);
      openApp("chrome");
    };
    const onSaveNote = (event: Event) => {
      const payload = (event as CustomEvent<SavedNotePayload>).detail;
      if (!payload?.content) return;
      explorer.saveNoteToDownloads(payload);
      setToast({ id: Date.now(), message: fr ? `« ${payload.title} » enregistré` : `“${payload.title}” saved`, durationMs: 4200 });
    };
    window.addEventListener("forma:chrome-search", onSearch);
    window.addEventListener(SAVE_NOTE_EVENT, onSaveNote);
    return () => {
      window.removeEventListener("forma:chrome-search", onSearch);
      window.removeEventListener(SAVE_NOTE_EVENT, onSaveNote);
    };
  }, [chrome, explorer, fr, openApp]);

  useDesktopCreationsListeners({
    fr,
    onOpenCreation: (creation) => setOpenUiTask({ id: Date.now(), prompt: creation.title, savedCreation: creation }),
    onToast: setToast,
  });

  const terminal = useDesktopTerminal({ lang, topZ: () => Math.max(...Object.values(wm.windows).map((w) => w.zIndex), currentTopWindowZ()) });
  const handleCloseOpenUi = useCallback(() => { setOpenUiTask(null); setOpenUiPhase("idle"); }, []);
  const handleChunkOpenUi = useCallback(() => { pulseRef.current?.(); }, []);
  const handleRunOpenUi = useCallback((text: string, extraContext?: string, mode?: "auto" | "notebook" | "rich", targetToolId?: DrawableToolId) =>
    setOpenUiTask({ id: Date.now(), prompt: text, extraContext, mode, targetToolId }), []);
  const handleChromeSearch = useCallback((q: string) => { chrome.navigateActive(q); openApp("chrome"); }, [chrome, openApp]);
  const handleOpenExplorer = useCallback(() => openExplorerFolder("home"), [openExplorerFolder]);

  const frame = (id: DesktopAppId) => ({
    win: wm.windows[id], active: wm.activeApp === id && !wm.windows[id].minimized, lang, customTitlebar: true,
    onFocus: () => wm.focus(id), onClose: () => wm.close(id), onMinimize: () => wm.minimize(id),
    onToggleMaximize: () => wm.toggleMaximize(id), onMove: (x: number, y: number) => wm.move(id, x, y),
    onResize: (w: number, h: number) => wm.resize(id, w, h),
  });

  const dockWindows = useMemo<readonly NativeDockWindow[]>(() => {
    const list: NativeDockWindow[] = [];
    for (const id of ["explorer", "chrome", "trash"] as const) {
      const win = wm.windows[id];
      if (win.open && !win.closing) list.push({ id, title: win.title, open: true, minimized: win.minimized, active: wm.activeApp === id });
    }
    return list.length ? list : NO_WINDOWS;
  }, [wm.windows, wm.activeApp]);

  const current = lookAt(0);
  const stageStyle = useMemo(() => ({ "--wd-tint": current.tint[theme], "--wd-accent": current.accent[theme] }) as CSSProperties, [current, theme]);
  const homeOrigin = useMemo(() => ({
    x: Math.max(160, (typeof window === "undefined" ? 1280 : window.innerWidth) - 170),
    y: Math.max(160, (typeof window === "undefined" ? 800 : window.innerHeight) - 178),
  }), []);

  return createPortal(
    <>
      <div
        ref={stageRef}
        className="wd-stage wd-native"
        data-testid={prewarm ? undefined : "native-desktop-stage"}
        data-phase="ready"
        data-warm={prewarm ? (hydrated ? "2" : "1") : undefined}
        style={stageStyle}
      >
        <div className="wd-window-layer">
          {hydrated && (
            <>
              {terminal.element}
              <LinkLayer lang={lang} enabled />
              {wm.windows.explorer.open && (
                <WindowsWindow {...frame("explorer")} appIcon={<WinExplorerIcon size={16} />} titlebarContent={<ExplorerTabStrip controller={explorer} lang={lang} />}>
                  <WindowsExplorerApp controller={explorer} lang={lang} onOpenUrl={openChromeUrl} />
                </WindowsWindow>
              )}
              {wm.windows.chrome.open && (
                <WindowsWindow {...frame("chrome")} appIcon={<ChromeLogoIcon size={16} />} titlebarContent={<ChromeTabStrip controller={chrome} lang={lang} />}>
                  <WindowsChromeApp controller={chrome} lang={lang} draggingWindow={false} />
                </WindowsWindow>
              )}
              {wm.windows.trash.open && (
                <WindowsWindow {...frame("trash")} customTitlebar={false} appIcon={<WinTrashIcon size={16} />}>
                  <WindowsTrashApp nodes={explorer.nodes} lang={lang} onRestore={explorer.restoreNode} onDeleteForever={explorer.deleteNodeById} onEmpty={explorer.emptyTrash} />
                </WindowsWindow>
              )}
            </>
          )}
        </div>
      </div>
      {hydrated && (
        <>
          <NativeDock
            lang={lang} theme={theme} windows={dockWindows} terminalOpen={Boolean(terminal.element)} prewarm={prewarm}
            onOpenApp={(id) => wm.open(id)} onOpenTerminal={() => terminal.icon.run(new DOMRect(0, 0, 1, 1))}
            onOpenCreations={() => openCreationsFolder(null)} onToggleTheme={onToggleTheme} onHide={onHide}
          />
          <SavedCreationsHost lang={lang} />
          <FormaToast toast={toast} lang={lang} onDismiss={() => setToast(null)} />
          <DesktopOpenUiOverlay task={openUiTask} lang={lang} onClose={handleCloseOpenUi}
            onStatus={setOpenUiPhase} onChunk={handleChunkOpenUi} onOverlayBounds={setOverlayBounds} />
        </>
      )}
      <DesktopCompanion phase={prewarm ? "burn" : "ready"} lang={lang} initialPrompt={initialPrompt} onConsumePrompt={onConsumeInitialPrompt}
        prewarm={prewarm} prewarmClip={prewarmClip}
        onOpenChromeSearch={handleChromeSearch} onOpenExplorer={handleOpenExplorer} onRunOpenUiPrompt={handleRunOpenUi}
        desktopNodes={explorer.nodes} openUiPhase={openUiPhase} pulseRef={pulseRef} avoidRect={overlayBounds}
        homeOrigin={homeOrigin} nativeSafeBounds sourceSlot={nativeSources.slot} />
      {hydrated && (
        <NativeSourceOverlays
          lang={lang}
          pasteOpen={nativeSources.pasteOpen}
          onClosePaste={nativeSources.closePaste}
          onPasteText={nativeSources.slot.composer.onPasteTextAsSource}
          preview={nativeSources.preview}
          excerpts={nativeSources.slot.composer.excerpts}
          onClosePreview={nativeSources.closePreview}
        />
      )}
    </>,
    desktopHost(),
  );
}
