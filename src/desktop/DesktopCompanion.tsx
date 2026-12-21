/** DesktopCompanion — TRAIT hand-drawn avatar above the burn (z-index 80), acting visually in silence. */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as RDragEvent, type FormEvent, type MutableRefObject } from "react";
import { createPortal } from "react-dom"; import type { HomeSourceProps } from "@/components/HomeCanvas"; import type { LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup"; import type { LiquidPromptMorphProps } from "@/components/companion/LiquidPromptMorph";
import { followDesktopTrait } from "@/components/companion/followTrait"; import { TraitCompanion } from "@/components/companion/trait/TraitCompanion";
import { TraitMemeHost } from "@/components/companion/memes/TraitMemeHost"; import { matchTraitMemePrompt, triggerTraitMeme } from "@/components/companion/memes/memeTrigger";
import type { TraitActor } from "@/components/companion/trait/traitActor"; import { TraitSendActor } from "@/components/companion/trait/traitSendActor";
import type { TraitBase, TraitCue, TraitCueKind } from "@/components/companion/trait/traitCues"; import { playSendFx } from "@/components/companion/send/sendFx";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { computeTraitSafeMargins, DESKTOP_TASKBAR_H } from "@/components/companion/trait/traitBounds";
import { prewarmDrawActor, readCompanionSpot } from "@/openui/components/outils/cadre/traitHandoff";
import { clampSpotToViewport, isAnyDrawActive, readActiveToastRects, readHomeStackCenter, resolveCompanionCenter, spotHitsAvoidRect } from "./companionOrigin";
import { computeCompanionSlotPos, resolveDockedCompanionSpot, type DesktopAvoidBox } from "./desktopLayout";
import type { DesktopOpenUiMode } from "./companionAction"; import type { DrawableToolId } from "@/engine/toolCatalog";
import type { LiveAttachmentPart, LiveErrorInfo } from "@/engine/types";
import { CompanionReplyBubble, type CompanionSpeechState, type CompanionSpeechTone } from "./CompanionReplyBubble";
import { desktopHost } from "./fx/burnDirector"; import type { DesktopPhase } from "./useBootPhase"; import type { DesktopFileNode } from "./desktopTypes";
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
type CompanionSourceSlot = HomeSourceProps & { onFiles?: (files: File[]) => void; onClearSources?: () => void; sources?: readonly LocalSource[]; excerpts?: readonly SourceExcerpt[] };
export interface DesktopCompanionProps {
  phase: DesktopPhase; lang: "fr" | "en"; initialPrompt?: DesktopPromptLaunch | null; onConsumePrompt?: () => void;
  onOpenChromeSearch: (query: string) => void; onOpenExplorer: () => void;
  onRunOpenUiPrompt?: (prompt: string, extraContext?: string, mode?: DesktopOpenUiMode, targetToolId?: DrawableToolId, attachments?: readonly LiveAttachmentPart[], liveError?: LiveErrorInfo) => void;
  onRoutingChange?: (prompt: string | null) => void; cancelRef?: MutableRefObject<(() => void) | null>;
  openUiPhase?: "idle" | "think" | "work" | "done" | "error"; hasActiveSurface?: boolean; activeSurfaceCodeRef?: MutableRefObject<(() => string) | null>; pulseRef?: MutableRefObject<(() => void) | null>;
  avoidRect?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null;
  windowRects?: readonly DesktopAvoidBox[];
  sourceSlot?: CompanionSourceSlot; desktopNodes?: readonly DesktopFileNode[]; onMountedChange?: (mounted: boolean) => void;
  homeOrigin?: { readonly x: number; readonly y: number }; nativeSafeBounds?: boolean;
  prewarm?: boolean; prewarmClip?: string | null; handoff?: boolean; offline?: boolean;
}
interface Point { x: number; y: number } interface Viewport { w: number; h: number }
interface SpeechState { open: boolean; state: CompanionSpeechState; tone: CompanionSpeechTone; text: string }

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const CHAT_BEAT_MS = 80, GAP = 46, BUBBLE_WIDTH = 310, BUBBLE_EXIT_MS = 240;
const DESKTOP_TRAIT = '[data-testid="desktop-companion-orb"] .trait-body', ORB_SELECTOR = '[data-testid="desktop-companion-orb"]';
const CLOSED_SPEECH: SpeechState = { open: false, state: "ready", tone: "cannot", text: "" }, NOOP = () => {};
const readViewport = (): Viewport => (typeof window === "undefined" ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight }), centerSpot = (v: Viewport): Point => ({ x: Math.round(v.w / 2), y: Math.round(v.h / 2) });
const prefersReduced = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const hasDesktopDrag = (d: DataTransfer | null): boolean => Boolean(d?.files?.length) || Array.from(d?.types ?? []).some((t) => t === DESKTOP_FILE_MIME || t === "Files");

export function DesktopCompanion({
  phase, lang, initialPrompt = null, onConsumePrompt, onOpenChromeSearch, onOpenExplorer, onRunOpenUiPrompt, onRoutingChange, cancelRef, openUiPhase = "idle", hasActiveSurface = false, activeSurfaceCodeRef, pulseRef, avoidRect = null, windowRects, sourceSlot, desktopNodes, onMountedChange, homeOrigin, nativeSafeBounds = false, prewarm = false, prewarmClip = null, handoff = false, offline = false,
}: DesktopCompanionProps) {
  const fr = lang === "fr";
  const [viewport, setViewport] = useState<Viewport>(readViewport);
  const [measuredOrbR, setMeasuredOrbR] = useState<number | null>(null);
  const originRef = useRef<Point>(homeOrigin ?? initialPrompt?.origin ?? centerSpot(readViewport()));
  if (homeOrigin) originRef.current = homeOrigin;
  else if (initialPrompt?.origin) originRef.current = initialPrompt.origin;
  const [reduced, setReduced] = useState(prefersReduced);
  const [leavingSpot, setLeavingSpot] = useState<Point | null>(null);
  const [base, setBase] = useState<TraitBase>("idle"), [cue, setCue] = useState<TraitCue | null>(null);
  const [speech, setSpeech] = useState<SpeechState>(CLOSED_SPEECH);
  const [chatOpen, setChatOpen] = useState(false), [chatMounted, setChatMounted] = useState(false), [chatText, setChatText] = useState("");
  const [dragOver, setDragOver] = useState(false), [linkActive, setLinkActive] = useState(false), [linkDockOpen, setLinkDockOpen] = useState(true), [sheetTick, setSheetTick] = useState(0), [safeTick, setSafeTick] = useState(0);
  const actorRef = useRef<TraitActor | null>(null), orbWrapRef = useRef<HTMLDivElement | null>(null), chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replySlotRef = useRef<HTMLDivElement | null>(null), chatSlotRef = useRef<HTMLDivElement | null>(null);
  const cueKey = useRef(0), runId = useRef(0), runAbort = useRef<AbortController | null>(null), timers = useRef<number[]>([]), consumed = useRef<number | null>(null), wasDockedRef = useRef(false), dragUnlinkRef = useRef(false), prevLinkRef = useRef(false);
  const speechRef = useRef<SpeechState>(CLOSED_SPEECH); speechRef.current = speech;
  const bubblePresent = usePanelPresence(speech.open, BUBBLE_EXIT_MS), chatPresent = usePanelPresence(chatOpen, 400);
  const opsRef = useRef({ onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt, onRoutingChange }); opsRef.current = { onOpenChromeSearch, onOpenExplorer, onConsumePrompt, onRunOpenUiPrompt, onRoutingChange };
  const hasSurfaceRef = useRef(hasActiveSurface); hasSurfaceRef.current = hasActiveSurface; const hasWindowsRef = useRef(Boolean(windowRects?.length)); hasWindowsRef.current = Boolean(windowRects?.length);
  const offlineRef = useRef(offline); offlineRef.current = offline;
  const bottomChrome = nativeSafeBounds ? 0 : DESKTOP_TASKBAR_H;
  const isActorDragging = () => (actorRef.current instanceof TraitSendActor && actorRef.current.isDragging()) || (typeof document !== "undefined" && Boolean(document.querySelector("[data-dragging-companion]")));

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
      if (srcList?.length) sourceSlot?.onClearSources?.();
      const extraContext = [toolCtx?.contextBlock, attachedCtx].filter(Boolean).join("\n\n"), activeSurfaceCode = activeSurfaceCodeRef?.current?.() ?? "";
      runner.executeDesktopPrompt(text, extraContext, {
        lang, offline: offlineRef.current, hasActiveSurface: hasSurfaceRef.current || Boolean(activeSurfaceCode), activeSurfaceCode, attachments, hasAttachedSources: Boolean(attachedCtx || attachments.length), isCurrent: () => runId.current === id, after, setBase, fireCue,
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
  useEffect(() => { if (!pulseRef) return; pulseRef.current = () => { actorRef.current?.pulse(); }; return () => { pulseRef.current = null; }; }, [pulseRef]);
  const stableAvoid = useMemo<DesktopAvoidBox | null>(() => (avoidRect ? { left: avoidRect.left, top: avoidRect.top, right: avoidRect.right, bottom: avoidRect.bottom } : null), [avoidRect?.left, avoidRect?.top, avoidRect?.right, avoidRect?.bottom]);
  const avoidSig = stableAvoid ? `${Math.round(stableAvoid.left)},${Math.round(stableAvoid.top)},${Math.round(stableAvoid.right)},${Math.round(stableAvoid.bottom)}` : "";
  const prevAvoidSig = useRef(avoidSig);
  const clampLiveOrb = useCallback(() => {
    actorRef.current?.refreshSlotRect();
    if (phase !== "ready" || linkActive || isActorDragging()) return;
    const spot = readCompanionSpot();
    if (!spot) return;
    const r = (spot.size * Math.max(spot.zoom, readZoom())) / 2;
    setMeasuredOrbR((prev) => (prev !== null && Math.abs(prev - r) < 0.5 ? prev : r));
    if (!(actorRef.current instanceof TraitSendActor)) return;
    const m = computeTraitSafeMargins(r, undefined, bottomChrome), vp = { w: window.innerWidth, h: window.innerHeight };
    const bottomPad = nativeSafeBounds ? m.bottom : Math.max(m.bottom, vp.w <= 639 ? 82 : Math.ceil(r) + 56);
    const clamped = clampSpotToViewport(spot, vp, { top: m.top, left: m.left, right: m.right, side: m.side, bottom: bottomPad });
    if (Math.hypot(clamped.x - spot.x, clamped.y - spot.y) > 1) { actorRef.current.nudgeTo(clamped.x, clamped.y); return; }
    if (spotHitsAvoidRect(spot, stableAvoid, r, 20) || readActiveToastRects().some((b) => spotHitsAvoidRect(spot, b, r, 12))) actorRef.current.glideHome();
  }, [phase, linkActive, stableAvoid, bottomChrome, nativeSafeBounds]);
  useEffect(() => {
    const onResize = () => setViewport(readViewport()); window.addEventListener("resize", onResize);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const onMotion = () => setReduced(mq?.matches === true); onMotion();
    if (mq?.addEventListener) { mq.addEventListener("change", onMotion); return () => { window.removeEventListener("resize", onResize); mq.removeEventListener("change", onMotion); }; }
    mq?.addListener?.(onMotion); return () => { window.removeEventListener("resize", onResize); mq?.removeListener?.(onMotion); };
  }, []);
  useEffect(() => { const bump = () => setSafeTick((t) => t + 1); window.addEventListener(AVATAR_ZOOM_EVENT, bump); const unsub = subscribeTraitOutfit(bump); return () => { window.removeEventListener(AVATAR_ZOOM_EVENT, bump); unsub(); }; }, []);
  useEffect(() => { const raf = window.requestAnimationFrame(clampLiveOrb); return () => window.cancelAnimationFrame(raf); }, [viewport.w, viewport.h, linkActive, sheetTick, safeTick, clampLiveOrb]);
  useEffect(() => {
    let raf1 = 0, raf2 = 0;
    const onDone = () => {
      clampLiveOrb(); window.cancelAnimationFrame(raf1); window.cancelAnimationFrame(raf2);
      raf1 = window.requestAnimationFrame(() => { raf2 = window.requestAnimationFrame(clampLiveOrb); });
    };
    window.addEventListener("forma:draw-handoff-done", onDone);
    return () => { window.removeEventListener("forma:draw-handoff-done", onDone); window.cancelAnimationFrame(raf1); window.cancelAnimationFrame(raf2); };
  }, [clampLiveOrb]);
  useEffect(() => { if (!cancelRef) return; cancelRef.current = () => { runId.current += 1; clearTimers(); cancelSpeechRun(); setBase("idle"); opsRef.current.onRoutingChange?.(null); }; return () => { cancelRef.current = null; }; }, [cancelRef, cancelSpeechRun, clearTimers]);
  useEffect(() => {
    if (phase !== "leaving") { setLeavingSpot(null); return; }
    runId.current += 1; clearTimers(); cancelSpeechRun(); setBase("idle"); opsRef.current.onRoutingChange?.(null); setSpeech(CLOSED_SPEECH); setChatOpen(false);
    setLeavingSpot(readHomeStackCenter());
    if (actorRef.current instanceof TraitSendActor) actorRef.current.glideHome(true);
  }, [phase, cancelSpeechRun, clearTimers]);
  useLayoutEffect(() => { onMountedChange?.(true); prewarmDrawActor(); return () => { onMountedChange?.(false); }; }, [onMountedChange]);
  useEffect(() => { void loadLiquidPrompt(); }, []);
  useEffect(() => () => { runId.current += 1; clearTimers(); runAbort.current?.abort(); runAbort.current = null; opsRef.current.onRoutingChange?.(null); }, [clearTimers]);
  useEffect(() => {
    if (prewarm || phase === "leaving" || !initialPrompt || consumed.current === initialPrompt.id) return;
    consumed.current = initialPrompt.id; opsRef.current.onConsumePrompt?.(); runPrompt(initialPrompt.prompt);
  }, [prewarm, phase, initialPrompt, runPrompt]);
  const docked = Boolean(windowRects?.length && !linkActive);
  const orbR = !linkActive && measuredOrbR !== null ? measuredOrbR : (viewport.w <= 639 ? 26 : 30);
  const safeM = computeTraitSafeMargins(orbR, undefined, bottomChrome);
  const avoidMargins = useMemo(() => ({ top: safeM.top, left: safeM.left, right: safeM.right, side: safeM.side, bottom: safeM.bottom, exactBottom: true, radius: orbR }), [safeM.top, safeM.left, safeM.right, safeM.side, safeM.bottom, orbR]);
  const center = leavingSpot ? leavingSpot : docked ? resolveDockedCompanionSpot(viewport, windowRects!, stableAvoid, avoidMargins.radius) : resolveCompanionCenter(originRef.current, viewport, stableAvoid, linkActive, avoidMargins);
  useEffect(() => { if (actorRef.current instanceof TraitSendActor) actorRef.current.setStayConstraints(linkActive ? null : stableAvoid, avoidMargins); }, [linkActive, stableAvoid, avoidMargins]);
  useEffect(() => { if (prevAvoidSig.current !== avoidSig) { prevAvoidSig.current = avoidSig; if (!linkActive && !isAnyDrawActive() && !isActorDragging() && actorRef.current instanceof TraitSendActor) actorRef.current.glideHome(); } }, [avoidSig, linkActive]);
  useEffect(() => { if (docked && !wasDockedRef.current && phase === "ready" && !dragUnlinkRef.current && !isActorDragging() && actorRef.current instanceof TraitSendActor) actorRef.current.glideHome(); if (docked || (!linkActive && !isActorDragging())) dragUnlinkRef.current = false; wasDockedRef.current = docked; }, [docked, phase, linkActive]);
  useEffect(() => { if (chatOpen) { setChatMounted(true); dismissSpeech(); } }, [chatOpen, dismissSpeech]);
  const replyActive = speech.open || bubblePresent, chatActive = chatOpen || chatPresent;
  useLayoutEffect(() => (chatActive ? followDesktopTrait(DESKTOP_TRAIT, chatSlotRef.current, 430, GAP, { docked, trackMs: 640, avoidRect: stableAvoid }) : undefined), [chatActive, docked, stableAvoid]);
  useLayoutEffect(() => (replyActive ? followDesktopTrait(DESKTOP_TRAIT, replySlotRef.current, BUBBLE_WIDTH, GAP, { docked, trackMs: 640, avoidRect: stableAvoid }) : undefined), [replyActive, docked, stableAvoid]);
  useEffect(() => { const orb = orbWrapRef.current?.querySelector<HTMLElement>(ORB_SELECTOR); if (!orb) return; if (dragOver) orb.setAttribute("data-drop-target", "true"); else orb.removeAttribute("data-drop-target"); }, [dragOver]);
  useEffect(() => {
    let raf = 0, lastSheet = document.documentElement.dataset.openuiCode ?? "";
    const syncRoot = () => {
      const on = document.documentElement.dataset.linkActive === "true";
      if (!on && prevLinkRef.current && hasWindowsRef.current && isActorDragging()) dragUnlinkRef.current = true;
      prevLinkRef.current = on;
      setLinkActive(on); if (on) { setChatOpen(false); setLinkDockOpen(true); dismissSpeech(); }
      const sheet = document.documentElement.dataset.openuiCode ?? "";
      if (sheet !== lastSheet) { lastSheet = sheet; window.cancelAnimationFrame(raf); raf = window.requestAnimationFrame(() => setSheetTick((t) => t + 1)); }
    };
    syncRoot();
    const mo = new MutationObserver(syncRoot); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-link-active", "data-openui-code"] });
    return () => { mo.disconnect(); window.cancelAnimationFrame(raf); };
  }, [dismissSpeech]);
  useEffect(() => {
    if (!linkActive) return;
    let raf = 0;
    const onKey = (e: KeyboardEvent) => { if (e.key !== "Escape") return; window.cancelAnimationFrame(raf); raf = window.requestAnimationFrame(() => setLinkDockOpen(Boolean(document.querySelector('.rp-dock:not([data-closing="true"])')))); };
    window.addEventListener("keydown", onKey, { capture: true, passive: true });
    return () => { window.cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey, { capture: true }); };
  }, [linkActive]);
  const toggleChat = useCallback(() => {
    if (phase !== "ready") return;
    if (document.documentElement.dataset.linkActive === "true") {
      setChatOpen(false); setLinkDockOpen(!document.querySelector('.rp-dock:not([data-closing="true"])'));
      window.dispatchEvent(new CustomEvent("forma:toggle-link-dock")); return;
    }
    void loadLiquidPrompt(); setChatMounted(true); setChatOpen((open) => !open);
  }, [phase]);
  function submitChat(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault(); const raw = chatText.trim(), hasSrc = Boolean((sourceSlot?.sources?.length ?? 0) || (sourceSlot?.composer.sources.length ?? 0));
    if (!raw && !hasSrc) return;
    const value = raw || (fr ? "Analyse mes fichiers" : "Analyze my files");
    const meme = raw ? matchTraitMemePrompt(raw) : null, id = ++runId.current; clearTimers(); setSpeech((cur) => (cur.open ? { ...cur, open: false } : cur)); setChatText(""); setChatOpen(false);
    if (meme && triggerTraitMeme(meme)) { cancelSpeechRun(); setBase("idle"); return; }
    playSendFx(chatInputRef.current, /^(?:burn the chat|br[uû]le(?:r|z)? le chat)[.!?…]*$/i.test(value) ? "burn" : undefined);
    after(CHAT_BEAT_MS, () => { if (runId.current === id) runPrompt(value); });
  }
  const handlePaste = (e: ReactClipboardEvent<HTMLTextAreaElement>) => { if (sourceSlot?.onPasteImageBytes && !e.clipboardData.getData("text/plain") && e.clipboardData.files.length > 0) { e.preventDefault(); sourceSlot.composer.onAddFiles(e.clipboardData.files); } };
  function attachDroppedFiles(files: File[]): void {
    if (!files.length || !sourceSlot) return;
    if (typeof sourceSlot.onFiles === "function") { sourceSlot.onFiles(files); return; }
    if (typeof DataTransfer === "undefined") return;
    const t = new DataTransfer(); for (const f of files) t.items.add(f); sourceSlot.composer.onAddFiles(t.files);
  }
  const handleDragOver = (e: RDragEvent<HTMLDivElement>) => { if (hasDesktopDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setDragOver(true); } };
  const handleDragLeave = (e: RDragEvent<HTMLDivElement>) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragOver(false); };
  function handleDrop(e: RDragEvent<HTMLDivElement>): void {
    const data = e.dataTransfer, dropped = Array.from(data.files ?? []), nodeId = typeof data.getData === "function" ? data.getData(DESKTOP_FILE_MIME) : "";
    if (dropped.length === 0 && !hasDesktopDrag(data) && !nodeId) return;
    e.preventDefault(); setDragOver(false);
    if (dropped.length > 0) attachDroppedFiles(dropped);
    else { const node = nodeId ? desktopNodes?.find((item) => item.id === nodeId) : undefined; if (node) void import("./desktopTools").then((tools) => attachDroppedFiles([tools.desktopFileNodeToFile(node)])); }
    if (document.documentElement.dataset.linkActive === "true") {
      const input = document.querySelector<HTMLInputElement>('.rp-dock:not([data-closing="true"]) input');
      if (input) input.focus({ preventScroll: true }); else { setLinkDockOpen(true); window.dispatchEvent(new CustomEvent("forma:toggle-link-dock")); }
    } else { void loadLiquidPrompt(); setChatMounted(true); setChatOpen(true); after(60, () => chatInputRef.current?.focus({ preventScroll: true })); }
    fireCue("wink");
  }

  const bubbleSc = viewport.w <= 639 ? 1 : bubbleScaleForZoom(readZoom());
  const replyPos = computeCompanionSlotPos(center, viewport, BUBBLE_WIDTH, 64, GAP, docked, stableAvoid, orbR, bubbleSc);
  const chatPos = computeCompanionSlotPos(center, viewport, 430, viewport.w <= 639 ? 54 : 46, GAP, docked, stableAvoid, orbR, bubbleSc);
  const halo = "var(--focus-ring-glow), 0 0 0 2px var(--focus-ring-edge)";
  const managedWidth = docked || Boolean(stableAvoid);
  useLayoutEffect(() => {
    const el = replySlotRef.current; if (!el) return;
    const ty = replyPos.above ? replyPos.y - (el.offsetHeight || 64) : replyPos.y;
    if (!replyActive || !el.style.transform) el.style.transform = `translate3d(${replyPos.x}px, ${ty}px, 0) translate(-50%, 0)`;
    if (managedWidth && !el.style.width) el.style.width = `${replyPos.width}px`;
  }, [replyActive, replyPos.x, replyPos.y, replyPos.above, replyPos.width, managedWidth]);
  useLayoutEffect(() => {
    const el = chatSlotRef.current; if (!el) return;
    const ty = chatPos.above ? chatPos.y - (el.offsetHeight || (viewport.w <= 639 ? 54 : 46)) : chatPos.y;
    if (!chatActive || !el.style.transform) el.style.transform = `translate3d(${chatPos.x}px, ${ty}px, 0) translate(-50%, 0)`;
    if (managedWidth && !el.style.width) el.style.width = `${chatPos.width}px`;
  }, [chatActive, chatPos.x, chatPos.y, chatPos.above, chatPos.width, managedWidth, viewport.w]);

  return createPortal(
    <div data-testid="desktop-companion-layer" data-prewarm={prewarm ? "true" : undefined} data-handoff={handoff ? "true" : undefined}
      inert={phase === "leaving" || prewarm ? true : undefined} aria-hidden={prewarm && !handoff ? true : undefined}
      style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none", opacity: 1, clipPath: prewarm && prewarmClip ? prewarmClip : undefined }}>
      <div className="wd-desktop-companion-bounds" data-native-bounds={nativeSafeBounds ? "true" : undefined} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        <div data-companion-glide="" onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === "transform") clampLiveOrb(); }}
          style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, pointerEvents: "none", transform: `translate3d(${center.x}px, ${center.y}px, 0)`, transition: reduced ? undefined : `transform 560ms ${EASE}` }}>
          <div ref={orbWrapRef} data-drop-target={dragOver ? "true" : undefined} onPointerEnter={() => { void loadLiquidPrompt(); }} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
            style={{ position: "absolute", left: 0, top: 0, display: "flex", transform: "translate3d(-50%, -50%, 0)", pointerEvents: "none", borderRadius: "50%" }}>
            <span aria-hidden="true"
              style={{ position: "absolute", inset: -3, borderRadius: "50%", pointerEvents: "none", boxShadow: halo,
                opacity: dragOver ? 1 : 0, transform: dragOver ? "scale(1)" : "scale(0.92)",
                transition: reduced ? undefined : `opacity 180ms ${EASE}, transform 180ms ${EASE}` }} />
            <TraitCompanion base={base} cue={cue} tether="stay" bounds=".wd-desktop-companion-bounds" prewarm={prewarm}
              label={fr ? "TRAIT — demander sur le bureau" : "TRAIT — ask on the desktop"} expanded={linkActive ? linkDockOpen : chatOpen}
              className="fm-companion-trait" testId="desktop-companion-orb" actorRef={actorRef} onActivate={toggleChat} /><TraitMemeHost anchor={orbWrapRef} scope="desktop" portalTarget={desktopHost()} />
          </div>
        </div>
        <div ref={replySlotRef} style={{ position: "absolute", left: 0, top: 0, width: managedWidth ? undefined : `min(${BUBBLE_WIDTH}px, calc(100vw - 24px))`, pointerEvents: "none" }}>
          <CompanionReplyBubble open={speech.open && !chatOpen} state={speech.state} tone={speech.tone} text={speech.text} above={replyPos.above} lang={lang} onDismiss={dismissSpeech} />
        </div>
        <div ref={chatSlotRef} className="wd-desktop-chat-slot" data-testid="desktop-companion-chat"
          style={{ position: "absolute", left: 0, top: 0, width: managedWidth ? undefined : "min(92vw, 430px)", pointerEvents: chatOpen ? "auto" : "none" }}>
          {chatMounted && (
            <Suspense fallback={null}>
              <LazyLiquidPromptMorph open={chatOpen} onClose={() => setChatOpen(false)} prompt={chatText} onPromptChange={setChatText}
                onSubmit={submitChat} onPaste={handlePaste} inputRef={chatInputRef} isStreaming={false}
                canSend={Boolean(chatText.trim() || sourceSlot?.sources?.length || sourceSlot?.composer.sources.length)} lang={lang} sourceSlot={sourceSlot} showApiPrompt={false} onOpenConnectModal={NOOP} />
            </Suspense>
          )}
        </div>
      </div>
    </div>,
    desktopHost(),
  );
}
