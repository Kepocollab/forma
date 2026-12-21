import "@/styles/workshop.css";
import "@/styles/homeHero.css";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent, type FormEvent } from "react";
import { useAuroraLive } from "./studio/aurora/useAuroraLive";
import { RgbPixelBackdrop } from "./studio/RgbPixelBackdrop";
import { isDarkTheme } from "./studio/rgbBackdropPalette";
import { FormaOrb, type CompanionMood } from "./companion/FormaOrb";
import { LiquidPromptMorph } from "./companion/LiquidPromptMorph";
import { readLiveTraitCenter } from "@/desktop/companionOrigin";
import { playSendFx } from "./companion/send/sendFx";
import { matchTraitMemePrompt, triggerTraitMeme } from "./companion/memes/memeTrigger";
import { followHomeTrait } from "./companion/followTrait";
import { LivePreviewField } from "./companion/LivePreviewField";
import { pauseGallery } from "./companion/galleryMount";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { setTabDraft, setVolatileTabDraft, isVolatileTabDraft, tabDrafts } from "@/engine/tabDraft";
import type { PasteOffer } from "@/engine/composerDrafts";
import type { ContextLang } from "@/context/types";
import type { SourceComposerBarProps } from "@/components/context";
import { useIntroReplay } from "./companion/intro/introReplay";
import { SavedFolderButton } from "./creations/SavedFolderIcon";
import { GridRevealRow } from "./studio/GridRevealRow";
import { HomeHeroHeader, HomeRecentCreations, HomeStarterChips } from "./HomeHeroStarters";

export interface HomeSourceProps {
  issue?: string;
  onWorkingCopy?: (preserveDraft: boolean) => void;
  clearIssue?: () => void;
  onClearSources?: () => void;
  composer: Omit<SourceComposerBarProps, "isHome">;
  onPasteImageBytes: (bytes: Uint8Array, mimeType?: string, title?: string) => void;
  onOfferPlainText: (offer: PasteOffer | null) => void;
  onOpenMention: () => void;
}

export interface HomeCanvasProps {
  onLaunchDesktopPrompt?: (prompt: string, origin: { x: number; y: number }) => void;
  onTryTrace?: () => void;
  onLinkTrait?: () => void;
  onWarmStarter?: (id: "trace" | "link" | "notebook") => void;
  desktopActive?: boolean;
  isStreaming?: boolean;
  lang?: ContextLang;
  /** The living workspaces drawn as the companion field behind the orb. */
  workspaces?: readonly SavedWorkspace[];
  /** True once a live key is configured, so the entrance never nags for one. */
  liveAvailable?: boolean;
  connectOpen?: boolean;
  onOpenConnect?: () => void;
  sourceSlot?: HomeSourceProps;
  offline?: boolean;
}

const API_DISMISSED_KEY = "forma-api-prompt-dismissed";
const EMPTY_WORKSPACES: readonly SavedWorkspace[] = [];
const prefersReducedMotion = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function rememberApiDismissed(): void {
  try { window.sessionStorage.setItem(API_DISMISSED_KEY, "1"); } catch { /* private mode */ }
}

export function HomeCanvas({
  isStreaming = false, lang = "en", workspaces, liveAvailable = false, connectOpen = false, onOpenConnect,
  sourceSlot, offline, onLaunchDesktopPrompt, onTryTrace, onLinkTrait, onWarmStarter, desktopActive = false,
}: HomeCanvasProps) {
  const fr = lang === "fr";
  const returning = (workspaces?.length ?? 0) > 0;
  const [prompt, setPrompt] = useState(() => {
    const saved = tabDrafts("home").prompt;
    return typeof saved === "string" ? saved : "";
  });
  const [promptOpen, setPromptOpen] = useState(true);
  const [showApiPrompt, setShowApiPrompt] = useState(false);
  const [mood, setMood] = useState<CompanionMood>("listening");
  const [intro, setIntro] = useState(false);
  const [memeStage, setMemeStage] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [isDark, setIsDark] = useState(isDarkTheme);
  const [darkMounted, setDarkMounted] = useState(isDarkTheme);
  const [lightMounted, setLightMounted] = useState(() => !isDarkTheme());
  const homeRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const launchTimer = useRef(0);
  const replayRaf = useRef(0);
  const volatilePrompt = useRef(isVolatileTabDraft("home", "prompt"));
  const interactedRef = useRef(false);
  const prevDesktopRef = useRef(desktopActive);
  const promptOpenRef = useRef(promptOpen);
  promptOpenRef.current = promptOpen;
  const showApiPromptRef = useRef(showApiPrompt);
  showApiPromptRef.current = showApiPrompt;
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const canSend = (prompt.trim().length > 0 || hasSources) && !isStreaming;

  const settleEntrance = useCallback((): void => {
    setIntro(false);
    setShowApiPrompt(false);
    setPromptOpen(true);
    setMood("listening");
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const apply = (dark: boolean) => { setIsDark(dark); if (dark) setDarkMounted(true); else setLightMounted(true); };
    const syncTheme = () => apply(isDarkTheme());
    const onThemeSync = (e: Event) => {
      const raw = (e as CustomEvent<string | { theme?: string }>).detail;
      const next = typeof raw === "string" ? raw : raw?.theme;
      apply(next === "dark" || (next !== "light" && isDarkTheme()));
    };
    syncTheme();
    window.addEventListener("forma:theme-sync", onThemeSync);
    const observer = typeof MutationObserver !== "undefined" ? new MutationObserver(syncTheme) : null;
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => { window.removeEventListener("forma:theme-sync", onThemeSync); observer?.disconnect(); };
  }, []);

  // Top bar "Replay intro": unmount the entrance, then play it again from the top.
  useIntroReplay(() => {
    interactedRef.current = false;
    if (replayRaf.current) window.cancelAnimationFrame(replayRaf.current);
    setMemeStage(false); setPromptOpen(false); setShowApiPrompt(false); setMood("idle"); setIntro(false);
    replayRaf.current = window.requestAnimationFrame(() => {
      replayRaf.current = 0;
      setIntro(true);
    });
  });

  // Entrance: default directly to the focused prompt; keep Replay Intro available from the menu.
  useEffect(() => {
    if (prefersReducedMotion()) settleEntrance();
  }, [settleEntrance]);

  // A key that lands while the invitation is showing retires it for good.
  useEffect(() => {
    if (!showApiPrompt || (!liveAvailable && !offline)) return;
    rememberApiDismissed();
    setShowApiPrompt(false);
    setMood((current: CompanionMood) => (current === "api-prompt" ? "idle" : current));
  }, [liveAvailable, offline, showApiPrompt]);

  // A refused request (no key, offline…) stops the companion thinking: it listens again.
  const issue = sourceSlot?.issue;
  const lastIssueRef = useRef("");
  if (issue) lastIssueRef.current = issue;
  const displayedIssue = issue || lastIssueRef.current;
  useEffect(() => { if (issue && mood === "conjuring") setMood("listening"); }, [issue, mood]);
  useEffect(() => () => {
    if (launchTimer.current) window.clearTimeout(launchTimer.current);
    if (replayRaf.current) window.cancelAnimationFrame(replayRaf.current);
  }, []);
  const showApiOnboarding = showApiPrompt && !connectOpen;
  useEffect(() => (!desktopActive && !intro && showApiOnboarding ? followHomeTrait(homeRef.current) : undefined), [desktopActive, intro, showApiOnboarding]);
  useEffect(() => {
    const wasActive = prevDesktopRef.current;
    prevDesktopRef.current = desktopActive;
    if (desktopActive) { interactedRef.current = true; setMemeStage(false); setPromptOpen(true); setMood("listening"); return; }
    if (wasActive) { setPromptOpen(true); setMood("listening"); }
  }, [desktopActive]);

  useEffect(() => {
    if (desktopActive || intro || promptOpen) return;
    const t = window.setTimeout(() => { setPromptOpen(true); setMood("listening"); }, 480);
    return () => window.clearTimeout(t);
  }, [desktopActive, intro, promptOpen]);

  // Attaching a source is the user's intent to build: open the liquid prompt and listen.
  useEffect(() => {
    if (!hasSources) return;
    interactedRef.current = true;
    setShowApiPrompt(false);
    setPromptOpen(true);
    setMood("listening");
  }, [hasSources]);

  function updatePrompt(next: string): void {
    if (!prompt && next.trim()) void import("@/desktop/WindowsDesktopStage");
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
    if (!promptOpenRef.current) setPromptOpen(true);
    setMood("listening");
    inputRef.current?.focus({ preventScroll: true });
  }, [dismissApiPrompt]);

  const handleOpenConnectModal = useCallback((): void => {
    onOpenConnect?.();
  }, [onOpenConnect]);

  const launchPrompt = useCallback((rawText: string): void => {
    const value = rawText.trim();
    if ((!value && !hasSources) || isStreaming) return;
    if (value) {
      const meme = matchTraitMemePrompt(value);
      if (meme && triggerTraitMeme({ ...meme, onDone: () => { setMemeStage(false); setMood("listening"); } })) {
        setPrompt(""); volatilePrompt.current = false; setTabDraft("home", "prompt", null); inputRef.current?.blur(); setMemeStage(true); return;
      }
    }
    window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    const origin = readLiveTraitCenter('[data-testid="forma-companion-orb"]') ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    playSendFx(inputRef.current);
    const text = value || (fr ? "Analyse mes fichiers" : "Analyze my files");
    pauseGallery(420);
    interactedRef.current = true;
    setMood("conjuring");
    setPrompt("");
    volatilePrompt.current = false;
    setTabDraft("home", "prompt", null);
    setPromptOpen(false);
    if (!onLaunchDesktopPrompt) return;
    void import("@/desktop/WindowsDesktopStage");
    if (launchTimer.current) { window.clearTimeout(launchTimer.current); launchTimer.current = 0; }
    if (prefersReducedMotion()) {
      onLaunchDesktopPrompt(text, origin);
      return;
    }
    launchTimer.current = window.setTimeout(() => {
      launchTimer.current = 0;
      onLaunchDesktopPrompt(text, origin);
    }, 220);
  }, [fr, hasSources, isStreaming, onLaunchDesktopPrompt]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    launchPrompt(prompt);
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

  const auroraLive = useAuroraLive();
  const moodNow: CompanionMood = isStreaming ? "thinking" : mood;
  const galleryDimmed = (promptOpen || mood === "conjuring" || isStreaming) && !intro;
  const placeholder = fr
    ? "Décris un micro-outil…"
    : "Describe a micro-app you want...";
  return (
    <section ref={homeRef} className="fs-home fm-companion-stage" data-testid="forma-home-canvas" data-has-sources={hasSources}
      data-returning={returning} data-dragging={dragOver}
      onDragOver={(event) => { if (!sourceSlot) return; event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
      {lightMounted ? <LivePreviewField workspaces={workspaces ?? EMPTY_WORKSPACES} lang={lang} dimmed={galleryDimmed} hidden={isDark && !auroraLive} skipReveal={auroraLive} /> : null}
      {darkMounted ? <RgbPixelBackdrop active={isStreaming} hidden={!isDark && !auroraLive} /> : null}
      <div className="fm-companion-center relative z-[2] flex flex-1 flex-col items-center justify-center pb-[124px] min-[880px]:pb-6">
        <div className="fm-companion-stack" data-open={promptOpen ? "true" : "false"} data-persistent="true" data-intro-active={intro ? "true" : "false"} data-desktop-active={desktopActive ? "true" : "false"} data-meme-stage={memeStage ? "true" : undefined}
          style={desktopActive ? { opacity: 0, visibility: "hidden", pointerEvents: "none" } : undefined} inert={desktopActive ? true : undefined}>
          <HomeHeroHeader lang={lang} hidden={intro} />
          {desktopActive ? null : <FormaOrb mood={moodNow} open={promptOpen} lang={lang} onClick={togglePrompt} intro={intro} onIntroEnd={settleEntrance} />}
          <LiquidPromptMorph open={promptOpen && !intro} persistent placeholder={placeholder} onClose={closePrompt} prompt={prompt} onPromptChange={updatePrompt}
            onSubmit={handleSubmit} onPaste={handlePaste} inputRef={inputRef} isStreaming={isStreaming} canSend={canSend} lang={lang}
            sourceSlot={sourceSlot} showApiPrompt={showApiOnboarding}
            onOpenConnectModal={handleOpenConnectModal} />
          <HomeStarterChips lang={lang} disabled={isStreaming} hidden={intro} onSelect={launchPrompt} onTryTrace={onTryTrace} onLinkTrait={onLinkTrait} onWarmStarter={onWarmStarter} />
          <HomeRecentCreations lang={lang} disabled={isStreaming} hidden={intro} />
          <GridRevealRow open={Boolean(issue)} className="fm-companion-issue">
            {displayedIssue ? <p role="status" data-testid="source-issue" className="fs-issue">{displayedIssue}</p> : null}
          </GridRevealRow>
        </div>
      </div>
      <SavedFolderButton lang={lang} hidden={desktopActive} />
    </section>
  );
}
