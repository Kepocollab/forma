/**
 * Lifecycle effects and event listeners for WindowsDesktopStage:
 * `document.documentElement.lang` / `data-forma-desktop`, `LINK_DRAW_EVENT`,
 * `forma:chrome-search`, `SAVE_NOTE_EVENT`, creations listeners, and app launchers.
 */
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { isNotebookIntent } from "@/engine/notebookIntent";
import type { SavedCreation } from "@/storage/savedCreations";
import type { FormaToastData } from "@/components/studio/FormaToast";
import type { DesktopAppId, DesktopFileNode } from "./desktopTypes";
import type { DesktopOpenUiTask } from "./DesktopOpenUiOverlay";
import type { ExplorerController } from "./useExplorerController";
import { useDesktopCreationsListeners } from "./creationsListeners";
import { SAVE_NOTE_EVENT, type SavedNotePayload } from "./savedNotes";
import { LINK_DRAW_EVENT, type LinkDrawDetail } from "./link/useReperes";
import { LIVE_ERROR_EVENT, makeLiveErrorToastData } from "./liveErrorNotice";
import { STAGE_INTERACTIVE_ZONES } from "./useMarquee";

export { STAGE_INTERACTIVE_ZONES };

interface ChromeNavLike {
  openUrl: (url: string, title?: string) => void;
  navigateActive: (query: string) => void;
}

export interface UseDesktopStageEventsArgs {
  lang: "fr" | "en";
  phase: string;
  initialCreation: SavedCreation | null;
  onClearInitialCreation?: () => void;
  onReadyChange?: (ready: boolean) => void;
  chrome: ChromeNavLike;
  explorer: ExplorerController;
  openApp: (id: DesktopAppId, from?: DOMRect | null) => void;
  setOpenUiTask: Dispatch<SetStateAction<DesktopOpenUiTask | null>>;
  setToast: Dispatch<SetStateAction<FormaToastData | null>>;
}

export function useDesktopStageEvents({
  lang, phase, initialCreation, onClearInitialCreation, onReadyChange,
  chrome, explorer, openApp, setOpenUiTask, setToast,
}: UseDesktopStageEventsArgs) {
  const fr = lang === "fr";
  const chromeRef = useRef(chrome); chromeRef.current = chrome;
  const explorerRef = useRef(explorer); explorerRef.current = explorer;
  const openAppRef = useRef(openApp); openAppRef.current = openApp;
  const readyCbRef = useRef(onReadyChange); readyCbRef.current = onReadyChange;
  const frRef = useRef(fr); frRef.current = fr;

  useEffect(() => {
    const onLinkDraw = (e: Event) => {
      const d = (e as CustomEvent<LinkDrawDetail>).detail;
      const brief = d?.brief?.trim();
      if (!brief) return;
      setOpenUiTask({
        id: Date.now(),
        prompt: brief,
        extraContext: d.context,
        mode: d.mode ?? (isNotebookIntent(brief) ? "notebook" : "auto"),
        targetToolId: d.targetToolId,
        ...(d.prebuiltCode ? { prebuiltCode: d.prebuiltCode } : {}),
      });
    };
    window.addEventListener(LINK_DRAW_EVENT, onLinkDraw);
    return () => window.removeEventListener(LINK_DRAW_EVENT, onLinkDraw);
  }, [setOpenUiTask]);

  useDesktopCreationsListeners({
    fr,
    onOpenCreation: (c) => setOpenUiTask({ id: Date.now(), prompt: c.title, savedCreation: c }),
    onToast: setToast,
  });

  useEffect(() => {
    if (!initialCreation || phase !== "ready") return;
    setOpenUiTask({ id: Date.now(), prompt: initialCreation.title, savedCreation: initialCreation });
    onClearInitialCreation?.();
  }, [initialCreation, phase, onClearInitialCreation, setOpenUiTask]);

  useEffect(() => {
    // Once the desktop covers everything, Forma's own loops can rest.
    const root = document.documentElement;
    root.lang = lang;
    const isReady = phase === "ready";
    if (isReady) root.setAttribute("data-forma-desktop", "on");
    else root.removeAttribute("data-forma-desktop");
    readyCbRef.current?.(isReady);
    return () => {
      root.removeAttribute("data-forma-desktop");
      readyCbRef.current?.(false);
    };
  }, [phase, lang]);

  useEffect(() => {
    const onSearch = (event: Event) => {
      const q = (event as CustomEvent<{ query?: string }>).detail?.query?.trim();
      if (!q) return;
      chromeRef.current.navigateActive(q);
      openAppRef.current("chrome");
    };
    const onSaveNote = (event: Event) => {
      const payload = (event as CustomEvent<SavedNotePayload>).detail;
      if (!payload?.content) return;
      explorerRef.current.saveNoteToDownloads(payload);
      setToast({
        id: Date.now(),
        message: frRef.current ? `« ${payload.title} » enregistré` : `“${payload.title}” saved`,
        durationMs: 4200,
      });
    };
    const onLiveError = (event: Event) => {
      const msg = (event as CustomEvent<{ message?: string }>).detail?.message?.trim();
      if (msg) setToast(makeLiveErrorToastData(msg, frRef.current ? "fr" : "en"));
    };
    window.addEventListener("forma:chrome-search", onSearch);
    window.addEventListener(SAVE_NOTE_EVENT, onSaveNote);
    window.addEventListener(LIVE_ERROR_EVENT, onLiveError);
    return () => {
      window.removeEventListener("forma:chrome-search", onSearch);
      window.removeEventListener(SAVE_NOTE_EVENT, onSaveNote);
      window.removeEventListener(LIVE_ERROR_EVENT, onLiveError);
    };
  }, [setToast]);

  const openExplorerFolder = useCallback((folderId: string, from?: DOMRect) => {
    explorerRef.current.navigateTo(folderId, "in");
    openAppRef.current("explorer", from);
  }, []);

  const openChromeUrl = useCallback((url: string, title?: string) => {
    chromeRef.current.openUrl(url, title);
    openAppRef.current("chrome");
  }, []);

  const openDesktopFile = useCallback((node: DesktopFileNode, from?: DOMRect) => {
    explorerRef.current.navigateTo("desktop", "in");
    explorerRef.current.openPreviewNode(node.id);
    openAppRef.current("explorer", from);
  }, []);

  return { openExplorerFolder, openChromeUrl, openDesktopFile };
}
