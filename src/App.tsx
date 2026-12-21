import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { ContextOverlays, buildComposerProps } from "@/components/ContextOverlays";
import { HomeCanvas, type HomeSourceProps } from "@/components/HomeCanvas";
import { TopBar } from "@/components/TopBar";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { GoogleCloudChecklistHost } from "@/components/studio/GoogleCloudChecklist";
import { runThemeWave } from "@/components/studio/themeWave";
import { triggerPhenix } from "@/components/companion/phenix/phenixTrigger";
import { readLiveTraitCenter } from "@/desktop/companionOrigin";
import { LazyLassoLayer, preloadLassoLayer } from "@/desktop/lasso/LazyLassoLayer";
import { armLasso, disarmLasso } from "@/desktop/lasso/lassoEvents";
import { LIVE_ERROR_EVENT, OPEN_LIVE_SETTINGS_EVENT, makeLiveErrorToastData } from "@/desktop/liveErrorNotice";
import { LazySavedCreationsHost } from "@/components/creations/LazySavedCreationsHost";
import { DEFAULT_LIVE_STATUS, fetchLiveStatus, hasSessionLiveKey } from "@/engine/liveSession";
import { DEFAULT_GATEWAY_MODELS } from "@/engine/liveShared";
import type { StreamMode } from "@/engine/types";
import { useContextWorkspace } from "@/hooks/useContextWorkspace";
import { useSessionConnection } from "@/hooks/useSessionConnection";
import type { SavedCreation } from "@/storage/savedCreations";
import "@/openui/encres.css";

const LiveConnectModal = lazy(() => import("@/components/LiveConnectModal").then((m) => ({ default: m.LiveConnectModal })));
const WindowsDesktopStage = lazy(() => import("@/desktop/WindowsDesktopStage").then((m) => ({ default: m.WindowsDesktopStage })));

type Theme = "light" | "dark";
const readInitialTheme = (): Theme => (typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function App() {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const [mode, setMode] = useState<StreamMode>("live");
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectMounted, setConnectMounted] = useState(false);
  const [desktopMode, setDesktopMode] = useState(false);
  const [desktopMounted, setDesktopMounted] = useState(false);
  const [desktopClosing, setDesktopClosing] = useState(false);
  const [desktopSkipBurn, setDesktopSkipBurn] = useState(false);
  const [desktopAvatarMounted, setDesktopAvatarMounted] = useState(false);
  const [desktopPrompt, setDesktopPrompt] = useState<{ id: number; prompt: string; origin: { x: number; y: number } } | null>(null);
  const [desktopOrigin, setDesktopOrigin] = useState<{ x: number; y: number } | null>(null);
  const [desktopCreation, setDesktopCreation] = useState<SavedCreation | null>(null);
  const [desktopFallbackDocSeq, setDesktopFallbackDocSeq] = useState(0);
  const [toastNotice, setToastNotice] = useState<FormaToastData | null>(null);
  const toastSeqRef = useRef(0);
  const desktopExitTimerRef = useRef<number | null>(null);
  const desktopExitAnimRef = useRef<Animation | null>(null);
  const fallbackWaitRef = useRef<{ raf: number; done: (ok: boolean) => void } | null>(null);
  const userOfflineRef = useRef(false);

  const pushToast = useCallback((message: string, undoable?: boolean, onUndo?: () => void, durationMs?: number, modelId?: string) => {
    setToastNotice({
      id: ++toastSeqRef.current,
      message,
      modelId,
      undoable: Boolean(undoable && onUndo),
      durationMs: durationMs ?? (undoable ? 5000 : 2800),
      onUndo: onUndo ? () => { setToastNotice(null); onUndo(); } : undefined,
    });
  }, []);
  const dismissToast = useCallback(() => setToastNotice(null), []);
  const notify = useCallback((message: string) => pushToast(message), [pushToast]);
  const noop = useCallback(() => undefined, []);
  const switchToLive = useCallback(() => { userOfflineRef.current = false; setMode("live"); }, []);
  const useOfflineInstant = useCallback(() => { userOfflineRef.current = true; setMode("instant"); }, []);

  const { liveStatus, applyLiveStatus, selectLiveModel, connection } = useSessionConnection(notify, switchToLive, noop);
  const ctx = useContextWorkspace(notify);

  useEffect(() => {
    document.documentElement.lang = ctx.lang;
    document.title = "TRAIT";
  }, [ctx.lang]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLiveStatus(controller.signal).catch(() => DEFAULT_LIVE_STATUS).then((status) => {
      if (controller.signal.aborted) return;
      applyLiveStatus(status);
      if (status.available || hasSessionLiveKey()) { if (!userOfflineRef.current) setMode("live"); }
      else setMode("instant");
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!liveStatus.available && !hasSessionLiveKey()) setMode("instant");
  }, [liveStatus.available]);

  useEffect(() => {
    const onNotify = (event: Event) => {
      const d = (event as CustomEvent<{ message?: string; undoable?: boolean; durationMs?: number; onUndo?: () => void; modelId?: string }>).detail;
      if (d?.message) pushToast(d.message, d.undoable, d.onUndo, d.durationMs, d.modelId);
    };
    const onLiveError = (event: Event) => {
      const msg = (event as CustomEvent<{ message?: string }>).detail?.message?.trim();
      if (msg) setToastNotice(makeLiveErrorToastData(msg, ctx.lang));
    };
    const onOpenSettings = () => setConnectOpen(true);
    window.addEventListener("forma:notify", onNotify);
    window.addEventListener(LIVE_ERROR_EVENT, onLiveError);
    window.addEventListener(OPEN_LIVE_SETTINGS_EVENT, onOpenSettings);
    return () => {
      window.removeEventListener("forma:notify", onNotify);
      window.removeEventListener(LIVE_ERROR_EVENT, onLiveError);
      window.removeEventListener(OPEN_LIVE_SETTINGS_EVENT, onOpenSettings);
    };
  }, [pushToast, ctx.lang]);

  useEffect(() => { if (connectOpen) { setConnectMounted(true); setToastNotice(null); } }, [connectOpen]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try { localStorage.setItem("forma-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    runThemeWave(next, () => setTheme(next));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.key.toLowerCase() === "t") { event.preventDefault(); toggleTheme(); }
    };
    const onThemeSync = (event: Event) => {
      const next = (event as CustomEvent<{ theme?: unknown }>).detail?.theme;
      if (next === "light" || next === "dark") setTheme(next);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("forma:theme-sync", onThemeSync);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("forma:theme-sync", onThemeSync); };
  }, [toggleTheme]);

  const closeConnect = useCallback(() => setConnectOpen(false), []);
  const openConnect = useCallback(() => setConnectOpen(true), []);
  const clearDesktopPrompt = useCallback(() => setDesktopPrompt(null), []);
  const clearDesktopCreation = useCallback(() => setDesktopCreation(null), []);
  const cancelDesktopExit = useCallback(() => {
    if (desktopExitTimerRef.current !== null) { window.clearTimeout(desktopExitTimerRef.current); desktopExitTimerRef.current = null; }
    desktopExitAnimRef.current?.cancel();
    desktopExitAnimRef.current = null;
    const host = typeof document !== "undefined" ? document.getElementById("forma-desktop-host") : null;
    if (host) {
      host.style.pointerEvents = ""; host.style.transition = ""; host.style.opacity = ""; host.style.transform = "";
      delete host.dataset.closing;
    }
    setDesktopClosing(false);
  }, []);
  const finishDesktopExit = useCallback(() => {
    cancelDesktopExit();
    disarmLasso("desktop-exit");
    setDesktopMode(false); setDesktopMounted(false); setDesktopSkipBurn(false); setDesktopFallbackDocSeq(0);
    setDesktopOrigin(null); setDesktopPrompt(null); setDesktopCreation(null); setDesktopAvatarMounted(false);
  }, [cancelDesktopExit]);
  const requestDesktopExit = useCallback(() => {
    if (desktopClosing) return;
    const host = typeof document !== "undefined" ? document.getElementById("forma-desktop-host") : null;
    if (!host || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { finishDesktopExit(); return; }
    setDesktopMode(false); setDesktopClosing(true);
    host.dataset.closing = "true"; host.style.pointerEvents = "none";
    if (typeof host.animate === "function") {
      desktopExitAnimRef.current?.cancel();
      desktopExitAnimRef.current = host.animate(
        [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.985)" }],
        { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
      );
    } else {
      host.style.transition = "opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      host.style.opacity = "0"; host.style.transform = "scale(0.985)";
    }
    desktopExitTimerRef.current = window.setTimeout(() => { desktopExitTimerRef.current = null; finishDesktopExit(); }, 220);
  }, [desktopClosing, finishDesktopExit]);
  useEffect(() => () => {
    if (desktopExitTimerRef.current !== null) window.clearTimeout(desktopExitTimerRef.current);
    desktopExitAnimRef.current?.cancel();
    if (fallbackWaitRef.current) { window.cancelAnimationFrame(fallbackWaitRef.current.raf); fallbackWaitRef.current.done(false); fallbackWaitRef.current = null; }
  }, []);
  const launchDesktopPrompt = useCallback((prompt: string, origin: { x: number; y: number }) => {
    cancelDesktopExit();
    void import("@/desktop/fx/burnDirector").then((fx) => fx.igniteBurn("reveal", origin.x, origin.y));
    void import("@/desktop/companionRunner");
    setDesktopSkipBurn(false); setDesktopFallbackDocSeq(0); setDesktopOrigin(origin); setDesktopCreation(null);
    setDesktopPrompt({ id: Date.now(), prompt, origin });
    setDesktopMounted(true); setDesktopMode(true);
  }, [cancelDesktopExit]);
  const launchDesktopCreation = useCallback((creation: SavedCreation) => {
    cancelDesktopExit();
    setDesktopSkipBurn(true); setDesktopFallbackDocSeq(0); setDesktopOrigin(readLiveTraitCenter()); setDesktopPrompt(null);
    setDesktopCreation(creation);
    setDesktopMounted(true); setDesktopMode(true);
  }, [cancelDesktopExit]);
  const toggleDesktopMode = useCallback(() => {
    if (desktopMode) { requestDesktopExit(); return; }
    cancelDesktopExit();
    setDesktopOrigin(readLiveTraitCenter()); setDesktopSkipBurn(false); setDesktopFallbackDocSeq(0);
    setDesktopPrompt(null); setDesktopCreation(null);
    setDesktopMounted(true); setDesktopMode(true);
  }, [desktopMode, requestDesktopExit, cancelDesktopExit]);
  const openLassoFallbackDoc = useCallback((): Promise<boolean> => {
    cancelDesktopExit();
    void import("@/desktop/WindowsDesktopStage");
    setDesktopSkipBurn(true); setDesktopOrigin(readLiveTraitCenter()); setDesktopPrompt(null); setDesktopCreation(null);
    setDesktopFallbackDocSeq((n) => n + 1); setDesktopMounted(true); setDesktopMode(true);
    if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve(false);
    if (fallbackWaitRef.current) { window.cancelAnimationFrame(fallbackWaitRef.current.raf); fallbackWaitRef.current.done(false); fallbackWaitRef.current = null; }
    return new Promise<boolean>((resolve) => {
      const deadline = performance.now() + 2500;
      const settle = (ok: boolean) => { fallbackWaitRef.current = null; resolve(ok); };
      const check = () => {
        const pane = document.querySelector<HTMLElement>('.wd-ex-preview-slot[data-open="true"] [data-testid="explorer-preview-pane"]');
        if (pane && pane.getBoundingClientRect().width > 0) { settle(true); return; }
        if (performance.now() >= deadline) { settle(Boolean(document.querySelector(".wd-win"))); return; }
        fallbackWaitRef.current = { raf: window.requestAnimationFrame(check), done: resolve };
      };
      fallbackWaitRef.current = { raf: window.requestAnimationFrame(check), done: resolve };
    });
  }, [cancelDesktopExit]);
  const handleTryTrace = useCallback(() => { void preloadLassoLayer(); armLasso("home-starter"); }, []);
  const handleWarmStarter = useCallback((id: "trace" | "link" | "notebook") => {
    if (id === "trace") { void preloadLassoLayer(); return; }
    void import("@/desktop/WindowsDesktopStage");
    if (id === "notebook") void import("@/desktop/fx/burnDirector");
  }, []);
  const handleLinkTrait = useCallback(() => {
    void openLassoFallbackDoc().then((ok) => {
      if (ok && document.documentElement.dataset.formaDesktop === "on") {
        window.dispatchEvent(new CustomEvent("forma:link-window", { detail: { id: "explorer" } }));
      }
    });
  }, [openLassoFallbackDoc]);

  const sharedComposer = useMemo(() => buildComposerProps(ctx), [ctx]);
  const homeSources: HomeSourceProps = {
    issue: ctx.sourceIssue, clearIssue: ctx.clearIssue, onClearSources: ctx.clearDraftSources, composer: sharedComposer,
    onPasteImageBytes: ctx.onPasteImageBytes, onOfferPlainText: ctx.setPastedOffer, onOpenMention: () => ctx.setMentionOpen(true),
  };
  const liveModels = liveStatus.models.length ? liveStatus.models : DEFAULT_GATEWAY_MODELS;
  const effectiveOffline = mode === "instant" || (!liveStatus.available && !hasSessionLiveKey());

  return (
    <div className="forma-app-shell flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg)]">
      <div className="forma-arrive-top shrink-0">
        <TopBar
          theme={theme} onToggleTheme={toggleTheme} mode={mode} liveAvailable={liveStatus.available} liveStatus={liveStatus}
          onSelectModel={selectLiveModel} onOpenConnectLive={openConnect} onLogoClick={() => { triggerPhenix(); }}
          lang={ctx.lang} onLanguage={ctx.toggleLanguage} onAddFiles={ctx.onAddFiles}
          onPasteTextAsSource={ctx.onPasteTextAsSource} onOpenPasteModal={() => ctx.setPasteModalOpen(true)}
          desktopMode={desktopMode} onLaunchDemo={launchDesktopPrompt} onToggleDesktopMode={toggleDesktopMode}
        />
      </div>

      <div className="forma-arrive-stage min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="forma-main-stage mx-auto w-full max-w-[1220px] px-3.5 pt-2.5 pb-7 sm:px-6 sm:pt-3 sm:pb-5">
          <HomeCanvas
            onLaunchDesktopPrompt={launchDesktopPrompt} onTryTrace={handleTryTrace} onLinkTrait={handleLinkTrait} onWarmStarter={handleWarmStarter} desktopActive={desktopMode && desktopAvatarMounted} isStreaming={false}
            lang={ctx.lang} offline={effectiveOffline} workspaces={[]} liveAvailable={liveStatus.available}
            connectOpen={connectOpen} onOpenConnect={openConnect} sourceSlot={homeSources}
          />
        </main>
      </div>

      {connectMounted ? (
        <Suspense fallback={null}>
          <LiveConnectModal
            lang={ctx.lang} open={connectOpen} isLiveMode={mode === "live"} liveAvailable={liveStatus.available}
            onUseOfflineInstant={useOfflineInstant} onSwitchToLive={switchToLive}
            connected={liveStatus.source === "browser" || liveStatus.source === "session"} onClose={closeConnect}
            onConnect={(config) => connection.connectLiveKey(config, ctx.lang)}
            onDisconnect={() => void connection.disconnectLiveKey(ctx.lang)}
            defaultProvider={liveStatus.provider === "openai-compatible" ? "openai-compatible" : "openui-gateway"}
            defaultModel={liveStatus.available ? liveStatus.model : undefined} models={liveModels} onSelectModel={selectLiveModel}
          />
        </Suspense>
      ) : null}

      <ContextOverlays ctx={ctx} />

      {desktopMounted ? (
        <AppErrorBoundary lang={ctx.lang} onReset={finishDesktopExit}><Suspense fallback={null}>
          <WindowsDesktopStage
            lang={ctx.lang} theme={theme} offline={effectiveOffline} onToggleTheme={toggleTheme}
            skipBurn={desktopSkipBurn} entryOrigin={desktopOrigin} initialPrompt={desktopPrompt}
            onClearInitialPrompt={clearDesktopPrompt} initialCreation={desktopCreation}
            onClearInitialCreation={clearDesktopCreation} fallbackDocSeq={desktopFallbackDocSeq}
            sourceSlot={homeSources} onAvatarMountedChange={setDesktopAvatarMounted} onExit={finishDesktopExit}
          />
        </Suspense></AppErrorBoundary>
      ) : null}

      <LazyLassoLayer lang={ctx.lang} isNative={false} hasTopBar={!desktopMode} hasLiveKey={mode === "live" && (liveStatus.available || hasSessionLiveKey())} onOpenWebFallbackDoc={openLassoFallbackDoc} />
      <LazySavedCreationsHost lang={ctx.lang} onLaunchCreation={desktopMode ? undefined : launchDesktopCreation} />
      <GoogleCloudChecklistHost lang={ctx.lang} />
      <FormaToast toast={connectOpen || desktopMode ? null : toastNotice} lang={ctx.lang} onDismiss={dismissToast} />
    </div>
  );
}
