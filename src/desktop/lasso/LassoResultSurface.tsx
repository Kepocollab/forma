/* Live OpenUI result surface for Forma "Tracé" — anti-occlusion placement, in-place patch, Actions, Refine & Undo. */
import { Renderer } from "@openuidev/react-lang";
import { ArrowUp, Bookmark, Check, Code2, Link2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { detectWebTaskbarBottom } from "@/components/companion/trait/traitBounds";
import { usePanelPresence } from "@/components/studio/Popup";
import { preloadSavedCreationChunks, saveOverlayRichCreation } from "@/desktop/creationsBridge";
import { formatActionFollowUpPrompt } from "@/desktop/desktopOpenUiActions";
import { OpenUiCodeSheet } from "@/desktop/OpenUiCodeSheet";
import { openExternalUrl } from "@/engine/externalUrl";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { applyStateOverridesToCode, dispatchAction, type FormaActionEvent } from "@/hooks/sessionHelpers";
import { detectCurrency } from "@/openui/components/outils/cadre/outilKit";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { patchClass, PatchHighlightProvider } from "@/openui/patchHighlight";
import { computeLassoSurfacePlacement, shiftRectIntoSafeBounds } from "./lassoGeometry";
import { LassoHistoryRail } from "./LassoHistoryRail";
import { computeMobileSheetLayout, lassoLibrary, parseSurfaceHeaderMeta, unionLassoRegions } from "./lassoSessionHelpers";
import type { LassoCaptureEntry, LassoPlacement, LassoRegionCapture, LassoViewport } from "./lassoTypes";
import { useLassoSurfaceDrag, type LassoDragPos } from "./useLassoSurfaceDrag";

export interface LassoResultSurfaceProps {
  readonly open: boolean; readonly entry: LassoCaptureEntry | null; readonly liveRegions?: readonly LassoRegionCapture[];
  readonly streamingCode: string; readonly isStreaming: boolean;
  readonly liveState: Record<string, unknown>; readonly onStateUpdate: (next: Record<string, unknown>) => void;
  readonly patchedSymbols: ReadonlySet<string>; readonly pulseKey: number; readonly rehydrateKey: number; readonly canUndo: boolean;
  readonly lang: "fr" | "en"; readonly isNative: boolean; readonly entries: readonly LassoCaptureEntry[];
  readonly onCrossSecond: () => void; readonly onRefine: (instruction: string) => void; readonly onRetry?: () => void;
  readonly onUndo: () => void; readonly onSelectEntry: (id: string) => void; readonly onRemoveEntry: (id: string) => void;
  readonly onClose: () => void; readonly onToast?: (msg: string) => void;
}
export interface LassoActionDeps {
  readonly lang: "fr" | "en"; readonly onToast?: (msg: string) => void;
  readonly onRefine: (instruction: string) => void; readonly openUrl?: (url: string) => void;
}

const SURFACE_EXIT_MS = 220, UNDO_EXIT_MS = 180, MOBILE_MAX_W = 639, DEFAULT_PANEL_W = 440, RAIL_RESERVE_PX = 40;
const readViewport = (): LassoViewport =>
  typeof window === "undefined" ? { vw: 1280, vh: 800 } : { vw: window.innerWidth || 1280, vh: window.innerHeight || 800 };

/** Routes OpenUI `@Actions` (`@CopySummary`, `@PatchSurface`, `open_url`, `continue_conversation`) for Lasso surfaces. */
export function dispatchLassoAction(event: FormaActionEvent, deps: LassoActionDeps): void {
  dispatchAction(event, {
    lang: deps.lang,
    notify: deps.onToast,
    openUrl: deps.openUrl ?? ((url) => { void openExternalUrl(url); }),
    patchSurface: ({ patchId, label, instruction }) => {
      const next = (instruction || label || patchId).trim();
      if (next) deps.onRefine(next);
    },
    continueConversation: ({ prompt, context }) => {
      const next = formatActionFollowUpPrompt(prompt, context).trim();
      if (next) deps.onRefine(next);
    },
  });
}

export function computeLassoCardBox(
  regions: readonly LassoRegionCapture[], viewport: LassoViewport, opts: { readonly isNative: boolean; readonly hasRail: boolean },
): LassoPlacement & { readonly railReserve: number; readonly safeTop: number; readonly safeBottom: number } {
  const safeTop = opts.isNative ? 16 : 62, safeBottom = opts.isNative ? 82 : 66, railReserve = opts.hasRail ? RAIL_RESERVE_PX : 0;
  const panelH = Math.min(540, Math.max(240, viewport.vh - safeTop - safeBottom - railReserve));
  const anchor = unionLassoRegions(regions) ?? { x: Math.round(viewport.vw / 2) - 12, y: Math.round(viewport.vh / 2) - 12, w: 24, h: 24 };
  const p = computeLassoSurfacePlacement(anchor, { w: DEFAULT_PANEL_W, h: panelH }, viewport, { top: safeTop, bottom: safeBottom, left: 16, right: 16 });
  return { ...p, railReserve, safeTop, safeBottom };
}

const EMPTY_REGIONS: readonly LassoRegionCapture[] = [];

/** Floating OpenUI card paired with an active Lasso capture, preserving 0 px occlusion & 0 px patch jump. */
export function LassoResultSurface({
  open, entry, liveRegions = EMPTY_REGIONS, streamingCode, isStreaming, liveState, onStateUpdate, patchedSymbols, pulseKey,
  rehydrateKey, canUndo, lang, isNative, entries, onCrossSecond, onRefine, onRetry, onUndo,
  onSelectEntry, onRemoveEntry, onClose, onToast,
}: LassoResultSurfaceProps) {
  const present = usePanelPresence(open, SURFACE_EXIT_MS);
  const undoPresent = usePanelPresence(canUndo, UNDO_EXIT_MS);
  const liveCode = isStreaming && streamingCode.trim() ? streamingCode : (entry?.code ?? streamingCode);
  const sourceRegions = liveRegions.length > 0 ? liveRegions : (entry?.regions ?? EMPTY_REGIONS);
  const [displayedEntry, setDisplayedEntry] = useState<LassoCaptureEntry | null>(entry);
  const [displayedCode, setDisplayedCode] = useState(() => (open ? liveCode : ""));
  const [displayedRegions, setDisplayedRegions] = useState<readonly LassoRegionCapture[]>(() => (open ? sourceRegions : EMPTY_REGIONS));
  const [viewport, setViewport] = useState<LassoViewport>(readViewport);
  const [dragPos, setDragPos] = useState<LassoDragPos | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [refineText, setRefineText] = useState("");
  const [renderKey, setRenderKey] = useState(0);

  const stackRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const savedIdsRef = useRef<Map<string, string>>(new Map());
  const savedTimerRef = useRef<number | null>(null);
  const actionsRoving = useRovingHighlight(".lasso-icon-btn:not(:disabled)");
  const initialStateRef = useRef<Record<string, unknown>>(entry?.state ?? liveState);
  const prevEntryIdRef = useRef<string | null>(entry?.id ?? null);
  const seenEntryIdsRef = useRef<Set<string>>(new Set(entry ? [entry.id] : []));
  const prevRehydrateKeyRef = useRef(rehydrateKey);
  const wasStreamingRef = useRef(isStreaming);

  if (entry && entry !== displayedEntry) setDisplayedEntry(entry);
  if (open && liveCode.trim() && liveCode !== displayedCode) setDisplayedCode(liveCode);
  if (open && sourceRegions.length > 0 && sourceRegions !== displayedRegions) setDisplayedRegions(sourceRegions);
  useEffect(() => {
    if (!present && !open) { setDisplayedEntry(null); setDisplayedCode(""); setDisplayedRegions(EMPTY_REGIONS); }
  }, [present, open]);
  useEffect(() => { if (!open) setCodeOpen(false); }, [open]);
  useEffect(() => () => { if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current); }, []);

  const activeEntry = open ? entry : (displayedEntry ?? entry);
  const activeCode = open ? liveCode : (displayedCode || liveCode);
  const placementRegions = open
    ? (sourceRegions.length > 0 ? sourceRegions : displayedRegions)
    : (displayedRegions.length > 0 ? displayedRegions : (activeEntry?.regions ?? EMPTY_REGIONS));
  useEffect(() => { if (activeCode.trim()) preloadSavedCreationChunks(activeCode); }, [activeCode]);

  useEffect(() => {
    const nextId = activeEntry?.id ?? null;
    const prevId = prevEntryIdRef.current;
    const entrySwitched = nextId !== prevId;
    const streamSettled = entrySwitched && nextId !== null && !isStreaming && wasStreamingRef.current && !seenEntryIdsRef.current.has(nextId);
    const rehydrated = rehydrateKey !== prevRehydrateKeyRef.current;
    if ((entrySwitched && !streamSettled) || rehydrated) {
      initialStateRef.current = entrySwitched ? (activeEntry?.state ?? liveState) : liveState;
      setRenderKey((k) => k + 1);
      if (entrySwitched) { setDragPos(null); setSavedFeedback(false); if (savedTimerRef.current !== null) { window.clearTimeout(savedTimerRef.current); savedTimerRef.current = null; } }
    } else if (streamSettled) setDragPos(null);
    if (nextId !== null) seenEntryIdsRef.current.add(nextId);
    prevEntryIdRef.current = nextId;
    prevRehydrateKeyRef.current = rehydrateKey;
    wasStreamingRef.current = isStreaming;
  }, [activeEntry?.id, activeEntry?.state, rehydrateKey, liveState, isStreaming]);

  const isMobile = viewport.vw <= MOBILE_MAX_W, hasRail = entries.length >= 2;
  const taskbarBottom = !isNative ? detectWebTaskbarBottom() : 0;
  const hasTaskbar = taskbarBottom > 0;
  const placement = useMemo(
    () => computeLassoCardBox(placementRegions, viewport, { isNative, hasRail }),
    [placementRegions, viewport, isNative, hasRail],
  );
  const { safeTop, safeBottom, railReserve } = placement;
  const pos = dragPos ?? { x: placement.x, y: placement.y };
  const surfaceMaxH = Math.max(140, Math.min(540, (dragPos ? viewport.vh - pos.y - safeBottom : placement.h) - railReserve));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      const nextVp = readViewport();
      setViewport(nextVp);
      setDragPos((cur) => {
        if (!cur || nextVp.vw <= MOBILE_MAX_W) return null;
        return shiftRectIntoSafeBounds(
          { x: cur.x, y: cur.y, w: cardRef.current?.offsetWidth || DEFAULT_PANEL_W, h: cardRef.current?.offsetHeight || surfaceMaxH },
          nextVp, { top: safeTop, bottom: safeBottom + railReserve, left: 12, right: 12 },
        );
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [safeTop, safeBottom, railReserve, surfaceMaxH]);

  const { dragging, onHeadPointerDown } = useLassoSurfaceDrag({
    stackRef, cardRef, isMobile, pos, fallbackW: placement.w, fallbackH: surfaceMaxH,
    viewport, safeTop, safeBottom, railReserve, onCommit: setDragPos,
  });

  const fr = lang === "fr";
  const headerMeta = useMemo(() => parseSurfaceHeaderMeta(activeCode), [activeCode]);
  const title = headerMeta?.title || activeEntry?.label?.trim() || (fr ? "Tracé" : "Trace");
  const inspectedCode = useMemo(
    () => (isStreaming ? activeCode : applyStateOverridesToCode(activeCode, liveState)),
    [isStreaming, activeCode, liveState],
  );
  const host = useMemo<FormaHost>(() => ({
    workspaceId: activeEntry ? `lasso-${activeEntry.id}` : "lasso",
    lang, currency: detectCurrency(activeCode, lang), prompt: title,
    run: isStreaming ? { status: "running" } : null, progress: null,
    stop: onClose, regenerate: onRetry ?? (() => undefined), readOnly: false,
  }), [activeEntry, lang, activeCode, title, isStreaming, onClose, onRetry]);

  const handleAction = useCallback((event: FormaActionEvent) => {
    dispatchLassoAction(event, { lang, onToast, onRefine });
  }, [lang, onToast, onRefine]);

  const handleSave = useCallback(() => {
    if (!inspectedCode.trim()) return;
    saveOverlayRichCreation({ title, el: cardRef.current, code: inspectedCode, state: liveState, savedIds: savedIdsRef.current });
    setSavedFeedback(true);
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => { savedTimerRef.current = null; setSavedFeedback(false); }, 1600);
    onToast?.(fr ? "Enregistré dans Créations" : "Saved to Creations");
  }, [inspectedCode, title, liveState, onToast, fr]);

  const handleRefineSubmit = useCallback((e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = refineText.trim();
    if (!trimmed || isStreaming) return;
    setRefineText("");
    onRefine(trimmed);
  }, [refineText, isStreaming, onRefine]);

  if (!present || (!activeCode.trim() && !isStreaming)) return null;

  const closing = !open, isCross = placementRegions.length === 2;
  const pulse = patchClass(pulseKey > 0 && patchedSymbols.size > 0, pulseKey);
  const crossLabel = fr ? "Croiser une 2ᵉ zone" : "Cross a 2nd region";
  const codeLabel = fr ? "Voir le code OpenUI" : "Inspect OpenUI code";
  const saveLabel = fr ? "Enregistrer dans Créations" : "Save to Saved";
  const closeLabel = fr ? "Fermer" : "Close";
  const hideSurfaceHeader = Boolean(headerMeta && !headerMeta.hasAction);
  const hideSurfaceTitle = Boolean(headerMeta?.hasAction);
  const rail = <LassoHistoryRail entries={entries} activeId={activeEntry?.id ?? null} lang={lang} onSelect={onSelectEntry} onRemove={onRemoveEntry} />;
  const mobileLayout = isMobile
    ? computeMobileSheetLayout(placementRegions, viewport, { isNative, hasTaskbar, taskbarBottom })
    : null;
  const stackStyle = mobileLayout
    ? { ...(mobileLayout.top ? { top: mobileLayout.top } : {}), ...(mobileLayout.bottom ? { bottom: mobileLayout.bottom } : {}) }
    : {
        position: "fixed" as const, left: `${pos.x}px`, top: `${pos.y}px`, width: `${placement.w}px`,
        display: "flex", flexDirection: "column" as const, pointerEvents: "none" as const,
      };
  const surfaceStyle = mobileLayout ? { maxHeight: mobileLayout.maxHeight } : { maxHeight: `${surfaceMaxH}px` };

  return (
    <div className="lasso-surface-wrap" data-testid="lasso-surface-wrap" data-cross={isCross ? "true" : undefined} data-closing={closing ? "true" : undefined} data-has-taskbar={hasTaskbar ? "true" : undefined} inert={closing}>
      <div ref={stackRef} className="lasso-surface-stack" data-has-taskbar={hasTaskbar ? "true" : undefined} style={stackStyle}>
        <section
          ref={cardRef} aria-label={title} data-testid="lasso-result-surface" style={surfaceStyle}
          data-closing={closing ? "true" : undefined} data-dragging={dragging ? "true" : undefined}
          data-side={mobileLayout ? mobileLayout.side : placement.side} data-lasso-chrome="true" data-native-hit="true" inert={closing}
          className={`lasso-surface${pulse ? ` ${pulse}` : ""}`}
        >
          <header className="lasso-surface-head" onPointerDown={onHeadPointerDown}>
            <div className="lasso-surface-heading">
              <h2 className="lasso-surface-title">{title}</h2>
              {headerMeta?.badge ? <span className="lasso-surface-badge">{headerMeta.badge}</span> : null}
            </div>
            <div ref={actionsRoving.containerRef} className="lasso-surface-actions forma-roving-host"
              onPointerMove={actionsRoving.onPointerMove} onPointerLeave={actionsRoving.onPointerLeave}
              onFocusCapture={actionsRoving.onFocusCapture} onBlurCapture={actionsRoving.onBlurCapture}>
              <RovingPill style={actionsRoving.pillStyle} className="lasso-action-pill" />
              <button type="button" data-testid="lasso-surface-cross" aria-label={crossLabel} title={crossLabel} onClick={onCrossSecond} className="lasso-icon-btn forma-press"><Link2 size={14} strokeWidth={1.9} aria-hidden="true" /></button>
              <button type="button" data-testid="lasso-surface-code" aria-label={codeLabel} title={codeLabel} aria-pressed={codeOpen} onClick={() => setCodeOpen((v) => !v)} className="lasso-icon-btn forma-press"><Code2 size={14} strokeWidth={1.9} aria-hidden="true" /></button>
              <button type="button" data-testid="lasso-surface-save" aria-label={saveLabel} title={saveLabel} data-copied={savedFeedback ? "true" : undefined} onClick={handleSave} disabled={isStreaming || !inspectedCode.trim()} className="lasso-icon-btn forma-press">
                <span className="forma-copy-icon lasso-save-icon" aria-hidden="true">
                  <Bookmark size={14} strokeWidth={1.9} className="forma-copy-glyph" />
                  <Check size={14} strokeWidth={2.2} className="forma-check-glyph" />
                </span>
              </button>
              <button type="button" data-testid="lasso-surface-close" aria-label={closeLabel} title={closeLabel} onClick={onClose} className="lasso-icon-btn forma-press"><X size={14} strokeWidth={2} aria-hidden="true" /></button>
            </div>
          </header>

          <div className="lasso-surface-body" data-hide-surface-header={hideSurfaceHeader ? "true" : undefined} data-hide-surface-title={hideSurfaceTitle ? "true" : undefined}>
            <FormaHostContext.Provider value={host}>
              <PatchHighlightProvider patchedSymbols={patchedSymbols} pulseKey={pulseKey}>
                <Renderer key={renderKey} library={lassoLibrary} response={activeCode} isStreaming={isStreaming}
                  initialState={initialStateRef.current} publishObservability={false} onAction={handleAction} onStateUpdate={onStateUpdate} />
              </PatchHighlightProvider>
            </FormaHostContext.Provider>
          </div>

          <footer className="lasso-surface-foot">
            <form className="lasso-refine-form" onSubmit={handleRefineSubmit}>
              <input
                type="text" data-testid="lasso-refine-input" value={refineText} onChange={(e) => setRefineText(e.target.value)}
                placeholder={fr ? "Affiner cette interface…" : "Refine this interface…"} aria-label={fr ? "Affiner cette interface" : "Refine this interface"}
                disabled={isStreaming} className="forma-field-flat lasso-refine-input"
              />
              <button type="submit" data-testid="lasso-refine-submit" aria-label={fr ? "Appliquer" : "Apply"}
                disabled={isStreaming || !refineText.trim()}
                className="lasso-icon-btn forma-press !bg-[var(--accent)] !text-[var(--accent-fg)]">
                <ArrowUp size={14} strokeWidth={2.1} aria-hidden="true" />
              </button>
            </form>
            {undoPresent ? (
              <button type="button" data-testid="lasso-undo-btn" data-closing={!canUndo ? "true" : undefined} inert={!canUndo} onClick={onUndo} className="lasso-undo-btn forma-press">
                <Undo2 size={13} strokeWidth={2} aria-hidden="true" /><span>{fr ? "Annuler" : "Undo"}</span>
              </button>
            ) : null}
          </footer>
          {isMobile ? rail : null}
        </section>
        {!isMobile ? rail : null}
      </div>

      <OpenUiCodeSheet open={codeOpen && open} code={inspectedCode} streaming={isStreaming} state={liveState} lang={lang} onClose={() => setCodeOpen(false)} onRequestOpen={setCodeOpen} />
    </div>
  );
}
