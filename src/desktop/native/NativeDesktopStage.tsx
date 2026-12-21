/**
 * The real desktop layer: Forma's link layer, Trait companion, OpenUI tools and native dock
 * mounted over the actual PC desktop (transparent window, no fake wallpaper, taskbar or icons).
 * Simulated apps (Explorer, Chrome, Trash, Terminal) lazy-load only when opened from the dock.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { DesktopAppId, DesktopFileNode } from "../desktopTypes";
import type { DesktopOpenUiMode } from "../companionAction";
import { DesktopCompanion, type DesktopPromptLaunch } from "../DesktopCompanion";
import type { DesktopOpenUiTask, DesktopOverlayBounds } from "../DesktopOpenUiOverlay";
import { DEFAULT_LIVE_STATUS, fetchLiveStatus, hasSessionLiveKey } from "@/engine/liveClient";
import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart, LiveErrorInfo } from "@/engine/types";
import { LIVE_ERROR_EVENT, makeLiveErrorToastData } from "../liveErrorNotice";
import { isNotebookIntent } from "@/engine/notebookIntent";
import { useDesktopCreationsListeners } from "../creationsListeners";
import { syncSavedCreationsFromStorage } from "@/storage/savedCreations";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { SAVE_NOTE_EVENT, type SavedNotePayload } from "../savedNotes";
import { LinkLayer } from "../link/LinkLayer";
import { LINK_DRAW_EVENT, type LinkDrawDetail } from "../link/useReperes";
import { LassoLayer } from "../lasso/LassoLayer";
import { lookAt } from "../fx/palettes";
import { desktopHost } from "../fx/burnDirector";
import { NativeDock, type NativeDockWindow } from "./NativeDock";
import { NativeLiveSettingsHost } from "./NativeLiveSettingsHost";
import { overlayHomeOrigin } from "./nativeOverlayEnv";
import { useNativeRealWindows } from "./realWindows";
import { useNativeSources } from "./useNativeSources";
import type { SimAppCommand } from "./NativeSimApps";
import "../../styles/lasso.css";

const OPEN_CREATIONS_EVENT = "forma:open-creations-folder";
const LazyNativeSimApps = lazy(() => import("./NativeSimApps"));
const LazyOpenUiOverlay = lazy(() => import("../DesktopOpenUiOverlay").then((m) => ({ default: m.DesktopOpenUiOverlay })));
const LazySourceOverlays = lazy(() => import("./NativeSourceOverlays").then((m) => ({ default: m.NativeSourceOverlays })));
const LazySavedCreationsHost = lazy(() => import("@/components/creations/SavedFolderModal").then((m) => ({
  default: function MountedCreationsHost({ lang, anchorRect, openSeq, onReady }: { lang: "fr" | "en"; anchorRect: DOMRect | null; openSeq: number; onReady: () => void }) {
    useEffect(() => { onReady(); }, [onReady]);
    useEffect(() => { if (openSeq > 0) window.dispatchEvent(new CustomEvent(OPEN_CREATIONS_EVENT, { detail: { anchorRect, replayed: true } })); }, [anchorRect, openSeq]);
    return <m.SavedCreationsHost lang={lang} />;
  },
})));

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
  /** Exact overlay CSS center of Home's live Trait during burn handoff (glides to homeOrigin on open). */
  handoffOrigin?: { readonly x: number; readonly y: number } | null;
}

const NO_WINDOWS: readonly NativeDockWindow[] = [];

export function NativeDesktopStage({
  lang, theme, onToggleTheme, onHide, stageRef, initialPrompt = null, onConsumeInitialPrompt,
  prewarm = false, hydrated = true, prewarmClip = null, handoffOrigin = null,
}: NativeDesktopStageProps) {
  const fr = lang === "fr";
  const [toast, setToast] = useState<FormaToastData | null>(null);
  const [openUiTask, setOpenUiTask] = useState<DesktopOpenUiTask | null>(null);
  const [openUiPhase, setOpenUiPhase] = useState<"idle" | "think" | "work" | "done" | "error">("idle");
  const [hasActiveSurface, setHasActiveSurface] = useState(false);
  const [overlayBounds, setOverlayBounds] = useState<DesktopOverlayBounds | null>(null);
  const [openUiMounted, setOpenUiMounted] = useState(false);
  const [sourcesMounted, setSourcesMounted] = useState(false);
  const [creationsReq, setCreationsReq] = useState<{ seq: number; anchorRect: DOMRect | null } | null>(null);
  const [simMounted, setSimMounted] = useState(false);
  const [simPending, setSimPending] = useState<readonly SimAppCommand[]>([]);
  const [dockWindows, setDockWindows] = useState<readonly NativeDockWindow[]>(NO_WINDOWS);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [desktopNodes, setDesktopNodes] = useState<readonly DesktopFileNode[] | undefined>(undefined);
  const [routingPrompt, setRoutingPrompt] = useState<string | null>(null);
  const [liveSettingsOpen, setLiveSettingsOpen] = useState(false);
  const [liveAvailable, setLiveAvailable] = useState(hasSessionLiveKey);
  const pulseRef = useRef<(() => void) | null>(null);
  const activeSurfaceGetterRef = useRef<(() => string) | null>(null);
  const companionCancelRef = useRef<(() => void) | null>(null);
  const taskSeqRef = useRef(0);
  const creationsReadyRef = useRef(false);
  const nextTaskId = useCallback((): number => {
    taskSeqRef.current = (taskSeqRef.current + 1) % 1000;
    return Date.now() * 1000 + taskSeqRef.current;
  }, []);
  const handleCreationsReady = useCallback(() => { creationsReadyRef.current = true; }, []);
  const nativeSources = useNativeSources(lang);
  useNativeRealWindows(!prewarm);

  const enqueueSim = useCallback((cmd: SimAppCommand) => { setSimMounted(true); setSimPending((prev) => [...prev, cmd]); }, []);
  const handleDrainPending = useCallback((count: number) => { setSimPending((prev) => (count >= prev.length ? [] : prev.slice(count))); }, []);
  const handleDockState = useCallback((windows: readonly NativeDockWindow[], termOpen: boolean) => { setDockWindows(windows); setTerminalOpen(termOpen); }, []);
  const handleOpenLiveSettings = useCallback(() => { setToast(null); setLiveSettingsOpen(true); }, []);
  const handleCloseLiveSettings = useCallback(() => setLiveSettingsOpen(false), []);

  useEffect(() => {
    syncSavedCreationsFromStorage();
    const root = document.documentElement;
    root.setAttribute("data-forma-desktop", "on");
    return () => root.removeAttribute("data-forma-desktop");
  }, []);

  useEffect(() => {
    if (!hydrated || prewarm || liveSettingsOpen) return undefined;
    const ac = new AbortController();
    void fetchLiveStatus(ac.signal).catch(() => DEFAULT_LIVE_STATUS).then((s) => { if (!ac.signal.aborted) setLiveAvailable(s.available); });
    return () => ac.abort();
  }, [hydrated, prewarm, liveSettingsOpen]);

  useEffect(() => {
    if (prewarm) return undefined;
    const onLinkDraw = (event: Event) => {
      const detail = (event as CustomEvent<LinkDrawDetail>).detail;
      const brief = typeof detail?.brief === "string" ? detail.brief.trim() : "";
      if (!brief) return;
      setOpenUiMounted(true);
      setOpenUiPhase("think");
      setOpenUiTask({
        id: nextTaskId(), prompt: brief, extraContext: typeof detail.context === "string" ? detail.context : undefined,
        mode: detail.mode ?? (isNotebookIntent(brief) ? "notebook" : "auto"),
        targetToolId: detail.targetToolId,
        ...(detail.prebuiltCode ? { prebuiltCode: detail.prebuiltCode } : {}),
      });
    };
    window.addEventListener(LINK_DRAW_EVENT, onLinkDraw);
    return () => window.removeEventListener(LINK_DRAW_EVENT, onLinkDraw);
  }, [prewarm, nextTaskId]);

  useEffect(() => {
    const onSearch = (event: Event) => {
      const query = (event as CustomEvent<{ query?: string }>).detail?.query?.trim();
      if (query) enqueueSim({ kind: "chromeSearch", query });
    };
    const onSaveNote = (event: Event) => {
      const payload = (event as CustomEvent<SavedNotePayload>).detail;
      if (payload?.content) enqueueSim({ kind: "saveNote", payload });
    };
    const onLiveError = (event: Event) => {
      const msg = (event as CustomEvent<{ message?: string }>).detail?.message?.trim();
      if (msg) setToast(makeLiveErrorToastData(msg, lang));
    };
    window.addEventListener("forma:chrome-search", onSearch);
    window.addEventListener(SAVE_NOTE_EVENT, onSaveNote);
    window.addEventListener(LIVE_ERROR_EVENT, onLiveError);
    return () => {
      window.removeEventListener("forma:chrome-search", onSearch);
      window.removeEventListener(SAVE_NOTE_EVENT, onSaveNote);
      window.removeEventListener(LIVE_ERROR_EVENT, onLiveError);
    };
  }, [enqueueSim, lang]);

  useDesktopCreationsListeners({
    fr,
    onOpenCreation: (creation) => {
      setOpenUiMounted(true);
      setOpenUiTask({ id: nextTaskId(), prompt: creation.title, savedCreation: creation });
    },
    onToast: setToast,
  });

  const handleCloseOpenUi = useCallback(() => { setOpenUiTask(null); setOpenUiPhase("idle"); setHasActiveSurface(false); }, []);
  const handleCancelGeneration = useCallback(() => { companionCancelRef.current?.(); setRoutingPrompt(null); setOpenUiTask(null); setOpenUiPhase("idle"); setHasActiveSurface(false); }, []);
  const handleRoutingChange = useCallback((p: string | null) => { if (p) setOpenUiMounted(true); setRoutingPrompt(p); }, []);
  const handleChunkOpenUi = useCallback(() => { pulseRef.current?.(); }, []);
  const handleRunOpenUi = useCallback((text: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[], liveError?: LiveErrorInfo) => {
    setRoutingPrompt(null);
    setOpenUiMounted(true);
    setOpenUiTask({ id: nextTaskId(), prompt: text, extraContext, mode, targetToolId, attachments, liveError });
  }, [nextTaskId]);
  useEffect(() => {
    if (openUiMounted) return undefined;
    const onCode = (e: Event) => {
      const d = (e as CustomEvent<{ open?: boolean; toggle?: boolean } | undefined>).detail;
      const cur = document.documentElement.dataset.openuiCode === "true";
      const next = d?.toggle ? !cur : typeof d?.open === "boolean" ? d.open : cur;
      if (next) document.documentElement.dataset.openuiCode = "true";
      else delete document.documentElement.dataset.openuiCode;
    };
    window.addEventListener("forma:openui-code", onCode);
    return () => window.removeEventListener("forma:openui-code", onCode);
  }, [openUiMounted]);
  useEffect(() => { if (nativeSources.pasteOpen || nativeSources.preview) setSourcesMounted(true); }, [nativeSources.pasteOpen, nativeSources.preview]);
  useEffect(() => {
    const onOpenCreations = (event: Event) => {
      const detail = (event as CustomEvent<{ anchorRect?: DOMRect | null; replayed?: boolean } | undefined>).detail;
      if (detail?.replayed || creationsReadyRef.current) return;
      const anchorRect = detail?.anchorRect ?? null;
      setCreationsReq((prev) => ({ seq: (prev?.seq ?? 0) + 1, anchorRect }));
    };
    window.addEventListener(OPEN_CREATIONS_EVENT, onOpenCreations);
    return () => window.removeEventListener(OPEN_CREATIONS_EVENT, onOpenCreations);
  }, []);
  const handleChromeSearch = useCallback((query: string) => enqueueSim({ kind: "chromeSearch", query }), [enqueueSim]);
  const handleOpenExplorer = useCallback(() => enqueueSim({ kind: "explorer", folderId: "home" }), [enqueueSim]);
  const handleOpenApp = useCallback((app: DesktopAppId) => enqueueSim({ kind: "open", app }), [enqueueSim]);
  const handleOpenTerminal = useCallback(() => enqueueSim({ kind: "terminal" }), [enqueueSim]);
  const handleOpenCreations = useCallback(() => {
    syncSavedCreationsFromStorage();
    const anchorRect = document.querySelector('[data-testid="native-dock-handle"]')?.getBoundingClientRect() ?? null;
    setCreationsReq((prev) => ({ seq: (prev?.seq ?? 0) + 1, anchorRect }));
  }, []);

  const current = lookAt(0);
  const stageStyle = useMemo(() => ({ "--wd-tint": current.tint[theme], "--wd-accent": current.accent[theme] }) as CSSProperties, [current, theme]);
  const [homeOrigin, setHomeOrigin] = useState(overlayHomeOrigin);
  useEffect(() => {
    const onResize = () => {
      const next = overlayHomeOrigin();
      setHomeOrigin((prev) => (prev.x === next.x && prev.y === next.y ? prev : next));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
              <LinkLayer lang={lang} enabled={!prewarm} />
              {simMounted && (
                <Suspense fallback={null}>
                  <LazyNativeSimApps lang={lang} pending={simPending} onDrainPending={handleDrainPending} onDockState={handleDockState} onNodesChange={setDesktopNodes} onToast={setToast} />
                </Suspense>
              )}
            </>
          )}
        </div>
      </div>
      {hydrated && (
        <>
          <NativeDock
            lang={lang} theme={theme} windows={dockWindows} terminalOpen={terminalOpen} prewarm={prewarm}
            onOpenApp={handleOpenApp} onOpenTerminal={handleOpenTerminal}
            onOpenCreations={handleOpenCreations} onOpenLiveSettings={handleOpenLiveSettings}
            onToggleTheme={onToggleTheme} onHide={onHide}
          />
          <NativeLiveSettingsHost open={liveSettingsOpen} lang={lang} onOpen={handleOpenLiveSettings} onClose={handleCloseLiveSettings} onToast={setToast} />
          {creationsReq && (
            <Suspense fallback={null}>
              <LazySavedCreationsHost lang={lang} anchorRect={creationsReq.anchorRect} openSeq={creationsReq.seq} onReady={handleCreationsReady} />
            </Suspense>
          )}
          <FormaToast toast={liveSettingsOpen ? null : toast} lang={lang} onDismiss={() => setToast(null)} />
          {openUiMounted && (
            <Suspense fallback={null}>
              <LazyOpenUiOverlay task={openUiTask} lang={lang} routingPrompt={routingPrompt} onCancelGeneration={handleCancelGeneration} onClose={handleCloseOpenUi}
                onStatus={setOpenUiPhase} onChunk={handleChunkOpenUi} onOverlayBounds={setOverlayBounds} onActiveSurfaceChange={setHasActiveSurface} activeSurfaceGetterRef={activeSurfaceGetterRef} />
            </Suspense>
          )}
          {!prewarm && <LassoLayer lang={lang} isNative={true} hasTopBar={false} hasLiveKey={liveAvailable} />}
        </>
      )}
      <DesktopCompanion phase={prewarm ? "burn" : "ready"} lang={lang} initialPrompt={initialPrompt} onConsumePrompt={onConsumeInitialPrompt}
        prewarm={prewarm} prewarmClip={handoffOrigin ? null : prewarmClip} handoff={Boolean(prewarm && handoffOrigin)}
        onOpenChromeSearch={handleChromeSearch} onOpenExplorer={handleOpenExplorer} onRunOpenUiPrompt={handleRunOpenUi}
        onRoutingChange={handleRoutingChange} cancelRef={companionCancelRef}
        desktopNodes={desktopNodes} openUiPhase={openUiPhase} hasActiveSurface={hasActiveSurface} activeSurfaceCodeRef={activeSurfaceGetterRef} pulseRef={pulseRef} avoidRect={overlayBounds}
        homeOrigin={handoffOrigin ?? homeOrigin} nativeSafeBounds sourceSlot={nativeSources.slot} />
      {hydrated && sourcesMounted && (
        <Suspense fallback={null}>
          <LazySourceOverlays lang={lang} pasteOpen={nativeSources.pasteOpen} onClosePaste={nativeSources.closePaste}
            onPasteText={nativeSources.slot.composer.onPasteTextAsSource} preview={nativeSources.preview}
            excerpts={nativeSources.slot.composer.excerpts} onClosePreview={nativeSources.closePreview} />
        </Suspense>
      )}
    </>,
    desktopHost(),
  );
}
