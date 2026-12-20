/* Top-level coordinator for Forma "Tracé" (Ink Lasso): events, shortcuts, Trait flight, Canvas, SVG, Surface & Toast. */
import { useCallback, useEffect, useRef, useState } from "react";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { usePanelPresence } from "@/components/studio/Popup";
import { setNativeLassoArmed } from "@/desktop/native/lassoBridge";
import { HIT_REGIONS_DIRTY_EVENT } from "@/desktop/native/useNativeHitRegions";
import { LassoAnchoredSvg } from "./LassoAnchoredSvg";
import { LassoCanvas2d } from "./LassoCanvas2d";
import { LassoCaptureBar } from "./LassoCaptureBar";
import {
  emitLassoArmedChange,
  isEditableEventTarget,
  isLassoShortcut,
  subscribeLassoEvents,
} from "./lassoEvents";
import { computeLassoBounds } from "./lassoGeometry";
import { computeLassoCardBox, LassoResultSurface } from "./LassoResultSurface";
import { unionLassoRegions } from "./lassoSessionHelpers";
import type { LassoPoint, LassoRegionCapture } from "./lassoTypes";
import { useLassoSession } from "./useLassoSession";
import { useLassoTraitFlight } from "./useLassoTraitFlight";

export interface LassoLayerProps {
  readonly lang: "fr" | "en";
  readonly isNative: boolean;
  readonly hasTopBar?: boolean;
  readonly hasLiveKey: boolean;
  readonly onOpenWebFallbackDoc?: () => Promise<boolean> | boolean;
}

const LOOP_EXIT_MS = 200;

export const HIGHER_ESC_OVERLAY_SELECTOR =
  '.oui-sheet:not([data-closing="true"]), .fs-popup:not([data-closing="true"]), .outil-dp:not([data-closing="true"]), .outil-ctx-menu:not([data-closing]), .ns-pop:not([data-closing="true"]), .av-size:not([data-closing="true"]), .sf-modal-backdrop';

/** Returns true when a nested sheet, popover, date-picker, or modal owns Escape above LassoResultSurface. */
export function hasHigherEscapeOverlay(): boolean {
  return typeof document !== "undefined" && document.querySelector(HIGHER_ESC_OVERLAY_SELECTOR) !== null;
}

export interface LassoKeyContext {
  readonly armed: boolean;
  readonly resultOpen: boolean;
  readonly streaming?: boolean;
  readonly canUndo: boolean;
}

export type LassoKeyAction = "arm" | "disarm" | "dismiss" | "undo" | null;

/** Pure keyboard action resolver for Cmd/Ctrl+Shift+L, Escape, and Cmd/Ctrl+Z (outside text inputs). */
export function resolveLassoKeyAction(e: KeyboardEvent, ctx: LassoKeyContext, platform?: string): LassoKeyAction {
  if (e.defaultPrevented || e.isComposing) return null;
  if (isLassoShortcut(e, platform)) return ctx.armed ? "disarm" : "arm";
  if (e.key === "Escape") {
    if (ctx.armed) return "disarm";
    if (ctx.resultOpen || ctx.streaming) return "dismiss";
    return null;
  }
  const key = typeof e.key === "string" ? e.key.toLowerCase() : "";
  if (key === "z" && !e.shiftKey && !e.altKey && (e.metaKey || e.ctrlKey) && ctx.resultOpen && ctx.canUndo) {
    if (isEditableEventTarget(e.target)) return null;
    return "undo";
  }
  return null;
}

/** Mounts the complete "Tracé" experience across Web Desktop and Native Transparent Overlay. */
export function LassoLayer({
  lang,
  isNative,
  hasTopBar = false,
  hasLiveKey,
  onOpenWebFallbackDoc,
}: LassoLayerProps) {
  const [toast, setToast] = useState<FormaToastData | null>(null);
  const toastSeqRef = useRef(0);
  const [viewportW, setViewportW] = useState<number>(() => (typeof window === "undefined" ? 1280 : window.innerWidth || 1280));

  const showToast = useCallback((message: string, tone: "ok" | "warn" = "ok") => {
    const clean = message.trim();
    if (!clean) return;
    toastSeqRef.current += 1;
    setToast({ id: toastSeqRef.current, message: clean, tone });
  }, []);

  const session = useLassoSession({
    lang,
    isNative,
    hasLiveKey,
    onOpenWebFallbackDoc,
    onToast: (msg) => showToast(msg, "warn"),
  });

  const isStreaming = session.phase === "streaming";
  const hasStreamChunks = session.streamingCode.trim().length > 0;
  const resultOpen = Boolean(session.activeEntry) || (isStreaming && hasStreamChunks);
  const hasResultOpen = resultOpen || isStreaming;
  const flightActive = session.armed
    || session.phase === "drawing"
    || session.phase === "absorbing"
    || isStreaming
    || resultOpen;
  const flight = useLassoTraitFlight(flightActive);

  const loopsVisible = session.regions.length > 0 && resultOpen && !session.loopsDetached;
  const loopsPresent = usePanelPresence(loopsVisible, LOOP_EXIT_MS);
  const [shownRegions, setShownRegions] = useState<readonly LassoRegionCapture[]>(() => (loopsVisible ? session.regions : []));
  if (loopsVisible && session.regions !== shownRegions) setShownRegions(session.regions);
  useEffect(() => {
    if (!loopsPresent && !loopsVisible && shownRegions.length > 0) setShownRegions([]);
  }, [loopsPresent, loopsVisible, shownRegions.length]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setViewportW(window.innerWidth || 1280);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    emitLassoArmedChange(session.armed, { cross: session.crossMode });
    if (isNative) {
      void setNativeLassoArmed(session.armed);
      if (typeof window !== "undefined") window.dispatchEvent(new Event(HIT_REGIONS_DIRTY_EVENT));
    }
  }, [session.armed, session.crossMode, isNative]);

  useEffect(() => {
    if (isNative && typeof window !== "undefined") window.dispatchEvent(new Event(HIT_REGIONS_DIRTY_EVENT));
  }, [isNative, resultOpen]);

  useEffect(() => () => {
    emitLassoArmedChange(false);
    if (isNative) void setNativeLassoArmed(false);
    flight.release(true);
  }, [isNative, flight]);

  useEffect(() => subscribeLassoEvents({
    onArm: (detail) => { void session.arm({ source: detail.source, cross: detail.cross }); },
    onDisarm: () => { session.disarm(); flight.release(); },
  }), [session.arm, session.disarm, flight]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveLassoKeyAction(e, {
        armed: session.armed,
        resultOpen: hasResultOpen,
        streaming: isStreaming,
        canUndo: session.canUndo && !isStreaming,
      });
      if (!action) return;
      if (action === "dismiss" && hasHigherEscapeOverlay()) return;
      e.preventDefault();
      e.stopPropagation();
      if (action === "arm") void session.arm({ source: "shortcut" });
      else if (action === "disarm") { session.disarm(); flight.release(); }
      else if (action === "dismiss") { session.dismissResult(); flight.release(); }
      else if (action === "undo") session.handleUndo();
    };
    const onBlur = () => { if (session.armed) { session.disarm(); flight.release(); } };
    const onHide = () => { session.disarm(); session.dismissResult(); flight.release(true); };
    const onFallbackLocal = () => { if (hasResultOpen) session.runLocalFallback(); };
    const onFallbackRetry = () => { if (resultOpen) void session.retryActive(); };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("forma-hide", onHide);
    window.addEventListener("forma:outil-local", onFallbackLocal);
    window.addEventListener("forma:outil-retry", onFallbackRetry);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("forma-hide", onHide);
      window.removeEventListener("forma:outil-local", onFallbackLocal);
      window.removeEventListener("forma:outil-retry", onFallbackRetry);
    };
  }, [session.armed, session.canUndo, session.arm, session.disarm, session.dismissResult, session.handleUndo, session.runLocalFallback, session.retryActive, resultOpen, hasResultOpen, isStreaming, flight]);

  useEffect(() => {
    if (session.phase === "streaming") {
      flight.setStreamingPhase(hasStreamChunks ? "work" : "think");
    } else if (session.phase === "ready") {
      const unionRect = unionLassoRegions(session.regions);
      if (unionRect) {
        const vp = typeof window === "undefined"
          ? { vw: 1280, vh: 800 }
          : { vw: window.innerWidth || 1280, vh: window.innerHeight || 800 };
        const box = computeLassoCardBox(session.regions, vp, { isNative, hasRail: session.entries.length >= 2 });
        flight.perchNearRect(unionRect, { x: box.x, y: box.y, w: box.w, h: box.h });
      } else {
        flight.setStreamingPhase("done");
      }
    } else if (session.phase === "error") {
      flight.setStreamingPhase("error");
    } else if (session.phase === "idle") {
      flight.setStreamingPhase("idle");
      flight.release();
    }
  }, [session.phase, hasStreamChunks, session.regions, session.entries.length, isNative, flight]);

  const handleStrokeStart = useCallback((pt: LassoPoint) => { flight.startFollow(pt); }, [flight]);
  const handleStrokeMove = useCallback((pt: LassoPoint) => { flight.updatePointer(pt); }, [flight]);
  const handleStrokeComplete = useCallback((points: readonly LassoPoint[]) => {
    const rect = computeLassoBounds(points);
    if (rect) flight.playAbsorb(rect);
    void session.handleStrokeComplete(points);
  }, [flight, session.handleStrokeComplete]);

  const handleEmptyScribble = useCallback(() => {
    flight.playEmptyScribble();
    showToast(
      lang === "fr" ? "Entoure une zone plus large." : "Circle a larger region.",
      "warn",
    );
  }, [flight, showToast, lang]);

  const handleToggleCross = useCallback(() => { session.setCrossMode(!session.crossMode); }, [session.setCrossMode, session.crossMode]);
  const handleCancel = useCallback(() => { session.disarm(); flight.release(); }, [session.disarm, flight]);
  const handleDismiss = useCallback(() => { session.dismissResult(); flight.release(); }, [session.dismissResult, flight]);
  const handleCrossSecond = useCallback(() => { void session.arm({ cross: true, source: "double-cross" }); }, [session.arm]);
  const handleRefine = useCallback((instruction: string) => { void session.handleRefine(instruction); }, [session.handleRefine]);
  const handleRetry = useCallback(() => { void session.retryActive(); }, [session.retryActive]);

  const step: 1 | 2 = session.crossMode && Boolean(session.activeEntry) ? 2 : 1;

  return (
    <>
      <LassoCanvas2d
        armed={session.armed}
        crossMode={session.crossMode}
        onStrokeStart={handleStrokeStart}
        onStrokeMove={handleStrokeMove}
        onStrokeComplete={handleStrokeComplete}
        onEmptyScribble={handleEmptyScribble}
      />

      {loopsPresent ? (
        <LassoAnchoredSvg
          regions={loopsVisible ? session.regions : shownRegions}
          viewportW={viewportW}
          closing={!loopsVisible}
        />
      ) : null}

      <LassoCaptureBar
        armed={session.armed}
        crossMode={session.crossMode}
        step={step}
        lang={lang}
        hasTopBar={hasTopBar}
        onToggleCross={handleToggleCross}
        onCancel={handleCancel}
      />

      <LassoResultSurface
        open={resultOpen}
        entry={session.activeEntry}
        liveRegions={session.regions}
        streamingCode={session.streamingCode}
        isStreaming={isStreaming}
        liveState={session.liveState}
        onStateUpdate={session.setLiveState}
        patchedSymbols={session.patchedSymbols}
        pulseKey={session.pulseKey}
        rehydrateKey={session.rehydrateKey}
        canUndo={session.canUndo}
        lang={lang}
        isNative={isNative}
        entries={session.entries}
        onCrossSecond={handleCrossSecond}
        onRefine={handleRefine}
        onRetry={handleRetry}
        onUndo={session.handleUndo}
        onSelectEntry={session.selectEntry}
        onRemoveEntry={session.removeEntry}
        onClose={handleDismiss}
        onToast={(msg) => showToast(msg, "ok")}
      />

      <FormaToast toast={toast} lang={lang} onDismiss={() => setToast(null)} />
    </>
  );
}
