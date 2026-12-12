import { ArrowUp, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { getChromeCopy } from "@/components/chromeCopy";
import type { ContextLang } from "@/context/types";
import type { StreamMode } from "@/engine/types";
import { FormaMark } from "@/components/FormaMark";
import { LiquidDockFilters } from "@/components/dock/LiquidDockFilters";
import { DOCK_ANCHORS, clampToViewport, isDockDragEnabled, nearestAnchorId, resolveAnchorTopLeft, type DockAnchorId, type DockPoint, type DockSize } from "@/components/dock/dockAnchors";

export interface CommandDockProps {
  onSubmitPrompt: (prompt: string) => "stream" | "local" | "preserve"; isStreaming: boolean; onStop: () => void;
  mode?: StreamMode; intent: { label: string; hint: string };
  canRefine?: boolean; patchCount?: number; streamPhase?: string;
  sourceAttachButton?: ReactNode; sourceTray?: ReactNode; hasDraftSources?: boolean;
  onDropFiles?: (files: FileList) => void; onPasteInput?: (event: ClipboardEvent<HTMLInputElement>) => void;
  onAtTrigger?: () => void; lang?: ContextLang; selectedCount?: number; onClearSelection?: () => void;
}

type BasePhase = "retracted" | "expanded" | "merging" | "streaming";
type CapsulePhase = BasePhase | "done";
type MergeTarget = "retracted" | "streaming";
interface DragState { pointerId: number; startX: number; startY: number; originX: number; originY: number; x: number; y: number; w: number; h: number; vw: number; vh: number; moved: boolean; }
interface DragBox extends DockSize { vw: number; vh: number; }

const MERGE_MS = 240;
const DONE_MS = 900;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** In-flow Liquid Glass capsule: zero occlusion at rest/expanded; retracts to a pill, expands via click/Cmd-K, detaches the Send orb 8px, merges via a transient goo layer, and drags to magnetic anchors on desktop (>= 520px). */
export function CommandDock({ onSubmitPrompt, isStreaming, onStop, mode, intent, canRefine, patchCount, streamPhase, sourceAttachButton, sourceTray, hasDraftSources = false, onDropFiles, onPasteInput, onAtTrigger, lang = "en", selectedCount = 0, onClearSelection }: CommandDockProps) {
  const [prompt, setPrompt] = useState(""); const [basePhase, setBasePhase] = useState<BasePhase>("retracted");
  const [pendingTarget, setPendingTarget] = useState<MergeTarget>("retracted"); const [done, setDone] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 480px)").matches);
  const [floatPos, setFloatPos] = useState<DockPoint | null>(null); const [anchorId, setAnchorId] = useState<DockAnchorId | "free">("bottom-center");
  const [dragging, setDragging] = useState(false); const [redocking, setRedocking] = useState(false);
  const [snapId, setSnapId] = useState<DockAnchorId | null>(null); const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null); const inputRef = useRef<HTMLInputElement | null>(null);
  const basePhaseRef = useRef<BasePhase>("retracted"); const isStreamingRef = useRef(isStreaming); const prevStreamingRef = useRef(isStreaming);
  const submittedRef = useRef(false); const stopRef = useRef(false); const doneRef = useRef(false); const streamEndedDuringMergeRef = useRef(false);
  const floatPosRef = useRef<DockPoint | null>(null); const anchorRef = useRef<DockAnchorId | "free">("bottom-center");
  const dragRef = useRef<DragState | null>(null); const dragSizeRef = useRef<DockSize | null>(null);
  const mergeTimerRef = useRef<number | null>(null); const doneTimerRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null); const redockTimerRef = useRef<number | null>(null);

  const copy = getChromeCopy(lang);
  const hasText = prompt.trim().length > 0 || hasDraftSources;
  const effectivePhase: CapsulePhase = done ? "done" : basePhase === "merging" ? "merging" : isStreaming || basePhase === "streaming" ? "streaming" : basePhase;
  const selectionPlaceholder = selectedCount > 0 ? (lang === "fr" ? `Que veux-tu modifier sur ${selectedCount === 1 ? "cet élément" : `ces ${selectedCount} éléments`} ?` : `What should change on ${selectedCount === 1 ? "this item" : `these ${selectedCount} items`}?`) : null;
  const intentLabel = selectedCount ? (lang === "fr" ? `Modifier (${selectedCount})` : `Edit (${selectedCount})`) : canRefine ? intent.label : copy.askForma;
  const placeholder = selectionPlaceholder ?? (canRefine ? intent.hint
    : mode === "live" ? (isMobile ? copy.placeholderLiveMobile : copy.placeholderLive) : isMobile ? copy.placeholderInstantMobile : copy.placeholderInstant);
  const statusText = streamPhase?.trim() ? streamPhase : copy.patching;
  const doneText = patchCount && patchCount > 0 ? copy.patchedCount(patchCount) : copy.ready;

  const changeBasePhase = useCallback((phase: BasePhase) => { basePhaseRef.current = phase; setBasePhase(phase); }, []);
  const triggerDone = useCallback(() => {
    if (doneRef.current) return;
    if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    doneRef.current = true; setDone(true);
    doneTimerRef.current = window.setTimeout(() => { doneTimerRef.current = null; doneRef.current = false; setDone(false); submittedRef.current = false; changeBasePhase("retracted"); }, prefersReducedMotion() ? 300 : DONE_MS);
  }, [changeBasePhase]);
  const scheduleStreamFallback = useCallback(() => {
    if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = window.setTimeout(() => { fallbackTimerRef.current = null; if (submittedRef.current && !isStreamingRef.current && !doneRef.current && basePhaseRef.current === "streaming") triggerDone(); }, 1800);
  }, [triggerDone]);
  const mergeTo = useCallback((target: MergeTarget) => {
    setPendingTarget(target); changeBasePhase("merging");
    if (mergeTimerRef.current !== null) window.clearTimeout(mergeTimerRef.current);
    mergeTimerRef.current = window.setTimeout(() => { mergeTimerRef.current = null; const endedDuringMerge = streamEndedDuringMergeRef.current; streamEndedDuringMergeRef.current = false; if (target === "streaming" && endedDuringMerge && submittedRef.current && !doneRef.current) triggerDone(); else if (target === "streaming") { changeBasePhase("streaming"); scheduleStreamFallback(); } else changeBasePhase("retracted"); }, prefersReducedMotion() ? 0 : MERGE_MS);
  }, [changeBasePhase, scheduleStreamFallback, triggerDone]);
  const expand = useCallback(() => {
    if (isStreamingRef.current || doneRef.current) return;
    if (basePhaseRef.current !== "retracted") return;
    changeBasePhase("expanded");
  }, [changeBasePhase]);
  const retract = useCallback((direct = false) => { if (isStreamingRef.current || doneRef.current) return; if (basePhaseRef.current !== "expanded") return; inputRef.current?.blur(); if (direct) { if (mergeTimerRef.current !== null) window.clearTimeout(mergeTimerRef.current); mergeTimerRef.current = null; changeBasePhase("retracted"); return; } mergeTo("retracted"); }, [mergeTo, changeBasePhase]);
  const applyFloat = useCallback((pos: DockPoint | null, anchor: DockAnchorId | "free") => { floatPosRef.current = pos; anchorRef.current = anchor; setFloatPos(pos); setAnchorId(anchor); }, []);
  const handleRedock = useCallback(() => {
    stageRef.current?.removeAttribute("style"); // clear drag-written inline fixed/transform
    setRedocking(true); applyFloat(null, "bottom-center");
    if (redockTimerRef.current !== null) window.clearTimeout(redockTimerRef.current);
    redockTimerRef.current = window.setTimeout(() => { redockTimerRef.current = null; setRedocking(false); }, 80);
  }, [applyFloat]);
  const submitPrompt = useCallback(() => {
    if (isStreamingRef.current) return;
    const value = prompt.trim();
    if (!value && !hasDraftSources) { retract(); return; }
    const result = onSubmitPrompt(value);
    if (result === "preserve") return;
    submittedRef.current = result === "stream";
    stopRef.current = false; streamEndedDuringMergeRef.current = false;
    setPrompt(""); inputRef.current?.blur(); mergeTo(result === "stream" ? "streaming" : "retracted");
  }, [hasDraftSources, onSubmitPrompt, prompt, mergeTo, retract]);
  function handleSubmit(event: FormEvent<HTMLFormElement>): void { event.preventDefault(); submitPrompt(); }
  function handleStop(): void { stopRef.current = true; onStop(); }
  function dismissDone(): void {
    if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    doneTimerRef.current = null; doneRef.current = false; setDone(false); submittedRef.current = false; changeBasePhase("expanded");
  }

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 480px)"); const onChange = (): void => setIsMobile(media.matches);
    onChange(); media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);



  useEffect(() => {
    isStreamingRef.current = isStreaming;
    const prev = prevStreamingRef.current; prevStreamingRef.current = isStreaming;
    if (!prev && isStreaming) { if (basePhaseRef.current === "expanded") changeBasePhase("retracted"); return; }
    if (prev && !isStreaming) {
      if (stopRef.current) { stopRef.current = false; submittedRef.current = false; if (basePhaseRef.current === "streaming") changeBasePhase("retracted"); return; }
      if (submittedRef.current && basePhaseRef.current === "merging") streamEndedDuringMergeRef.current = true;
      if (submittedRef.current && (basePhaseRef.current === "streaming" || basePhaseRef.current === "retracted")) triggerDone();
    }
  }, [isStreaming, changeBasePhase, triggerDone]);

  useEffect(() => {
    if (basePhase !== "expanded") return;
    const raf = window.requestAnimationFrame(() => { if (!isStreamingRef.current) inputRef.current?.focus({ preventScroll: true }); });
    return () => window.cancelAnimationFrame(raf);
  }, [basePhase]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") { retract(); return; }
      if (!((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) return;
      const target = event.target;
      const inInput = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof Element && (target as HTMLElement).isContentEditable);
      if (inInput) return;
      event.preventDefault();
      if (basePhaseRef.current === "retracted") expand(); else if (basePhaseRef.current === "expanded") inputRef.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent): void => { const t = event.target; if (!(t instanceof Element)) return; if (stageRef.current?.contains(t) || t.closest("[data-forma-portal]")) return; retract(true); };
    window.addEventListener("keydown", onKeyDown); window.addEventListener("pointerdown", onPointerDown);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("pointerdown", onPointerDown); };
  }, [expand, retract]);

  useEffect(() => {
    const onResize = (): void => {
      if (dragRef.current) return;
      const floated = floatPosRef.current; if (!floated) return;
      if (!isDockDragEnabled(window.innerWidth)) { handleRedock(); return; }
      const size = dragSizeRef.current; if (!size) return;
      applyFloat(clampToViewport(floated, size, { width: window.innerWidth, height: window.innerHeight }), anchorRef.current);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [applyFloat, handleRedock]);

  useEffect(() => () => { for (const t of [mergeTimerRef, doneTimerRef, fallbackTimerRef, redockTimerRef]) if (t.current !== null) window.clearTimeout(t.current); }, []);

  function onGripPointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!isDockDragEnabled(window.innerWidth)) return;
    const stage = stageRef.current; if (!stage) return;
    const rect = stage.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top, x: rect.left, y: rect.top, w: rect.width, h: rect.height, vw: window.innerWidth, vh: window.innerHeight, moved: false };
    dragSizeRef.current = { width: rect.width, height: rect.height };
    setDragBox({ width: rect.width, height: rect.height, vw: window.innerWidth, vh: window.innerHeight }); setDragging(true); setSnapId(null);
    event.preventDefault(); event.stopPropagation();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is progressive only */ }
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
    const size = { width: drag.w, height: drag.h }; const viewport = { width: drag.vw, height: drag.vh };
    const near = nearestAnchorId({ x: drag.x + drag.w / 2, y: drag.y + drag.h / 2 }, size, viewport);
    if (near === "bottom-center") { handleRedock(); return; }
    if (near) { applyFloat(resolveAnchorTopLeft(near, size, viewport), near); return; }
    applyFloat({ x: drag.x, y: drag.y }, "free");
  }

  const grip = (
    <button type="button" data-testid="forma-dock-grip" aria-label={lang === "fr" ? "Déplacer la commande" : "Drag Forma dock"} className="forma-dock-grip forma-press max-[519px]:hidden"
      onPointerDown={onGripPointerDown} onPointerMove={onGripPointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag}
      onClick={(e) => { e.stopPropagation(); if (e.detail === 0) handleRedock(); }}
      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); if (floatPosRef.current) handleRedock(); }}>
      <span className="forma-grip-dots" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((d) => <i key={d} />)}</span>
    </button>
  );
  const prismMark = (
    <span className="forma-capsule-prism" aria-hidden="true">
      <FormaMark size={14} />
    </span>
  );

  function handleDockDrop(event: DragEvent<HTMLDivElement>): void {
    if (!onDropFiles || event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    onDropFiles(event.dataTransfer.files);
    retract(true);
  }

  return (
    <div onDragOver={(e) => { if (onDropFiles) e.preventDefault(); }} onDrop={handleDockDrop} className="shrink-0 bg-[var(--bg-canvas)] px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 sm:px-5">
      <div className="forma-dock-shell mx-auto flex w-full max-w-[1220px] flex-col items-center gap-1.5">
        {sourceTray}
        <div ref={stageRef} className="forma-capsule-stage" data-testid="forma-liquid-capsule" data-phase={effectivePhase} data-has-text={hasText}
          data-swell={effectivePhase === "done"} data-stream-done={effectivePhase === "done"} data-floating={floatPos !== null} data-dragging={dragging}
          data-redocking={redocking} data-anchor={anchorId} data-merge-to={effectivePhase === "merging" ? pendingTarget : undefined}
          style={floatPos ? { transform: `translate3d(${floatPos.x}px, ${floatPos.y}px, 0)` } : undefined}>
          <LiquidDockFilters />
          <div className="forma-goo-layer" aria-hidden="true"><div className="forma-goo-bar" /><div className="forma-goo-orb" /></div>
          <div className="forma-crisp-layer">
            {effectivePhase === "retracted" ? (
              <div className="forma-glass-bar">{grip}
                <button type="button" className="forma-capsule-pill forma-press whitespace-nowrap"
                  onClick={expand} aria-label={intentLabel} aria-keyshortcuts="Meta+K Control+K">
                  {prismMark}<span>{intentLabel}</span>
                </button>
              </div>
            ) : null}
            {effectivePhase === "expanded" || effectivePhase === "merging" ? (
              <>
                <form className="forma-glass-bar forma-dock" onSubmit={handleSubmit}>{grip}
                  {sourceAttachButton}
                  {selectedCount > 0 && onClearSelection ? (
                    <button type="button" data-testid="forma-selection-chip" onClick={onClearSelection} className="forma-press inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 text-[12px] font-medium text-[var(--accent-fg)]">{selectedCount}<X size={11} strokeWidth={2.2} aria-hidden="true" /></button>
                  ) : null}
                  <input ref={inputRef} value={prompt} onChange={(e) => { const v = e.target.value; setPrompt(v); if (onAtTrigger && /(?:^|\s)@$/.test(v)) onAtTrigger(); }} onPaste={onPasteInput} type="text" enterKeyHint="send" autoComplete="off" spellCheck={false}
                    disabled={effectivePhase === "merging"} placeholder={placeholder} data-testid="space-update" aria-label={intentLabel}
                    className="h-8 min-w-0 flex-1 bg-transparent text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] sm:text-[14.5px]" />
                  <button type="button" data-testid="forma-capsule-close" aria-label={copy.closePrompt} onClick={() => retract()} className="forma-press grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]"><X size={13} strokeWidth={2} aria-hidden="true" /></button>
                </form>
                <button type="button" data-testid="forma-send-orb" data-has-text={hasText} aria-label={copy.sendPrompt} onClick={submitPrompt} disabled={effectivePhase === "merging"} className="forma-send-orb forma-press"><ArrowUp size={18} strokeWidth={2} aria-hidden="true" /></button>
              </>
            ) : null}
            {effectivePhase === "streaming" ? (
              <div className="forma-glass-bar">{grip}<span className="forma-capsule-spinner" aria-hidden="true" /><span className="forma-capsule-status forma-text-sheen">{statusText}</span>
                <button type="button" onClick={handleStop} aria-label="Stop streaming" className="forma-capsule-stop forma-press"><Square size={10} strokeWidth={0} fill="currentColor" aria-hidden="true" />{copy.stop}</button>
              </div>
            ) : null}
            {effectivePhase === "done" ? (
              <div className="forma-glass-bar">{grip}
                <button type="button" className="forma-capsule-done-btn forma-press" onClick={dismissDone} aria-label={doneText}>
                  <svg className="forma-capsule-check" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12.5 L9.5 18 L20 6.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" pathLength={1} /></svg>
                  <span>{doneText}</span>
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
