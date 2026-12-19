/** DesktopCompanion — Forma's hand-drawn Trait, portaled above the burn (z-index 80),
 * acting visually in silence (styles, OpenUI drawings, Chrome, Explorer) and speaking ONLY
 * when it cannot understand or perform a request. */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as RDragEvent, type FormEvent, type MutableRefObject } from "react";
import { createPortal } from "react-dom";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup";
import type { LiquidPromptMorphProps } from "@/components/companion/LiquidPromptMorph";
import { followDesktopTrait } from "@/components/companion/followTrait";
import { TraitCompanion } from "@/components/companion/trait/TraitCompanion";
import type { TraitActor } from "@/components/companion/trait/traitActor";
import { TraitSendActor } from "@/components/companion/trait/traitSendActor";
import type { TraitBase, TraitCue, TraitCueKind } from "@/components/companion/trait/traitCues";
import { playSendFx } from "@/components/companion/send/sendFx";
import { computeActorSafeMargins, prewarmDrawActor, readCompanionSpot } from "@/openui/components/outils/cadre/traitHandoff";
import { clampSpotToViewport, isAnyDrawActive, readHomeStackCenter, resolveCompanionCenter } from "./companionOrigin";
import { computeCompanionSlotPos, resolveDockedCompanionSpot, type DesktopAvoidBox } from "./desktopLayout";
import type { DesktopOpenUiMode } from "./companionAction"; import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart } from "@/engine/types";
import { CompanionReplyBubble, type CompanionSpeechState, type CompanionSpeechTone } from "./CompanionReplyBubble";
import { desktopHost } from "./fx/burnDirector";
import type { DesktopPhase } from "./useBootPhase";
import type { DesktopFileNode } from "./desktopTypes";
import "@/styles/companion.css";

const DESKTOP_FILE_MIME = "application/x-forma-desktop-file";
let liquidPromptPromise: Promise<typeof import("@/components/companion/LiquidPromptMorph")> | null = null;
const loadLiquidPrompt = () => (liquidPromptPromise ??= import("@/components/companion/LiquidPromptMorph"));
const LazyLiquidPromptMorph = lazy(() => loadLiquidPrompt().then((m) => ({
  default: function MountedLiquidPromptMorph(props: LiquidPromptMorphProps) {
    const [ready, setReady] = useState(false);
    useEffect(() => { const raf = window.requestAnimationFrame(() => setReady(true)); return () => window.cancelAnimationFrame(raf); }, []);
    return <m.LiquidPromptMorph {...props} open={props.open && ready} />;
  },
})));

export interface DesktopPromptLaunch { id: number; prompt: string; origin: { x: number; y: number } }
type CompanionSourceSlot = HomeSourceProps & { onFiles?: (files: File[]) => void; sources?: readonly LocalSource[]; excerpts?: readonly SourceExcerpt[] };
export interface DesktopCompanionProps {
  phase: DesktopPhase; lang: "fr" | "en"; initialPrompt?: DesktopPromptLaunch | null; onConsumePrompt?: () => void;
  onOpenChromeSearch: (query: string) => void; onOpenExplorer: () => void;
  onRunOpenUiPrompt?: (prompt: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[]) => void;
  onRoutingChange?: (prompt: string | null) => void; cancelRef?: MutableRefObject<(() => void) | null>;
  openUiPhase?: "idle" | "think" | "work" | "done" | "error"; hasActiveSurface?: boolean; activeSurfaceCodeRef?: MutableRefObject<(() => string) | null>; pulseRef?: MutableRefObject<(() => void) | null>;
  avoidRect?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null;
  windowRects?: readonly DesktopAvoidBox[];
  sourceSlot?: CompanionSourceSlot; desktopNodes?: readonly DesktopFileNode[]; onMountedChange?: (mounted: boolean) => void;
  homeOrigin?: { readonly x: number; readonly y: number }; nativeSafeBounds?: boolean;
  prewarm?: boolean; prewarmClip?: string | null; handoff?: boolean;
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
  phase, lang, initialPrompt = null, onConsumePrompt, onOpenChromeSearch, onOpenExplorer, onRunOpenUiPrompt, onRoutingChange, cancelRef, openUiPhase = "idle", hasActiveSurface = false, activeSurfaceCodeRef, pulseRef, avoidRect = null, windowRects, sourceSlot, desktopNodes, onMountedChange, homeOrigin, nativeSafeBounds = false, prewarm = false, prewarmClip = null, handoff = false,
}: DesktopCompanionProps) {
  const fr = lang === "fr";
  const [viewport, setViewport] = useState<Viewport>(readViewport);
  const originRef = useRef<Point>(homeOrigin ?? initialPrompt?.origin ?? centerSpot(readViewport()));
  if (homeOrigin) originRef.current = homeOrigin;
  else if (initialPrompt?.origin) originRef.current = initialPrompt.origin;
  const reduced = useRef(prefersReduced());
  const [leavingSpot, setLeavingSpot] = useState<Point | null>(null);
  const [base, setBase] = useState<TraitBase>("idle"), [cue, setCue] = useState<TraitCue | null>(null);
  const [speech, setSpeech] = useState<SpeechState>(CLOSED_SPEECH);
  const [chatOpen, setChatOpen] = useState(false), [chatMounted, setChatMounted] = useState(false), [chatText, setChatText] = useState("");
  const [dragOver, setDragOver] = useState(false), [linkActive, setLinkActive] = useState(false), [linkDockOpen, setLinkDockOpen] = useState(true);
  const actorRef = useRef<TraitActor | null>(null), orbWrapRef = useRef<HTMLDivElement | null>(null), chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replySlotRef = useRef<HTMLDivElement | null>(null), chatSlotRef = useRef<HTMLDivElement | null>(null);
  const cueKey = useRef(0), runId = useRef(0), runAbort = useRef<AbortController | null>(null), timers = useRef<number[]>([]), consumed = useRef<number | null>(null), wasDockedRef = useRef(false);
  const speechRef = useRef<SpeechState>(CLOSED_SPEECH); speechRef.current = speech;
  const bubblePresent = usePanelPresence(speech.open, BUBBLE_EXIT_MS), chatPresent = usePanelPresence(chatOpen, 400);
  const opsRef = useRef({ onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt, onRoutingChange }); opsRef.current = { onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt, onRoutingChange };
  const hasSurfaceRef = useRef(hasActiveSurface); hasSurfaceRef.current = hasActiveSurface;

  const clearTimers = useCallback(() => { for (const id of timers.current) window.clearTimeout(id); timers.current = []; }, []);
  const after = useCallback((ms: number, fn: () => void) => { const id = window.setTimeout(() => { timers.current = timers.current.filter((t) => t !== id); fn(); }, ms); timers.current.push(id); }, []);
  const fireCue = useCallback((kind: TraitCueKind) => { cueKey.current += 1; setCue({ kind, key: cueKey.current }); }, []);
  const cancelSpeechRun = useCallback(() => { runAbort.current?.abort(); runAbort.current = null; }, []);
  const dismissSpeech = useCallback(() => { const cur = speechRef.current; if (cur.open) setSpeech({ ...cur, open: false }); }, []);

  const runPrompt = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const id = ++runId.current;
    clearTimers();
    cancelSpeechRun();
    setSpeech((cur) => (cur.open ? { ...cur, open: false } : cur));
    void Promise.all([import("./companionRunner"), import("./desktopTools"), import("./desktopAttachments")]).then(async ([runner, tools, att]) => {
      if (runId.current !== id) return;
      const srcList = sourceSlot?.sources?.length ? sourceSlot.sources : sourceSlot?.composer.sources, excList = sourceSlot?.excerpts?.length ? sourceSlot.excerpts : sourceSlot?.composer.excerpts;
      const attachments = await att.buildLiveAttachments(srcList, excList);
      if (runId.current !== id) return;
      const toolCtx = tools.resolveDesktopToolContext(text, desktopNodes, lang), attachedCtx = tools.buildAttachedSourceContext(srcList, excList);
      const extraContext = [toolCtx?.contextBlock, attachedCtx].filter(Boolean).join("\n\n"), activeSurfaceCode = activeSurfaceCodeRef?.current?.() ?? "";
      runner.executeDesktopPrompt(text, extraContext, {
        lang, hasActiveSurface: hasSurfaceRef.current || Boolean(activeSurfaceCode), activeSurfaceCode, attachments, isCurrent: () => runId.current === id, after, setBase, fireCue,
        pulseActor: () => { actorRef.current?.pulse(); }, showCannot: (replyText, tone = "cannot") => setSpeech({ open: true, state: "ready", tone, text: replyText }),
        setAbort: (ac) => { runAbort.current = ac; }, onRoutingChange: (p) => opsRef.current.onRoutingChange?.(p), ops: opsRef.current,
      });
    });
  }, [after, cancelSpeechRun, clearTimers, desktopNodes, fireCue, lang, sourceSlot, activeSurfaceCodeRef]);

  useEffect(() => {
    if (openUiPhase === "think" || openUiPhase === "work") setBase(openUiPhase);
    else if (openUiPhase === "done") { setBase("idle"); if (!isAnyDrawActive()) fireCue("done"); }
    else if (openUiPhase === "error") { setBase("idle"); fireCue("oops"); }
  }, [openUiPhase, fireCue]);
  useEffect(() => {
    if (!pulseRef) return;
    pulseRef.current = () => { actorRef.current?.pulse(); };
    return () => { pulseRef.current = null; };
  }, [pulseRef]);
  const clampLiveOrb = useCallback(() => {
    actorRef.current?.refreshSlotRect();
    if (phase !== "ready") return;
    const spot = readCompanionSpot();
    if (!spot || !(actorRef.current instanceof TraitSendActor)) return;
    const clamped = clampSpotToViewport(spot, { w: window.innerWidth, h: window.innerHeight }, computeActorSafeMargins((spot.size * spot.zoom) / 2));
    if (Math.hypot(clamped.x - spot.x, clamped.y - spot.y) > 1) actorRef.current.snapTo(clamped.x, clamped.y);
  }, [phase]);
  useEffect(() => { const onResize = () => setViewport(readViewport()); window.addEventListener("resize", onResize); return () => window.removeEventListener("resize", onResize); }, []);
  useEffect(() => { const raf = window.requestAnimationFrame(clampLiveOrb); return () => window.cancelAnimationFrame(raf); }, [viewport.w, viewport.h, clampLiveOrb]);
  useEffect(() => {
    if (!cancelRef) return;
    cancelRef.current = () => { runId.current += 1; clearTimers(); cancelSpeechRun(); setBase("idle"); opsRef.current.onRoutingChange?.(null); };
    return () => { cancelRef.current = null; };
  }, [cancelRef, cancelSpeechRun, clearTimers]);
  useEffect(() => {
    if (phase !== "leaving") { setLeavingSpot(null); return; }
    runId.current += 1; clearTimers(); cancelSpeechRun(); setBase("idle"); opsRef.current.onRoutingChange?.(null); setSpeech(CLOSED_SPEECH); setChatOpen(false);
    setLeavingSpot(readHomeStackCenter());
    if (actorRef.current instanceof TraitSendActor) actorRef.current.glideHome();
  }, [phase, cancelSpeechRun, clearTimers]);
  useLayoutEffect(() => { onMountedChange?.(true); prewarmDrawActor(); return () => { onMountedChange?.(false); }; }, [onMountedChange]);
  useEffect(() => () => { runId.current += 1; clearTimers(); runAbort.current?.abort(); runAbort.current = null; opsRef.current.onRoutingChange?.(null); }, [clearTimers]);
  useEffect(() => {
    if (phase !== "ready" || !initialPrompt || consumed.current === initialPrompt.id) return;
    consumed.current = initialPrompt.id; opsRef.current.onConsumePrompt?.(); runPrompt(initialPrompt.prompt);
  }, [phase, initialPrompt, runPrompt]);
  const docked = Boolean(windowRects?.length && !linkActive);
  const spotNow = avoidRect && !linkActive ? readCompanionSpot() : null;
  const avoidMargins = spotNow ? { ...computeActorSafeMargins((spotNow.size * spotNow.zoom) / 2), radius: (spotNow.size * spotNow.zoom) / 2 } : undefined;
  const center = leavingSpot ? leavingSpot : docked ? resolveDockedCompanionSpot(viewport, windowRects!, avoidRect, avoidMargins?.radius) : resolveCompanionCenter(originRef.current, viewport, avoidRect, linkActive, avoidMargins);
  useEffect(() => {
    if (docked && !wasDockedRef.current && phase === "ready" && actorRef.current instanceof TraitSendActor) actorRef.current.glideHome();
    wasDockedRef.current = docked;
  }, [docked, phase]);
  useEffect(() => { if (chatOpen) { setChatMounted(true); dismissSpeech(); } }, [chatOpen, dismissSpeech]);
  useEffect(() => (chatOpen || chatPresent ? followDesktopTrait(DESKTOP_TRAIT, chatSlotRef.current, 430, GAP, { docked, trackMs: 640 }) : undefined), [chatOpen, chatPresent, docked, center.x, center.y]);
  useEffect(() => ((speech.open || bubblePresent) && !chatOpen ? followDesktopTrait(DESKTOP_TRAIT, replySlotRef.current, BUBBLE_WIDTH, GAP, { docked, trackMs: 640 }) : undefined), [speech.open, bubblePresent, chatOpen, docked, center.x, center.y]);
  useEffect(() => {
    const orb = orbWrapRef.current?.querySelector<HTMLElement>(ORB_SELECTOR);
    if (!orb) return;
    if (dragOver) orb.setAttribute("data-drop-target", "true");
    else orb.removeAttribute("data-drop-target");
  }, [dragOver]);

  useEffect(() => {
    const syncLink = () => {
      const on = document.documentElement.dataset.linkActive === "true";
      setLinkActive(on);
      if (on) { setChatOpen(false); setLinkDockOpen(true); dismissSpeech(); }
    };
    syncLink();
    const mo = new MutationObserver(syncLink);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-link-active"] });
    return () => mo.disconnect();
  }, [dismissSpeech]);

  const toggleChat = useCallback(() => {
    if (phase !== "ready") return;
    if (document.documentElement.dataset.linkActive === "true") {
      const openNow = Boolean(document.querySelector('.rp-dock:not([data-closing="true"])'));
      setChatOpen(false); setLinkDockOpen(!openNow);
      window.dispatchEvent(new CustomEvent("forma:toggle-link-dock")); return;
    }
    void loadLiquidPrompt(); setChatMounted(true); setChatOpen((open) => !open);
  }, [phase]);
  function submitChat(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = chatText.trim();
    if (!value) return;
    const burnMantra = /^(?:burn the chat|br[uû]le(?:r|z)? le chat)[.!?…]*$/i.test(value);
    playSendFx(chatInputRef.current, burnMantra ? "burn" : undefined);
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
    else { const node = nodeId ? desktopNodes?.find((item) => item.id === nodeId) : undefined; if (node) void import("./desktopTools").then((tools) => { attachDroppedFiles([tools.desktopFileNodeToFile(node)]); }); }
    if (document.documentElement.dataset.linkActive === "true") {
      const input = document.querySelector<HTMLInputElement>('.rp-dock:not([data-closing="true"]) input');
      if (input) input.focus({ preventScroll: true });
      else { setLinkDockOpen(true); window.dispatchEvent(new CustomEvent("forma:toggle-link-dock")); }
    } else {
      void loadLiquidPrompt(); setChatMounted(true); setChatOpen(true);
      after(60, () => chatInputRef.current?.focus({ preventScroll: true }));
    }
    fireCue("wink");
  }

  const visual = speech.open || bubblePresent || chatOpen || chatPresent ? livePoint(center) : center;
  const replyPos = computeCompanionSlotPos(visual, viewport, BUBBLE_WIDTH, 64, GAP, docked);
  const chatPos = computeCompanionSlotPos(visual, viewport, 430, viewport.w <= 639 ? 54 : 46, GAP, docked);
  const halo = "0 0 0 8px color-mix(in oklab, var(--signal) 16%, transparent), 0 0 30px 8px color-mix(in oklab, var(--signal) 24%, transparent)";

  return createPortal(
    <div data-testid="desktop-companion-layer" data-prewarm={prewarm ? "true" : undefined} data-handoff={handoff ? "true" : undefined}
      inert={phase === "leaving" || prewarm ? true : undefined} aria-hidden={prewarm && !handoff ? true : undefined}
      style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none", opacity: 1,
        clipPath: prewarm && prewarmClip ? prewarmClip : undefined }}>
      <div className="wd-desktop-companion-bounds" data-native-bounds={nativeSafeBounds ? "true" : undefined} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        <div onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === "transform") clampLiveOrb(); }}
          style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, pointerEvents: "none", transform: `translate3d(${center.x}px, ${center.y}px, 0)`, transition: reduced.current ? undefined : `transform 560ms ${EASE}` }}>
          <div ref={orbWrapRef} data-drop-target={dragOver ? "true" : undefined} onPointerEnter={() => { void loadLiquidPrompt(); }} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
            style={{ position: "absolute", left: 0, top: 0, display: "flex", transform: "translate3d(-50%, -50%, 0)", pointerEvents: "none", borderRadius: "50%",
              boxShadow: dragOver ? halo : "0 0 0 0 transparent, 0 0 0 0 transparent", transition: reduced.current ? undefined : `box-shadow 180ms ${EASE}` }}>
            <TraitCompanion base={base} cue={cue} tether="stay" bounds=".wd-desktop-companion-bounds" prewarm={prewarm}
              label={fr ? "Forma — demander sur le bureau" : "Forma — ask on the desktop"} expanded={linkActive ? linkDockOpen : chatOpen}
              className="fm-companion-trait" testId="desktop-companion-orb" actorRef={actorRef} onActivate={toggleChat} />
          </div>
        </div>
        <div ref={replySlotRef} style={{ position: "absolute", left: 0, top: 0, width: docked ? `${replyPos.width}px` : `min(${BUBBLE_WIDTH}px, calc(100vw - 24px))`, pointerEvents: bubblePresent ? "auto" : "none",
          transform: `translate3d(${replyPos.x}px, ${replyPos.y}px, 0) translate(-50%, ${replyPos.above ? "-100%" : "0"})` }}>
          <CompanionReplyBubble open={speech.open && !chatOpen} state={speech.state} tone={speech.tone} text={speech.text}
            above={replyPos.above} lang={lang} onDismiss={dismissSpeech} />
        </div>
        <div ref={chatSlotRef} className="wd-desktop-chat-slot" data-testid="desktop-companion-chat"
          style={{ position: "absolute", left: 0, top: 0, width: docked ? `${chatPos.width}px` : "min(92vw, 430px)", pointerEvents: chatOpen ? "auto" : "none",
            transform: `translate3d(${chatPos.x}px, ${chatPos.y}px, 0) translate(-50%, ${chatPos.above ? "-100%" : "0"})` }}>
          {chatMounted && (
            <Suspense fallback={null}>
              <LazyLiquidPromptMorph open={chatOpen} onClose={() => setChatOpen(false)} prompt={chatText} onPromptChange={setChatText}
                onSubmit={submitChat} onPaste={handlePaste} inputRef={chatInputRef} isStreaming={false}
                canSend={Boolean(chatText.trim())} lang={lang} sourceSlot={sourceSlot} showApiPrompt={false}
                onOpenConnectModal={NOOP} />
            </Suspense>
          )}
        </div>
      </div>
    </div>,
    desktopHost(),
  );
}
