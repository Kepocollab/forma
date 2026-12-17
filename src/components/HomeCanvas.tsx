import "@/styles/workshop.css";
import "@/styles/listReturn.css";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent, type FormEvent } from "react";
import { EnterQuotes } from "./studio/EnterQuotes";
import { useAuroraLive } from "./studio/aurora/useAuroraLive";
import { RgbPixelBackdrop } from "./studio/RgbPixelBackdrop";
import { isDarkTheme } from "./studio/rgbBackdropPalette";
import { FormaOrb, type CompanionMood } from "./companion/FormaOrb";
import { LiquidPromptMorph } from "./companion/LiquidPromptMorph";
import { followHomeTrait } from "./companion/followTrait";
import { playSendFx } from "./companion/send/sendFx";
import { LivePreviewField } from "./companion/LivePreviewField";
import { galleryCalm, pauseGallery } from "./companion/galleryMount";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { setTabDraft, setVolatileTabDraft, isVolatileTabDraft, tabDrafts } from "@/engine/tabDraft";
import type { PasteOffer } from "@/engine/composerDrafts";
import type { ContextLang } from "@/context/types";
import type { SourceComposerBarProps } from "@/components/context";
import { useIntroReplay } from "./companion/intro/introReplay";
import { SavedFolderButton } from "./creations/SavedFolderIcon";

export interface HomeSourceProps {
  issue?: string;
  onWorkingCopy?: (preserveDraft: boolean) => void;
  clearIssue?: () => void;
  composer: Omit<SourceComposerBarProps, "isHome">;
  onPasteImageBytes: (bytes: Uint8Array, mimeType?: string, title?: string) => void;
  onOfferPlainText: (offer: PasteOffer | null) => void;
  onOpenMention: () => void;
}

export interface HomeCanvasProps {
  onLaunchDesktopPrompt?: (prompt: string, origin: { x: number; y: number }) => void;
  desktopActive?: boolean;
  isStreaming?: boolean;
  lang?: ContextLang;
  /** The living workspaces drawn as the companion field behind the orb. */
  workspaces?: readonly SavedWorkspace[];
  /** True once a live key is configured, so the entrance never nags for one. */
  liveAvailable?: boolean;
  onOpenConnect?: () => void;
  onQuickConnectKey?: (apiKey: string) => Promise<void> | void;
  sourceSlot?: HomeSourceProps;
  offline?: boolean;
  onCompareManual?: (csv: string, goal: string) => void;
  openQuotesKey?: number;
}

const API_DISMISSED_KEY = "forma-api-prompt-dismissed";
const INTRO_KEY = "forma-intro-played";
const EMPTY_WORKSPACES: readonly SavedWorkspace[] = [];
/** The short return entrance (pop + wink) before the key invitation shows. */
const ENTER_MS = 1300;

function apiPromptDismissed(): boolean {
  try { return window.sessionStorage.getItem(API_DISMISSED_KEY) === "1"; } catch { return false; }
}

function introPlayed(): boolean {
  try { return window.sessionStorage.getItem(INTRO_KEY) === "1"; } catch { return false; }
}

function rememberIntro(): void {
  try { window.sessionStorage.setItem(INTRO_KEY, "1"); } catch { /* private mode */ }
}

function rememberApiDismissed(): void {
  try { window.sessionStorage.setItem(API_DISMISSED_KEY, "1"); } catch { /* private mode */ }
}

export function HomeCanvas({
  isStreaming = false, lang = "en", workspaces, liveAvailable = false, onOpenConnect, onQuickConnectKey,
  sourceSlot, offline, onCompareManual, openQuotesKey = 0, onLaunchDesktopPrompt, desktopActive = false,
}: HomeCanvasProps) {
  const fr = lang === "fr";
  const returning = (workspaces?.length ?? 0) > 0;
  const [prompt, setPrompt] = useState(() => {
    const saved = tabDrafts("home").prompt;
    return typeof saved === "string" ? saved : "";
  });
  const [quotes, setQuotes] = useState(() => openQuotesKey > 0 && Boolean(onCompareManual));
  const [promptOpen, setPromptOpen] = useState(false);
  const [showApiPrompt, setShowApiPrompt] = useState(false);
  const [mood, setMood] = useState<CompanionMood>("entering");
  const [intro, setIntro] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [isDark, setIsDark] = useState(isDarkTheme);
  const [lightMounted, setLightMounted] = useState(() => !isDarkTheme());
  const homeRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const launchTimer = useRef(0);
  const volatilePrompt = useRef(isVolatileTabDraft("home", "prompt"));
  const interactedRef = useRef(false);
  const promptOpenRef = useRef(promptOpen);
  promptOpenRef.current = promptOpen;
  const showApiPromptRef = useRef(showApiPrompt);
  showApiPromptRef.current = showApiPrompt;
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const canSend = (prompt.trim().length > 0 || hasSources) && !isStreaming;

  const settleEntrance = useCallback((): void => {
    setIntro(false);
    if (interactedRef.current) return;
    if (liveAvailable || offline || apiPromptDismissed()) { setMood("idle"); return; }
    setShowApiPrompt(true);
    setMood("api-prompt");
  }, [liveAvailable, offline]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const apply = (dark: boolean) => { setIsDark(dark); if (!dark) setLightMounted(true); };
    const syncTheme = () => apply(isDarkTheme());
    const onThemeSync = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      apply(next === "dark" || (next !== "light" && isDarkTheme()));
    };
    syncTheme();
    window.addEventListener("forma:theme-sync", onThemeSync);
    const observer = typeof MutationObserver !== "undefined" ? new MutationObserver(syncTheme) : null;
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => { window.removeEventListener("forma:theme-sync", onThemeSync); observer?.disconnect(); };
  }, []);

  useEffect(() => {
    if (openQuotesKey > 0 && onCompareManual) setQuotes(true);
  }, [openQuotesKey, onCompareManual]);

  // Top bar "Replay intro": unmount the entrance, then play it again from the top.
  useIntroReplay(() => {
    interactedRef.current = false; setPromptOpen(false); setShowApiPrompt(false); setMood("idle"); setIntro(false);
    window.requestAnimationFrame(() => setIntro(true));
  });

  // Entrance: the full choreography once per session, then either ask for the missing key or rest.
  const entranceDecided = useRef(false);
  useEffect(() => {
    if (entranceDecided.current) return;
    entranceDecided.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { settleEntrance(); return; }
    if (introPlayed()) {
      let alive = true, timer = 0;
      void galleryCalm().then(() => { if (alive) timer = window.setTimeout(settleEntrance, ENTER_MS); });
      return () => { alive = false; window.clearTimeout(timer); };
    }
    rememberIntro();
    setIntro(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A key that lands while the invitation is showing retires it for good.
  useEffect(() => {
    if (!showApiPrompt || (!liveAvailable && !offline)) return;
    rememberApiDismissed();
    setShowApiPrompt(false);
    setMood((current: CompanionMood) => (current === "api-prompt" ? "idle" : current));
  }, [liveAvailable, offline, showApiPrompt]);

  // A refused request (no key, offline…) stops the companion thinking: it listens again.
  const issue = sourceSlot?.issue;
  useEffect(() => { if (issue && mood === "conjuring") setMood("listening"); }, [issue, mood]);
  useEffect(() => () => { if (launchTimer.current) window.clearTimeout(launchTimer.current); }, []);
  useEffect(() => { if (!desktopActive) return; interactedRef.current = true; setMood("idle"); setPromptOpen(false); }, [desktopActive]);

  // Attaching a source is the user's intent to build: open the liquid prompt and listen.
  useEffect(() => {
    if (!hasSources) return;
    interactedRef.current = true;
    setShowApiPrompt(false);
    setPromptOpen(true);
    setMood("listening");
  }, [hasSources]);

  function updatePrompt(next: string): void {
    setPrompt(next);
    if (!next) volatilePrompt.current = false;
    const write = volatilePrompt.current ? setVolatileTabDraft : setTabDraft;
    write("home", "prompt", next.trim() ? next : null);
    const offer = sourceSlot?.composer.pastedOffer;
    if (sourceSlot && offer && offer.after !== next) sourceSlot.onOfferPlainText(null);
  }

  const dismissApiPrompt = useCallback((): void => {
    interactedRef.current = true;
    rememberApiDismissed();
    setShowApiPrompt(false);
    setMood((current: CompanionMood) => (current === "api-prompt" ? "idle" : current));
  }, []);

  const closePrompt = useCallback((): void => {
    pauseGallery(420);
    interactedRef.current = true;
    setPromptOpen(false);
    if (!isStreaming) setMood("idle");
  }, [isStreaming]);

  const togglePrompt = useCallback((): void => {
    pauseGallery(520);
    interactedRef.current = true;
    setIntro(false);
    if (showApiPromptRef.current) dismissApiPrompt();
    if (promptOpenRef.current) { closePrompt(); return; }
    setPromptOpen(true);
    setMood("listening");
  }, [closePrompt, dismissApiPrompt]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if ((!value && !hasSources) || isStreaming) return;
    window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    const orb = document.querySelector('[data-testid="forma-companion-orb"]')?.getBoundingClientRect();
    const origin = { x: orb ? orb.left + orb.width / 2 : window.innerWidth / 2, y: orb ? orb.top + orb.height / 2 : window.innerHeight / 2 };
    playSendFx(inputRef.current);
    const text = value || (fr ? "Analyse mes fichiers" : "Analyze my files");
    pauseGallery(420);
    interactedRef.current = true;
    setMood("conjuring");
    updatePrompt("");
    setPromptOpen(false);
    if (!onLaunchDesktopPrompt) return;
    void import("@/desktop/WindowsDesktopStage");
    if (launchTimer.current) window.clearTimeout(launchTimer.current);
    launchTimer.current = window.setTimeout(() => {
      launchTimer.current = 0;
      onLaunchDesktopPrompt(text, origin);
    }, 260);
  }

  function handlePaste(event: ReactClipboardEvent<HTMLTextAreaElement>): void {
    if (!sourceSlot) return;
    const data = event.clipboardData;
    const text = data.getData("text/plain");
    if (!text && data.files.length > 0) { event.preventDefault(); sourceSlot.composer.onAddFiles(data.files); }
  }

  function handleDrop(event: DragEvent<HTMLElement>): void {
    if (!sourceSlot) return;
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files.length > 0) { sourceSlot.composer.onAddFiles(event.dataTransfer.files); return; }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (text) sourceSlot.composer.onPasteTextAsSource(text);
  }

  function cancelQuotes(): void {
    setQuotes(false);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-testid=forma-companion-orb]")?.focus());
  }

  const auroraLive = useAuroraLive();
  if (quotes && onCompareManual) {
    return (
      <section className="fs-home fm-companion-stage" data-testid="forma-home-canvas" data-has-sources={hasSources} data-returning={returning}
        onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented) cancelQuotes(); }}>
        <div className="fm-companion-quotes relative z-[1] mx-auto w-full max-w-[620px] px-4 pt-5 pb-16 sm:px-6">
          <h1>{fr ? "Comparer des devis" : "Compare quotes"}</h1>
          <EnterQuotes fr={fr} compare={onCompareManual} cancel={cancelQuotes} />
          {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue">{sourceSlot.issue}</p>}
        </div>
      </section>
    );
  }

  useEffect(() => (!desktopActive && (promptOpen || showApiPrompt) ? followHomeTrait(homeRef.current) : undefined), [desktopActive, promptOpen, showApiPrompt]);
  const moodNow: CompanionMood = isStreaming ? "thinking" : mood;
  return (
    <section ref={homeRef} className="fs-home fm-companion-stage" data-testid="forma-home-canvas" data-has-sources={hasSources}
      data-returning={returning} data-dragging={dragOver}
      onDragOver={(event) => { if (!sourceSlot) return; event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
      {isDark ? <RgbPixelBackdrop active={isStreaming} /> : null}
      {lightMounted ? <LivePreviewField workspaces={workspaces ?? EMPTY_WORKSPACES} lang={lang} dimmed={promptOpen} hidden={isDark && !auroraLive} /> : null}
      <div className="fm-companion-center relative z-[1] flex flex-1 flex-col items-center justify-center pb-[124px] min-[880px]:pb-6">
        <div className="fm-companion-stack" data-open={promptOpen ? "true" : "false"} data-desktop-active={desktopActive ? "true" : "false"}
          style={desktopActive ? { opacity: 0, pointerEvents: "none" } : undefined} inert={desktopActive ? true : undefined}>
          {desktopActive ? null : <FormaOrb mood={moodNow} open={promptOpen} lang={lang} onClick={togglePrompt} intro={intro} onIntroEnd={settleEntrance} />}
          <LiquidPromptMorph open={promptOpen} onClose={closePrompt} prompt={prompt} onPromptChange={updatePrompt}
            onSubmit={handleSubmit} onPaste={handlePaste} inputRef={inputRef} isStreaming={isStreaming} canSend={canSend} lang={lang}
            sourceSlot={sourceSlot} showApiPrompt={showApiPrompt}
            onOpenConnectModal={() => { dismissApiPrompt(); onOpenConnect?.(); }}
            onDismissApiPrompt={dismissApiPrompt} onQuickApiKey={onQuickConnectKey} />
          {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue fm-companion-issue">{sourceSlot.issue}</p>}
        </div>
      </div>
      <SavedFolderButton lang={lang} hidden={desktopActive} />
    </section>
  );
}
