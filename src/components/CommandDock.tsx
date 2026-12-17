import { formatShortcut } from "@/utils/platformShortcut";
import { ArrowUp, Square, X } from "lucide-react";
import { FormaMark } from "@/components/FormaMark";
import { KbdHint } from "@/components/studio/KbdHint";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { composerDrafts } from "@/engine/composerDrafts";
import { getChromeCopy } from "@/components/chromeCopy";
import type { ContextLang } from "@/context/types";
import type { StreamMode } from "@/engine/types";
import { DOCK_ANCHORS, clampToViewport, isDockDragEnabled, nearestAnchorId, resolveAnchorTopLeft, type DockAnchorId, type DockPoint, type DockSize } from "@/components/dock/dockAnchors";
import { LiquidMergeOverlay } from "@/components/dock/LiquidDockFilters";
import { DockCompanion } from "@/components/companion/DockCompanion";
import { playSendFx } from "@/components/companion/send/sendFx";

export interface CommandDockProps {
  workspaceId: string;
  onSubmitPrompt: (prompt: string) => "stream" | "local" | "preserve"; isStreaming: boolean; onStop: () => void;
  mode?: StreamMode; intent: { label: string; hint: string };
  canRefine?: boolean; partial?: boolean; patchCount?: number; streamPhase?: string; failed?: boolean;
  sourceAttachButton?: ReactNode; sourceTray?: ReactNode; hasDraftSources?: boolean;
  onDropFiles?: (files: FileList) => void; onPasteInput?: (event: ClipboardEvent<HTMLInputElement>) => void;
  onAtTrigger?: () => void; lang?: ContextLang; selectedCount?: number; onClearSelection?: () => void;
}

type BasePhase = "retracted" | "expanded" | "merging";
interface DragState { pointerId: number; startX: number; startY: number; originX: number; originY: number; x: number; y: number; w: number; h: number; vw: number; vh: number; moved: boolean; }
interface DragBox extends DockSize { vw: number; vh: number; }

const MERGE_MS = 300;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** In-flow command. Desktop positions stay optional and the prompt always has a keyboard path. */
export function CommandDock({ workspaceId, onSubmitPrompt, isStreaming, onStop, mode, intent, canRefine, partial, streamPhase, sourceAttachButton, sourceTray, hasDraftSources = false, onDropFiles, onPasteInput, onAtTrigger, lang = "en", selectedCount = 0, onClearSelection }: CommandDockProps) {
  const prompt = useSyncExternalStore(composerDrafts.subscribe, () => composerDrafts.correction(workspaceId).text, () => "");
  const [basePhase, setBasePhase] = useState<BasePhase>("retracted");
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 480px)").matches);
  const [floatPos, setFloatPos] = useState<DockPoint | null>(null); const [anchorId, setAnchorId] = useState<DockAnchorId | "free">("bottom-center");
  const [dragging, setDragging] = useState(false); const [redocking, setRedocking] = useState(false);
  const [snapId, setSnapId] = useState<DockAnchorId | null>(null); const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const [submitted, setSubmitted] = useState<{ prompt: string; key: number } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null); const inputRef = useRef<HTMLInputElement | null>(null);
  const basePhaseRef = useRef<BasePhase>("retracted");
  const focusBack = useRef(false);
  const stopOwned = useRef(false);
  const previousStream = useRef(isStreaming);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const floatPosRef = useRef<DockPoint | null>(null); const anchorRef = useRef<DockAnchorId | "free">("bottom-center");
  const dragRef = useRef<DragState | null>(null);
  const mergeTimerRef = useRef<number | null>(null);
  const redockTimerRef = useRef<number | null>(null);

  const copy = getChromeCopy(lang);
  const dockShortcut = formatShortcut({ mod: true, key: "K" });
  const hasText = prompt.trim().length > 0 || hasDraftSources;
  const effectivePhase = isStreaming ? "streaming" : basePhase;
  const selectionPlaceholder = selectedCount > 0 ? (lang === "fr" ? `Que veux-tu modifier sur ${selectedCount === 1 ? "cet élément" : `ces ${selectedCount} éléments`} ?` : `What should change on ${selectedCount === 1 ? "this item" : `these ${selectedCount} items`}?`) : null;
  const intentLabel = selectedCount ? (lang === "fr" ? `Modifier (${selectedCount})` : `Edit (${selectedCount})`) : intent.label;
  const placeholder = selectionPlaceholder ?? (canRefine ? intent.hint
    : mode === "live" ? (isMobile ? copy.placeholderLiveMobile : copy.placeholderLive) : isMobile ? copy.placeholderInstantMobile : copy.placeholderInstant);
  const updating = /refin|chang|modif/i.test(streamPhase ?? "");
  const repairing = /repair|répar/i.test(streamPhase ?? "");
  const statusText = repairing ? (lang === "fr" ? "Correction…" : "Repairing…")
    : updating ? copy.patching : partial ? (lang === "fr" ? "Déjà modifiable" : "Ready to edit") : (lang === "fr" ? "Génération…" : "Building…");
  const changeBasePhase = useCallback((phase: BasePhase) => {
    if (mergeTimerRef.current !== null) window.clearTimeout(mergeTimerRef.current);
    mergeTimerRef.current = null;
    basePhaseRef.current = phase;
    setBasePhase(phase);
  }, []);
  const expand = useCallback(() => {
    if (isStreaming) { stopButton.current?.focus({ preventScroll: true }); return; }
    changeBasePhase("expanded");
  }, [changeBasePhase, isStreaming]);
  const retract = useCallback((outside = false) => {
    if (basePhaseRef.current !== "expanded") return;
    focusBack.current = !outside;
    if (prefersReducedMotion()) changeBasePhase("retracted");
    else {
      // Both inside and outside dismissals glide smoothly back into the pill.
      changeBasePhase("merging");
      mergeTimerRef.current = window.setTimeout(() => changeBasePhase("retracted"), MERGE_MS);
    }
  }, [changeBasePhase]);
  const applyFloat = useCallback((pos: DockPoint | null, anchor: DockAnchorId | "free") => { floatPosRef.current = pos; anchorRef.current = anchor; setFloatPos(pos); setAnchorId(anchor); }, []);
  const handleRedock = useCallback(() => {
    stageRef.current?.removeAttribute("style"); // clear drag-written inline fixed/transform
    setRedocking(true); applyFloat(null, "bottom-center");
    if (redockTimerRef.current !== null) window.clearTimeout(redockTimerRef.current);
    redockTimerRef.current = window.setTimeout(() => { redockTimerRef.current = null; setRedocking(false); }, prefersReducedMotion() ? 0 : 280);
  }, [applyFloat]);
  function submitPrompt(): void {
    if (isStreaming || basePhaseRef.current !== "expanded") return;
    const value = prompt.trim();
    if (!value && !hasDraftSources) { retract(); return; }
    const result = onSubmitPrompt(value);
    if (result === "preserve") return;
    playSendFx(inputRef.current); // reads the input before React clears it
    setSubmitted((prev) => ({ prompt: value, key: (prev?.key ?? 0) + 1 })); retract();
  }
  function handleSubmit(event: FormEvent<HTMLFormElement>): void { event.preventDefault(); submitPrompt(); }
  function handleStop(): void {
    focusBack.current = true;
    onStop();
  }

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 480px)"); const onChange = (): void => setIsMobile(media.matches);
    onChange(); media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    // The run registry alone decides whether there is anything to stop.
    // An error or abort must never turn into a timer-driven “Ready” badge.
    if (isStreaming) {
      if (basePhase !== "retracted") changeBasePhase("retracted");
      if (focusBack.current) stopButton.current?.focus({ preventScroll: true });
    } else {
      if (basePhase === "expanded") inputRef.current?.focus({ preventScroll: true });
      else if (focusBack.current || (previousStream.current && stopOwned.current && document.activeElement === document.body)) {
        buttonRef.current?.focus({ preventScroll: true });
      }
      stopOwned.current = false;
    }
    focusBack.current = false;
    previousStream.current = isStreaming;
  }, [basePhase, changeBasePhase, isStreaming]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest("[data-forma-portal], [role=dialog]")) return;
      if (event.key === "Escape") {
        if (stageRef.current?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return;
        retract();
        return;
      }
      if (!((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k")) return;
      const target = event.target;
      const inInput = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof Element && (target as HTMLElement).isContentEditable);
      if (inInput) return;
      event.preventDefault();
      if (basePhaseRef.current === "expanded") inputRef.current?.focus({ preventScroll: true });
      else expand();
    };
    const onPointerDown = (event: PointerEvent): void => { const t = event.target; if (!(t instanceof Element)) return; if (stageRef.current?.contains(t) || t.closest("[data-forma-portal]")) return; retract(true); };
    window.addEventListener("keydown", onKeyDown); window.addEventListener("pointerdown", onPointerDown);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("pointerdown", onPointerDown); };
  }, [expand, retract]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !floatPos) return;
    const onResize = (): void => {
      if (dragRef.current) return;
      const floated = floatPosRef.current; if (!floated) return;
      if (!isDockDragEnabled(window.innerWidth)) { handleRedock(); return; }
      const size = { width: stage.offsetWidth, height: stage.offsetHeight };
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const anchor = anchorRef.current;
      const next = anchor === "free" ? clampToViewport(floated, size, viewport) : resolveAnchorTopLeft(anchor, size, viewport);
      if (next.x !== floated.x || next.y !== floated.y) applyFloat(next, anchor);
    };
    onResize();
    // Opening from a corner changes the box even when the viewport is still.
    const observer = new ResizeObserver(onResize);
    observer.observe(stage);
    window.addEventListener("resize", onResize);
    return () => { observer.disconnect(); window.removeEventListener("resize", onResize); };
  }, [applyFloat, handleRedock, floatPos !== null, effectivePhase]);

  useEffect(() => {
    if (basePhase !== "merging") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cancel = () => { if (media.matches) changeBasePhase("retracted"); };
    media.addEventListener("change", cancel);
    return () => media.removeEventListener("change", cancel);
  }, [basePhase, changeBasePhase]);

  useEffect(() => () => {
    for (const t of [mergeTimerRef, redockTimerRef]) if (t.current !== null) window.clearTimeout(t.current);
  }, []);

  function onGripPointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (dragRef.current || !event.isPrimary || event.button !== 0) return;
    if (!isDockDragEnabled(window.innerWidth)) return;
    const stage = stageRef.current; if (!stage) return;
    const rect = stage.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top, x: rect.left, y: rect.top, w: rect.width, h: rect.height, vw: window.innerWidth, vh: window.innerHeight, moved: false };
    setDragBox({ width: rect.width, height: rect.height, vw: window.innerWidth, vh: window.innerHeight }); setDragging(true); setSnapId(null);
    event.preventDefault(); event.stopPropagation();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { dragRef.current = null; setDragBox(null); setDragging(false); }
  }

  function onGripPointerMove(event: ReactPointerEvent<HTMLButtonElement>): void {
    const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX; const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const viewport = { width: window.innerWidth, height: window.innerHeight }; const size = { width: drag.w, height: drag.h };
    const pos = clampToViewport({ x: drag.originX + dx, y: drag.originY + dy }, size, viewport);
    drag.x = pos.x; drag.y = pos.y; drag.vw = viewport.width; drag.vh = viewport.height;
    const stage = stageRef.current;
    if (stage) { stage.style.position = "fixed"; stage.style.left = "0px"; stage.style.top = "0px"; stage.style.zIndex = "60"; stage.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`; }
    setSnapId(nearestAnchorId({ x: pos.x + drag.w / 2, y: pos.y + drag.h / 2 }, size, viewport));
  }

  function finishDrag(event: ReactPointerEvent<HTMLButtonElement>): void {
    const drag = dragRef.current; if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null; setDragging(false); setSnapId(null); setDragBox(null);
    if (!drag.moved) return;
    if (event.type !== "pointerup") {
      const stage = stageRef.current;
      if (stage && floatPosRef.current) stage.style.transform = "translate3d(" + floatPosRef.current.x + "px," + floatPosRef.current.y + "px,0)";
      else stage?.removeAttribute("style");
      return;
    }
    const size = { width: drag.w, height: drag.h }; const viewport = { width: drag.vw, height: drag.vh };
    const near = nearestAnchorId({ x: drag.x + drag.w / 2, y: drag.y + drag.h / 2 }, size, viewport);
    if (near === "bottom-center") { handleRedock(); return; }
    if (near) { applyFloat(resolveAnchorTopLeft(near, size, viewport), near); return; }
    applyFloat({ x: drag.x, y: drag.y }, "free");
  }

  const grip = (
    <button type="button" data-testid="forma-dock-grip" tabIndex={floatPos ? 0 : -1} aria-label={floatPos ? lang === "fr" ? "Recentrer la commande" : "Recenter Forma dock" : lang === "fr" ? "Déplacer la commande" : "Drag Forma dock"} className="forma-dock-grip forma-press max-[519px]:hidden"
      onPointerDown={onGripPointerDown} onPointerMove={onGripPointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}
      onClick={(e) => { e.stopPropagation(); if (e.detail === 0) handleRedock(); }}
      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); if (floatPosRef.current) handleRedock(); }}>
      <span className="forma-grip-dots" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((d) => <i key={d} />)}</span>
    </button>
  );
  function handleDockDrop(event: DragEvent<HTMLDivElement>): void {
    if (!onDropFiles || event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    onDropFiles(event.dataTransfer.files);
    retract(true);
  }

  return (
    <div onDragOver={(e) => { if (onDropFiles) e.preventDefault(); }} onDrop={handleDockDrop} className="min-w-0 max-w-full shrink-0 overflow-x-clip bg-[var(--bg-canvas)] px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-5">
      <div className="forma-dock-shell mx-auto flex w-full max-w-[1220px] min-w-0 flex-col items-center gap-1.5">
        {sourceTray}
        <div ref={stageRef} className="forma-capsule-stage" data-testid="forma-liquid-capsule" data-phase={effectivePhase} data-has-text={hasText}
          data-floating={floatPos !== null} data-dragging={dragging}
          data-redocking={redocking} data-anchor={anchorId}
          style={floatPos ? { transform: `translate3d(${floatPos.x}px, ${floatPos.y}px, 0)` } : undefined}>
          <DockCompanion workspaceId={workspaceId} isStreaming={isStreaming} streamPhase={streamPhase} lang={lang} submitted={submitted} onActivate={expand} />
          <div className="forma-crisp-layer min-w-0 max-w-full">
            {effectivePhase === "merging" ? <LiquidMergeOverlay /> : null}
            {effectivePhase === "retracted" || effectivePhase === "merging" ? (
              <button ref={buttonRef} type="button" className="forma-glass-bar forma-capsule-pill forma-press whitespace-nowrap"
                onClick={expand} aria-label={intentLabel} title={`${intentLabel} (${dockShortcut})`} aria-keyshortcuts="Meta+K Control+K">
                <FormaMark size={14} />
                <span>{intentLabel}</span>
                <KbdHint shortcut={{ mod: true, key: "K" }} />
              </button>
            ) : null}
            {effectivePhase === "expanded" ? (
              <>
                <form className="forma-glass-bar forma-dock min-w-0 max-w-full overflow-hidden" onSubmit={handleSubmit}>{floatPos && grip}
                  {sourceAttachButton}
                  {selectedCount > 0 && onClearSelection ? (
                    <button type="button" data-testid="forma-selection-chip" aria-label={lang === "fr" ? "Effacer la sélection" : "Clear selection"} onClick={onClearSelection} className="forma-press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 text-[12px] font-medium tabular-nums text-[var(--accent-fg)]">{selectedCount}<X size={11} strokeWidth={2.2} aria-hidden="true" /></button>
                  ) : null}
                  <input ref={inputRef} value={prompt} onChange={(e) => { const v = e.target.value; composerDrafts.setCorrection(workspaceId, v); if (onAtTrigger && /(?:^|\s)@$/.test(v)) onAtTrigger(); }} onPaste={onPasteInput} type="text" enterKeyHint="send" autoComplete="off" spellCheck={false}
                    placeholder={placeholder} data-testid="space-update" aria-label={intentLabel}
                    className="h-11 w-0 min-w-0 flex-1 bg-transparent text-[14px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] max-sm:text-[16px]" />
                  <button type="button" data-testid="forma-capsule-close" title={`${copy.closePrompt} (Esc)`} aria-label={copy.closePrompt} onClick={() => retract()} className="forma-press grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]"><X size={13} strokeWidth={2} aria-hidden="true" /></button>
                </form>
                <button type="button" data-testid="forma-send-orb" data-has-text={hasText} title={copy.sendPrompt} aria-label={copy.sendPrompt} onClick={submitPrompt} disabled={!hasText} className="forma-send-orb forma-send-spin forma-press"><ArrowUp size={18} strokeWidth={2.1} aria-hidden="true" /></button>
              </>
            ) : null}
            {effectivePhase === "streaming" ? (
              <div className="forma-glass-bar">{floatPos && grip}
                <span className="forma-capsule-status forma-text-sheen" role="status" data-testid={partial ? "stream-partial" : undefined}>{statusText}</span>
                <button ref={stopButton} type="button" onClick={handleStop} onFocus={() => { stopOwned.current = true; }}
                  onBlur={() => { stopOwned.current = false; }} aria-label={copy.stop} className="forma-capsule-stop forma-press">
                  <span className="forma-stop-breathe inline-flex h-4 w-4 items-center justify-center rounded-[5px] bg-[var(--prism-warm-soft)] text-[var(--prism-warm)]" aria-hidden="true">
                    <Square size={9} strokeWidth={0} fill="currentColor" />
                  </span>
                  {copy.stop}
                </button>
              </div>
            ) : null}
          </div>
        </div>
        {dragging && dragBox ? DOCK_ANCHORS.map((anchor) => {
          const tl = resolveAnchorTopLeft(anchor.id, { width: dragBox.width, height: dragBox.height }, { width: dragBox.vw, height: dragBox.vh });
          return <div key={anchor.id} className="forma-dock-snap-guide" data-active={snapId === anchor.id} style={{ left: tl.x, top: tl.y, width: dragBox.width, height: dragBox.height }} />;
        }) : null}
      </div>
    </div>
  );
}
