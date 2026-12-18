/** DesktopCompanion — Forma's hand-drawn Trait, portaled above the burn (z-index 80),
 * acting visually in silence (styles, OpenUI drawings, Chrome, Explorer) and speaking ONLY
 * when it cannot understand or perform a request. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as RDragEvent, type FormEvent, type MutableRefObject } from "react";
import { createPortal } from "react-dom";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidPromptMorph } from "@/components/companion/LiquidPromptMorph";
import { followDesktopTrait } from "@/components/companion/followTrait";
import { TraitCompanion } from "@/components/companion/trait/TraitCompanion";
import type { TraitActor } from "@/components/companion/trait/traitActor";
import type { TraitBase, TraitCue, TraitCueKind } from "@/components/companion/trait/traitCues";
import { playSendFx } from "@/components/companion/send/sendFx";
import type { DesktopOpenUiMode } from "./companionAction";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { executeDesktopPrompt, pulseFromRef } from "./companionRunner";
import { CompanionReplyBubble, type CompanionSpeechState, type CompanionSpeechTone } from "./CompanionReplyBubble";
import { desktopHost } from "./fx/burnDirector";
import type { DesktopPhase } from "./useBootPhase";
import type { DesktopFileNode } from "./desktopTypes";
import { buildAttachedSourceContext, DESKTOP_FILE_MIME, desktopFileNodeToFile, resolveDesktopToolContext } from "./desktopTools";

export interface DesktopPromptLaunch { id: number; prompt: string; origin: { x: number; y: number } }
type CompanionSourceSlot = HomeSourceProps & { onFiles?: (files: File[]) => void; sources?: readonly LocalSource[]; excerpts?: readonly SourceExcerpt[] };
export interface DesktopCompanionProps {
  phase: DesktopPhase;
  lang: "fr" | "en";
  initialPrompt?: DesktopPromptLaunch | null;
  onConsumePrompt?: () => void;
  onOpenChromeSearch: (query: string) => void;
  onOpenExplorer: () => void;
  onRunOpenUiPrompt?: (prompt: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId) => void;
  openUiPhase?: "idle" | "think" | "work" | "done" | "error";
  pulseRef?: MutableRefObject<(() => void) | null>;
  avoidRect?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null;
  sourceSlot?: CompanionSourceSlot;
  desktopNodes?: readonly DesktopFileNode[];
  onMountedChange?: (mounted: boolean) => void;
  /** Resting place when no prompt supplied its own origin (native desktop docks it near the pill). */
  homeOrigin?: { readonly x: number; readonly y: number };
  /** Native overlay: keep the full hand-drawn avatar inside safe viewport margins while dragging. */
  nativeSafeBounds?: boolean;
  /** Native cover prewarm: layer is inert and can be clipped to the snapshot rect until open. */
  prewarm?: boolean;
  prewarmClip?: string | null;
}
interface Point { x: number; y: number }
interface Viewport { w: number; h: number }
interface SpeechState { open: boolean; state: CompanionSpeechState; tone: CompanionSpeechTone; text: string; }

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const CHAT_BEAT_MS = 80, GAP = 46, BUBBLE_WIDTH = 310, BUBBLE_EXIT_MS = 240;
const DESKTOP_TRAIT = '[data-testid="desktop-companion-orb"] .trait-body', ORB_SELECTOR = '[data-testid="desktop-companion-orb"]';
const CLOSED_SPEECH: SpeechState = { open: false, state: "ready", tone: "cannot", text: "" };
const NOOP = () => {};

function readViewport(): Viewport { return typeof window === "undefined" ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight }; }
function centerSpot(v: Viewport): Point { return { x: Math.round(v.w / 2), y: Math.round(v.h / 2) }; }
function prefersReduced(): boolean { return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true; }
function livePoint(fallback: Point): Point {
  const body = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(DESKTOP_TRAIT);
  const rect = body?.getBoundingClientRect();
  return rect && (rect.left !== 0 || rect.top !== 0) ? { x: rect.left, y: rect.top } : fallback;
}
function hasDesktopDrag(data: DataTransfer | null): boolean {
  if (!data) return false;
  if (data.files && data.files.length > 0) return true;
  const types = Array.from(data.types ?? []);
  return types.includes(DESKTOP_FILE_MIME) || types.includes("Files");
}

export function DesktopCompanion({
  phase, lang, initialPrompt = null, onConsumePrompt, onOpenChromeSearch, onOpenExplorer, onRunOpenUiPrompt, openUiPhase = "idle", pulseRef, avoidRect = null, sourceSlot, desktopNodes, onMountedChange, homeOrigin, nativeSafeBounds = false, prewarm = false, prewarmClip = null,
}: DesktopCompanionProps) {
  const fr = lang === "fr";
  const [viewport, setViewport] = useState<Viewport>(readViewport);
  const originRef = useRef<Point>(initialPrompt?.origin ?? homeOrigin ?? centerSpot(readViewport()));
  const reduced = useRef(prefersReduced());
  const [base, setBase] = useState<TraitBase>("idle");
  const [cue, setCue] = useState<TraitCue | null>(null);
  const [speech, setSpeech] = useState<SpeechState>(CLOSED_SPEECH);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const actorRef = useRef<TraitActor | null>(null);
  const orbWrapRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replySlotRef = useRef<HTMLDivElement | null>(null);
  const chatSlotRef = useRef<HTMLDivElement | null>(null);
  const cueKey = useRef(0), runId = useRef(0);
  const runAbort = useRef<AbortController | null>(null);
  const speechRef = useRef<SpeechState>(CLOSED_SPEECH);
  speechRef.current = speech;
  const bubblePresent = usePanelPresence(speech.open, BUBBLE_EXIT_MS);
  const chatPresent = usePanelPresence(chatOpen, 400);
  const timers = useRef<number[]>([]);
  const consumed = useRef<number | null>(null);
  const opsRef = useRef({ onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt });
  opsRef.current = { onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt };

  const clearTimers = useCallback(() => { for (const id of timers.current) window.clearTimeout(id); timers.current = []; }, []);
  const after = useCallback((ms: number, fn: () => void) => { const id = window.setTimeout(() => { timers.current = timers.current.filter((t) => t !== id); fn(); }, ms); timers.current.push(id); }, []);
  const fireCue = useCallback((kind: TraitCueKind) => { cueKey.current += 1; setCue({ kind, key: cueKey.current }); }, []);
  const cancelSpeechRun = useCallback(() => { runAbort.current?.abort(); runAbort.current = null; }, []);
  const dismissSpeech = useCallback(() => {
    const cur = speechRef.current;
    if (!cur.open) return;
    setSpeech({ ...cur, open: false });
  }, []);

  const runPrompt = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const id = ++runId.current;
    clearTimers();
    cancelSpeechRun();
    setSpeech((cur) => (cur.open ? { ...cur, open: false } : cur));
    const toolCtx = resolveDesktopToolContext(text, desktopNodes, lang);
    const attachedCtx = buildAttachedSourceContext(sourceSlot?.sources?.length ? sourceSlot.sources : sourceSlot?.composer.sources, sourceSlot?.excerpts?.length ? sourceSlot.excerpts : sourceSlot?.composer.excerpts);
    const extraContext = [toolCtx?.contextBlock, attachedCtx].filter(Boolean).join("\n\n");
    executeDesktopPrompt(text, extraContext, {
      lang,
      isCurrent: () => runId.current === id,
      after,
      setBase,
      fireCue,
      pulseActor: () => pulseFromRef(actorRef),
      showCannot: (replyText, tone = "cannot") => setSpeech({ open: true, state: "ready", tone, text: replyText }),
      setAbort: (ac) => { runAbort.current = ac; },
      ops: opsRef.current,
    });
  }, [after, cancelSpeechRun, clearTimers, desktopNodes, fireCue, lang, sourceSlot]);

  useEffect(() => {
    if (openUiPhase === "think" || openUiPhase === "work") setBase(openUiPhase);
    else if (openUiPhase === "done") { setBase("idle"); fireCue("done"); }
    else if (openUiPhase === "error") { setBase("idle"); fireCue("oops"); }
  }, [openUiPhase, fireCue]);
  useEffect(() => {
    if (!pulseRef) return;
    pulseRef.current = () => { actorRef.current?.pulse(); };
    return () => { pulseRef.current = null; };
  }, [pulseRef]);
  useEffect(() => { const onResize = () => setViewport(readViewport()); window.addEventListener("resize", onResize); return () => window.removeEventListener("resize", onResize); }, []);
  useEffect(() => {
    if (phase !== "leaving") return;
    runId.current += 1; clearTimers(); cancelSpeechRun(); setBase("idle"); setSpeech(CLOSED_SPEECH); setChatOpen(false);
  }, [phase, cancelSpeechRun, clearTimers]);
  useLayoutEffect(() => { onMountedChange?.(true); return () => { onMountedChange?.(false); }; }, [onMountedChange]);
  useEffect(() => () => { runId.current += 1; clearTimers(); runAbort.current?.abort(); runAbort.current = null; }, [clearTimers]);
  useEffect(() => {
    if (phase !== "ready" || !initialPrompt || consumed.current === initialPrompt.id) return;
    consumed.current = initialPrompt.id; opsRef.current.onConsumePrompt?.(); runPrompt(initialPrompt.prompt);
  }, [phase, initialPrompt, runPrompt]);
  useEffect(() => { if (chatOpen) dismissSpeech(); }, [chatOpen, dismissSpeech]);
  useEffect(() => (chatOpen || chatPresent ? followDesktopTrait(DESKTOP_TRAIT, chatSlotRef.current, 430, GAP) : undefined), [chatOpen, chatPresent]);
  useEffect(() => ((speech.open || bubblePresent) && !chatOpen ? followDesktopTrait(DESKTOP_TRAIT, replySlotRef.current, BUBBLE_WIDTH, GAP) : undefined), [speech.open, bubblePresent, chatOpen]);
  useEffect(() => {
    const orb = orbWrapRef.current?.querySelector<HTMLElement>(ORB_SELECTOR);
    if (!orb) return;
    if (dragOver) orb.setAttribute("data-drop-target", "true");
    else orb.removeAttribute("data-drop-target");
  }, [dragOver]);

  useEffect(() => {
    const syncLink = () => {
      if (document.documentElement.dataset.linkActive === "true") { setChatOpen(false); dismissSpeech(); }
    };
    syncLink();
    const mo = new MutationObserver(syncLink);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-link-active"] });
    return () => mo.disconnect();
  }, [dismissSpeech]);

  const toggleChat = useCallback(() => {
    if (phase !== "ready") return;
    if (document.documentElement.dataset.linkActive === "true") {
      setChatOpen(false);
      document.querySelector<HTMLInputElement>(".rp-dock input")?.focus({ preventScroll: true });
      return;
    }
    setChatOpen((open) => !open);
  }, [phase]);
  function submitChat(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = chatText.trim();
    if (!value) return;
    playSendFx(chatInputRef.current);
    const id = ++runId.current;
    clearTimers();
    setSpeech((cur) => (cur.open ? { ...cur, open: false } : cur));
    setChatText("");
    setChatOpen(false);
    after(CHAT_BEAT_MS, () => { if (runId.current === id) runPrompt(value); });
  }
  function handlePaste(event: ReactClipboardEvent<HTMLTextAreaElement>): void {
    if (!sourceSlot?.onPasteImageBytes) return;
    const data = event.clipboardData;
    if (!data.getData("text/plain") && data.files.length > 0) { event.preventDefault(); sourceSlot.composer.onAddFiles(data.files); }
  }
  function attachDroppedFiles(files: File[]): void {
    if (!files.length || !sourceSlot) return;
    if (typeof sourceSlot.onFiles === "function") { sourceSlot.onFiles(files); return; }
    if (typeof DataTransfer === "undefined") return;
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    sourceSlot.composer.onAddFiles(transfer.files);
  }
  function handleDragOver(event: RDragEvent<HTMLDivElement>): void {
    if (!hasDesktopDrag(event.dataTransfer)) return;
    event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragOver(true);
  }
  function handleDragLeave(event: RDragEvent<HTMLDivElement>): void {
    if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragOver(false);
  }
  function handleDrop(event: RDragEvent<HTMLDivElement>): void {
    const data = event.dataTransfer, dropped = Array.from(data.files ?? []);
    const nodeId = typeof data.getData === "function" ? data.getData(DESKTOP_FILE_MIME) : "";
    if (dropped.length === 0 && !hasDesktopDrag(data) && !nodeId) return;
    event.preventDefault(); setDragOver(false);
    if (dropped.length > 0) attachDroppedFiles(dropped);
    else { const node = nodeId ? desktopNodes?.find((item) => item.id === nodeId) : undefined; if (node) attachDroppedFiles([desktopFileNodeToFile(node)]); }
    setChatOpen(true); fireCue("wink");
    after(60, () => chatInputRef.current?.focus({ preventScroll: true }));
  }

  const rawCenter = {
    x: Math.min(Math.max(originRef.current.x, 48), Math.max(48, viewport.w - 48)),
    y: Math.min(Math.max(originRef.current.y, 48), Math.max(48, viewport.h - 88)),
  };
  let center = rawCenter;
  if (avoidRect) {
    const pad = 56;
    const hits = rawCenter.x >= avoidRect.left - pad && rawCenter.x <= avoidRect.right + pad
      && rawCenter.y >= avoidRect.top - pad && rawCenter.y <= avoidRect.bottom + pad;
    if (hits) {
      if (avoidRect.right + 72 <= viewport.w - 48) {
        center = { x: Math.min(viewport.w - 64, Math.round(avoidRect.right + 72)), y: Math.max(88, Math.round(avoidRect.top + 56)) };
      } else if (avoidRect.left - 72 >= 48) {
        center = { x: Math.max(64, Math.round(avoidRect.left - 72)), y: Math.max(88, Math.round(avoidRect.top + 56)) };
      } else {
        center = { x: Math.max(64, viewport.w - 68), y: Math.max(88, viewport.h - 108) };
      }
    }
  }
  const visual = speech.open || bubblePresent || chatOpen || chatPresent ? livePoint(center) : center;
  const place = (width: number) => {
    const half = Math.min(width, Math.max(0, viewport.w - 24)) / 2;
    const minX = half + 12, maxX = Math.max(minX, viewport.w - half - 12);
    const x = Math.min(Math.max(visual.x, minX), maxX), above = visual.y > viewport.h / 2;
    return { x, y: above ? visual.y - GAP : visual.y + GAP, above };
  };
  const replyPos = place(BUBBLE_WIDTH), chatPos = place(430);
  const halo = "0 0 0 8px color-mix(in oklab, var(--signal) 16%, transparent), 0 0 30px 8px color-mix(in oklab, var(--signal) 24%, transparent)";

  return createPortal(
    <div data-testid="desktop-companion-layer" data-prewarm={prewarm ? "true" : undefined}
      inert={phase === "leaving" || prewarm ? true : undefined} aria-hidden={prewarm || undefined}
      style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none", opacity: 1,
        clipPath: prewarm && prewarmClip ? prewarmClip : undefined }}>
      <div className="wd-desktop-companion-bounds" data-native-bounds={nativeSafeBounds ? "true" : undefined} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, pointerEvents: "none", transform: `translate3d(${center.x}px, ${center.y}px, 0)`, transition: reduced.current ? undefined : `transform 420ms ${EASE}` }}>
          <div ref={orbWrapRef} data-drop-target={dragOver ? "true" : undefined} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
            style={{ position: "absolute", left: 0, top: 0, display: "flex", transform: "translate3d(-50%, -50%, 0)", pointerEvents: "none", borderRadius: "50%",
              boxShadow: dragOver ? halo : "0 0 0 0 transparent, 0 0 0 0 transparent", transition: reduced.current ? undefined : `box-shadow 180ms ${EASE}` }}>
            <TraitCompanion base={base} cue={cue} tether="stay" bounds=".wd-desktop-companion-bounds" prewarm={prewarm}
              label={fr ? "Forma — demander sur le bureau" : "Forma — ask on the desktop"} expanded={chatOpen}
              className="fm-companion-trait" testId="desktop-companion-orb" actorRef={actorRef} onActivate={toggleChat} />
          </div>
        </div>
        <div ref={replySlotRef} style={{ position: "absolute", left: 0, top: 0, width: `min(${BUBBLE_WIDTH}px, calc(100vw - 24px))`, pointerEvents: bubblePresent ? "auto" : "none",
          transform: `translate3d(${replyPos.x}px, ${replyPos.y}px, 0) translate(-50%, ${replyPos.above ? "-100%" : "0"})` }}>
          <CompanionReplyBubble open={speech.open && !chatOpen} state={speech.state} tone={speech.tone} text={speech.text}
            above={replyPos.above} lang={lang} onDismiss={dismissSpeech} />
        </div>
        <div ref={chatSlotRef} className="wd-desktop-chat-slot" data-testid="desktop-companion-chat"
          style={{ position: "absolute", left: 0, top: 0, width: "min(92vw, 430px)", pointerEvents: chatOpen ? "auto" : "none",
            transform: `translate3d(${chatPos.x}px, ${chatPos.y}px, 0) translate(-50%, ${chatPos.above ? "-100%" : "0"})` }}>
          <LiquidPromptMorph open={chatOpen} onClose={() => setChatOpen(false)} prompt={chatText} onPromptChange={setChatText}
            onSubmit={submitChat} onPaste={handlePaste} inputRef={chatInputRef} isStreaming={false}
            canSend={Boolean(chatText.trim())} lang={lang} sourceSlot={sourceSlot} showApiPrompt={false}
            onOpenConnectModal={NOOP} onDismissApiPrompt={NOOP} />
        </div>
      </div>
    </div>,
    desktopHost(),
  );
}
