import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type JSX, type RefObject } from "react";
import { createPortal } from "react-dom";
import "@/styles/traitMemes.css";
import { readZoom } from "../trait/avatarZoom";
import { stopActiveMemeAudio, unlockMemeAudio } from "./memeAudio";
import { resolveMemeBrand, type MemeBrand } from "./memeBrands";
import { computeMemeStageBox, type MemeStageBox, type TraitSpot } from "./memeMath";
import { onTraitMeme, setTraitMemeActive, type TraitMemeKind, type TraitMemeRequest } from "./memeTrigger";
import { MogStage } from "./MogStage";
import { SwarmStage } from "./SwarmStage";
import { TungStage } from "./TungStage";

export interface TraitMemeHostProps {
  readonly anchor: RefObject<HTMLElement | null>;
  readonly scope: "home" | "desktop";
  readonly portalTarget?: HTMLElement | null;
}

type MemeExitMode = "natural" | "cancel";
type ActiveMemeRun =
  | { readonly id: number; readonly kind: "mog"; readonly box: MemeStageBox; readonly reduced: boolean; readonly onDone?: () => void }
  | { readonly id: number; readonly kind: "tung"; readonly box: MemeStageBox; readonly reduced: boolean; readonly onDone?: () => void }
  | { readonly id: number; readonly kind: "swarm"; readonly brand: MemeBrand; readonly box: MemeStageBox; readonly reduced: boolean; readonly onDone?: () => void };

const EXIT_MS = 180;
const RING_SLOT_RATIO = (2.79 * 86) / 240;
const MIN_USABLE_VIEWPORT = 120;
const RESIZE_JITTER_PX = 2;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type MemeResizeOutcome =
  | { readonly action: "ignore" }
  | { readonly action: "cancel" }
  | { readonly action: "update"; readonly box: MemeStageBox };

/** Keeps meme runs alive across synthetic/blur resize events and smoothly re-anchors on genuine viewport resizes. */
export function resolveMemeResize(
  kind: TraitMemeKind,
  currentBox: MemeStageBox,
  prevVp: { readonly w: number; readonly h: number },
  nextVp: { readonly w: number; readonly h: number },
  spot: TraitSpot | null,
): MemeResizeOutcome {
  if (nextVp.w < MIN_USABLE_VIEWPORT || nextVp.h < MIN_USABLE_VIEWPORT) return { action: "cancel" };
  if (Math.abs(nextVp.w - prevVp.w) <= RESIZE_JITTER_PX && Math.abs(nextVp.h - prevVp.h) <= RESIZE_JITTER_PX) {
    return { action: "ignore" };
  }
  const fallbackDiameter = currentBox.heroDiameterPx * currentBox.startScale;
  const rawSpot: TraitSpot = spot ?? { cx: currentBox.anchorCx, cy: currentBox.anchorCy, diameter: fallbackDiameter };
  const padX = Math.min(rawSpot.diameter / 2 + 8, nextVp.w / 2);
  const padY = Math.min(rawSpot.diameter / 2 + 8, nextVp.h / 2);
  const nextSpot: TraitSpot = {
    cx: Math.max(padX, Math.min(nextVp.w - padX, rawSpot.cx)),
    cy: Math.max(padY, Math.min(nextVp.h - padY, rawSpot.cy)),
    diameter: rawSpot.diameter,
  };
  return { action: "update", box: computeMemeStageBox(kind, nextSpot, nextVp) };
}

/** Verifies the live Trait host is mounted & laid out without false-rejecting transient opacity or stale draw flags. */
export function isMemeAnchorVisible(host: HTMLElement): boolean {
  if (!host.isConnected || host.closest('[data-desktop-active="true"], [data-prewarm="true"], [data-closing="true"], [data-stage-leaving="true"], [inert], [hidden]')) return false;
  const slotRect = host.querySelector<HTMLElement>(".trait-slot")?.getBoundingClientRect();
  const ringRect = host.querySelector(".trait-ring")?.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const hasRect = Boolean(
    (slotRect && slotRect.width > 4 && slotRect.height > 4)
    || (ringRect && ringRect.width > 4 && ringRect.height > 4)
    || (hostRect.width > 4 && hostRect.height > 4),
  );
  if (!hasRect) return false;
  let el: HTMLElement | null = host;
  while (el && el !== document.body && el !== document.documentElement) {
    const cs = window.getComputedStyle(el);
    if (cs.display === "none") return false;
    el = el.parentElement;
  }
  return true;
}

/** Stable resting diameter from `.trait-slot` (immune to rotation & inhale()), live center from `.trait-ring`. */
function measureTraitSpot(host: HTMLElement): TraitSpot | null {
  const slotRect = host.querySelector<HTMLElement>(".trait-slot")?.getBoundingClientRect();
  const ringRect = host.querySelector(".trait-ring")?.getBoundingClientRect();
  const diameter = slotRect && slotRect.width >= 8
    ? slotRect.width * RING_SLOT_RATIO * readZoom()
    : ringRect && ringRect.width >= 16 ? ringRect.width : 0;
  if (diameter < 8) return null;
  if (ringRect && ringRect.width >= 16) {
    return { cx: ringRect.left + ringRect.width / 2, cy: ringRect.top + ringRect.height / 2, diameter };
  }
  if (!slotRect) return null;
  const bodyRect = host.querySelector<HTMLElement>(".trait-body")?.getBoundingClientRect();
  const useBody = Boolean(bodyRect && (bodyRect.left !== 0 || bodyRect.top !== 0 || (slotRect.left === 0 && slotRect.top === 0)));
  const cx = useBody && bodyRect ? bodyRect.left + bodyRect.width / 2 : slotRect.left + slotRect.width / 2;
  const cy = useBody && bodyRect ? bodyRect.top + bodyRect.height / 2 : slotRect.top + slotRect.height / 2;
  return { cx, cy, diameter };
}

/** Portal host anchoring Chad Mog and Mega Swarm 1:1 onto the live Trait with smooth GPU exit. */
export function TraitMemeHost({ anchor, scope, portalTarget }: TraitMemeHostProps): JSX.Element | null {
  const [run, setRun] = useState<ActiveMemeRun | null>(null);
  const [exitMode, setExitMode] = useState<MemeExitMode | null>(null);
  const runRef = useRef<ActiveMemeRun | null>(null);
  const lastVpRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const closingRef = useRef(false);
  const closeTimerRef = useRef(0);
  const seqRef = useRef(0);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const revealTrait = useCallback((): void => { if (anchor.current) delete anchor.current.dataset.memeActive; }, [anchor]);

  const teardownRun = useCallback((notifyDone: boolean): void => {
    if (closeTimerRef.current) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = 0; }
    stopActiveMemeAudio(80);
    revealTrait();
    const active = runRef.current;
    if (!active) return;
    runRef.current = null;
    closingRef.current = false;
    setTraitMemeActive(false);
    setExitMode(null);
    setRun(null);
    if (notifyDone) active.onDone?.();
  }, [revealTrait]);

  const finishRun = useCallback((mode: MemeExitMode): void => {
    const active = runRef.current;
    if (!active || closingRef.current) return;
    closingRef.current = true;
    if (mode === "cancel") stopActiveMemeAudio(140);
    if (mode === "natural") revealTrait();
    if (active.reduced) { teardownRun(true); return; }
    setExitMode(mode);
    closeTimerRef.current = window.setTimeout(() => { teardownRun(true); }, EXIT_MS);
  }, [revealTrait, teardownRun]);

  const handleNaturalEnd = useCallback((): void => { finishRun("natural"); }, [finishRun]);

  useEffect(() => onTraitMeme((req: TraitMemeRequest) => {
    const host = anchor.current;
    if (!host || host.hasAttribute("data-phenix") || !isMemeAnchorVisible(host)) return false;
    const spot = measureTraitSpot(host);
    if (!spot) return false;
    if (closeTimerRef.current) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = 0; }
    const prevDone = runRef.current?.onDone;
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const box = computeMemeStageBox(req.kind, spot, vp);
    const id = ++seqRef.current;
    const reduced = prefersReducedMotion();
    const next: ActiveMemeRun = req.kind === "swarm"
      ? { id, kind: "swarm", brand: resolveMemeBrand(req.brandId), box, reduced, onDone: req.onDone }
      : req.kind === "tung"
        ? { id, kind: "tung", box, reduced, onDone: req.onDone }
        : { id, kind: "mog", box, reduced, onDone: req.onDone };
    prevDone?.();
    unlockMemeAudio(req.kind);
    host.dataset.memeActive = "true";
    setTraitMemeActive(true);
    lastVpRef.current = vp;
    runRef.current = next;
    closingRef.current = false;
    setExitMode(null);
    setRun(next);
    return true;
  }), [anchor]);

  const activeRunId = run?.id ?? 0;
  useEffect(() => {
    if (!activeRunId) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault();
        finishRun("cancel");
      }
    };
    const onResize = (): void => {
      const active = runRef.current;
      if (!active || closingRef.current) return;
      const nextVp = { w: window.innerWidth, h: window.innerHeight };
      const host = anchor.current;
      const spot = host && host.isConnected ? measureTraitSpot(host) : null;
      const res = resolveMemeResize(active.kind, active.box, lastVpRef.current, nextVp, spot);
      if (res.action === "ignore") return;
      if (res.action === "cancel") { finishRun("cancel"); return; }
      lastVpRef.current = nextVp;
      const updated: ActiveMemeRun = { ...active, box: res.box };
      runRef.current = updated;
      setRun(updated);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("resize", onResize); };
  }, [activeRunId, anchor, finishRun]);

  useEffect(() => () => {
    if (closeTimerRef.current) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = 0; }
    stopActiveMemeAudio(0);
    revealTrait();
    const active = runRef.current;
    if (active) { runRef.current = null; closingRef.current = false; setTraitMemeActive(false); active.onDone?.(); }
  }, [revealTrait]);

  if (!run || typeof document === "undefined") return null;
  const stageUid = `${uid}-${run.id}`;
  const layerStyle = { "--tm-ox": `${run.box.anchorCx}px`, "--tm-oy": `${run.box.anchorCy}px` } as CSSProperties;
  return createPortal(
    <div className="tm-layer" style={layerStyle} data-testid="trait-meme-overlay" data-meme-kind={run.kind} data-meme-scope={scope}
      data-closing={exitMode ? "true" : undefined} data-exit-mode={exitMode ?? undefined}>
      {run.kind === "mog"
        ? <MogStage key={run.id} box={run.box} uid={stageUid} reduced={run.reduced} onComplete={handleNaturalEnd} />
        : run.kind === "tung"
          ? <TungStage key={run.id} box={run.box} uid={stageUid} reduced={run.reduced} onComplete={handleNaturalEnd} />
          : <SwarmStage key={run.id} box={run.box} brand={run.brand} uid={stageUid} reduced={run.reduced} onComplete={handleNaturalEnd} />}
    </div>,
    portalTarget ?? document.body,
  );
}
