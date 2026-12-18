/**
 * Top-level native shell (Tauri v2): a transparent, always-on-top overlay window over the
 * real PC desktop. While idle it paints nothing; when launched (bridge /launch, tray, deep link
 * or direct boot) the snapshot of the real app window is painted edge-for-edge over it, the
 * native shell hides the app, and twin flames burn that snapshot away to reveal the real desktop
 * with Trait, Forma's windows and live OpenUI tools. "Masquer" paints the retained app snapshot,
 * lets the shell resume & paint main underneath, fades the cover onto the live app and unmounts
 * the desktop layer to keep idle RAM/CPU near zero.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DesktopPromptLaunch } from "../DesktopCompanion";
import { attachBurnTarget, igniteBurn, nativeRevealPoint, prepareNativeReveal, releaseBurnCover } from "../fx/burnDirector";
import { acquireCover, clearCoverCache, installCoverPrefetch, nextPaint, within, type PreparedCover } from "../fx/coverShot";
import { NativeCurtain } from "./NativeCurtain";
import { NativeDesktopStage } from "./NativeDesktopStage";
import { prefersStageReducedMotion, prewarmTraitClip } from "./stagePrewarm";
import {
  LANG_KEY, THEME_KEY, overlayHomeOrigin, paintOverlayTheme, readOverlayLang, readOverlayTheme,
  type OverlayLang as Lang, type OverlayTheme as Theme,
} from "./nativeOverlayEnv";
import { fadeOutReturnCover, prefersReturnReducedMotion } from "./returnCover";
import {
  focusOverlay, hideOverlay, notifyCoverPainted, notifyOverlayReady, notifyReturnRevealed,
  onNativeLaunch, onReturnReveal, reportPhase, type NativeLaunchPayload,
} from "./tauriBridge";
import { useNativeHitRegions } from "./useNativeHitRegions";
import "./native.css";

installCoverPrefetch();

type Phase = "cover" | "revealing" | "open" | "returning";

export function NativeOverlayRoot() {
  const [phase, setPhase] = useState<Phase>("cover");
  const phaseRef = useRef<Phase>("cover");
  phaseRef.current = phase;
  const [theme, setTheme] = useState<Theme>(readOverlayTheme);
  const [lang, setLang] = useState<Lang>(readOverlayLang);
  const [launchPrompt, setLaunchPrompt] = useState<DesktopPromptLaunch | null>(null);
  const [cover, setCover] = useState<PreparedCover | null>(null);
  const [coverPending, setCoverPending] = useState(false);
  const [returnLeaving, setReturnLeaving] = useState(false);
  // 0: webview idle, 1: Trait shell mounted under the cover, 2: full stage + dock mounted.
  const [warmStage, setWarmStage] = useState(0);
  const curtainRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const revealSeq = useRef(0);
  const returnSeq = useRef(0);
  const returnLeavingRef = useRef(false);
  const retainedCover = useRef<PreparedCover | null>(null);
  const booted = useRef(false);

  useNativeHitRegions(phase === "open");

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.shell;
    root.dataset.shell = "native";
    return () => {
      if (previous === undefined) delete root.dataset.shell;
      else root.dataset.shell = previous;
    };
  }, []);

  useEffect(() => {
    paintOverlayTheme(theme);
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  }, [theme]);

  useEffect(() => {
    try { window.localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  }, [lang]);

  useEffect(() => {
    // Prewarm while hidden: fire program, reveal geometry/grid and canvas size are all ready before any launch.
    prepareNativeReveal();
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => prepareNativeReveal(), 90);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") prepareNativeReveal();
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    // Once the curtain unmounts (or is back to cover), drop its saved GPU-cover styles.
    if (phase !== "revealing") releaseBurnCover();
  }, [phase]);

  useEffect(() => {
    const onPointerDown = () => { void focusOverlay(); };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  const promptSeq = useRef(0);
  const applyPayload = useCallback((payload: NativeLaunchPayload) => {
    if (payload.theme) {
      // Keep CSS tokens + shader paper/lift in sync before the synchronous first fire frame.
      paintOverlayTheme(payload.theme);
      setTheme(payload.theme);
    }
    if (payload.lang) setLang(payload.lang);
    if (payload.prompt) {
      promptSeq.current += 1;
      setLaunchPrompt({ id: Date.now() + promptSeq.current, prompt: payload.prompt, origin: overlayHomeOrigin() });
    }
  }, []);

  const startReveal = useCallback((payload: NativeLaunchPayload) => {
    applyPayload(payload);
    const seq = ++revealSeq.current;
    returnSeq.current += 1;
    returnLeavingRef.current = false;
    setReturnLeaving(false);
    setWarmStage(0);
    phaseRef.current = "revealing";
    void reportPhase(2);
    setCover(null);
    setCoverPending(true);
    setPhase("revealing");
    // The curtain is already mounted while covered: attach the burn target before awaiting.
    attachBurnTarget(curtainRef.current);
    const token = payload.coverSeq;
    const calm = prefersStageReducedMotion();
    void (async () => {
      const prepared = await within(acquireCover(token).catch(() => null), 900, null);
      if (seq !== revealSeq.current) return;
      if (prepared) retainedCover.current = prepared;
      setCover(prepared);
      setCoverPending(false);
      // Let React commit the snapshot (or paper fallback) and the compositor paint it before hiding main.
      await nextPaint();
      if (seq !== revealSeq.current) return;
      if (!calm) {
        // Mount under the opaque cover: the Trait shell paints its SVG filters first, then the
        // remaining layers + dock mount while the snapshot still hides the stage. The fire then
        // reveals an already-painted Trait and the handoff at burn end only flips props.
        setWarmStage(1);
        await nextPaint();
        if (seq !== revealSeq.current) return;
        setWarmStage(2);
        await nextPaint();
        if (seq !== revealSeq.current) return;
      }
      await within(notifyCoverPainted(token), 600, undefined);
      if (seq !== revealSeq.current) return;
      const origin = nativeRevealPoint();
      await igniteBurn("reveal", origin.x, origin.y, {
        twin: true, waitForTarget: false, durationMs: 1100, native: true,
        cover: prepared ? { image: prepared.image, ...prepared.rect } : null,
      });
      if (seq !== revealSeq.current) return;
      attachBurnTarget(null);
      clearCoverCache();
      setCover(null);
      setCoverPending(false);
      phaseRef.current = "open";
      void reportPhase(3);
      setPhase("open");
    })();
  }, [applyPayload]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void reportPhase(1);
    void notifyOverlayReady().then((pending) => {
      if (pending) startReveal(pending);
    });
  }, [startReveal]);

  useEffect(() => onNativeLaunch((payload) => {
    if (phaseRef.current === "open") {
      applyPayload(payload);
      void focusOverlay();
      return;
    }
    if (phaseRef.current === "revealing") {
      applyPayload(payload);
      return;
    }
    startReveal(payload);
  }), [applyPayload, startReveal]);

  const enterCover = useCallback(() => {
    revealSeq.current += 1;
    returnSeq.current += 1;
    returnLeavingRef.current = false;
    retainedCover.current = null;
    phaseRef.current = "cover";
    void reportPhase(1);
    attachBurnTarget(null);
    setWarmStage(0);
    clearCoverCache();
    setLaunchPrompt(null);
    setCover(null);
    setCoverPending(false);
    setReturnLeaving(false);
    setPhase("cover");
  }, []);

  // Tray "Masquer" or the dock: unmount the desktop layer and keep the curtain ready.
  useEffect(() => {
    const onHide = () => enterCover();
    window.addEventListener("forma-hide", onHide);
    return () => window.removeEventListener("forma-hide", onHide);
  }, [enterCover]);

  // Shell cue: main resumed and painted under the cover; fade it onto live main, then let the shell hide us.
  useEffect(() => onReturnReveal((seq) => {
    if (phaseRef.current !== "returning" || returnLeavingRef.current) return;
    returnLeavingRef.current = true;
    if (prefersReturnReducedMotion()) {
      void notifyReturnRevealed(seq);
      return;
    }
    setReturnLeaving(true);
    void fadeOutReturnCover(curtainRef.current).then(() => {
      if (phaseRef.current === "returning") void notifyReturnRevealed(seq);
    });
  }), []);

  const handleHide = useCallback(() => {
    if (phaseRef.current !== "open") return;
    const retained = retainedCover.current;
    phaseRef.current = "returning";
    if (!retained) {
      // No snapshot was captured at entry: legacy direct return (shell hides overlay + focuses main).
      void hideOverlay({ theme, lang, cover: false }).finally(enterCover);
      return;
    }
    const seq = ++returnSeq.current;
    void reportPhase(1);
    attachBurnTarget(null);
    setLaunchPrompt(null);
    setCover(retained);
    setCoverPending(false);
    setPhase("returning");
    void (async () => {
      // Paint the retained app snapshot at the exact main rect before the shell surfaces main.
      await nextPaint();
      if (seq !== returnSeq.current || phaseRef.current !== "returning") return;
      void hideOverlay({ theme, lang, cover: true });
    })();
  }, [enterCover, lang, theme]);

  const toggleTheme = useCallback(() => setTheme((current) => (current === "dark" ? "light" : "dark")), []);
  const consumePrompt = useCallback(() => setLaunchPrompt(null), []);
  const coverMode = phase === "revealing" || phase === "returning"
    ? (coverPending ? "prep" : cover ? "shot" : "paper")
    : "idle";

  const active = phase === "open";
  const stageMounted = active || (phase === "revealing" && warmStage > 0);
  const prewarmClip = phase === "revealing" && warmStage > 0 && cover && typeof window !== "undefined"
    ? prewarmTraitClip(cover.rect, { w: window.innerWidth, h: window.innerHeight }, overlayHomeOrigin())
    : null;

  return (
    <>
      {!active && (
        <NativeCurtain
          curtainRef={curtainRef}
          cover={cover}
          coverMode={coverMode}
          revealing={phase === "revealing"}
          returning={phase === "returning"}
          leaving={returnLeaving}
        />
      )}
      {stageMounted && (
        <NativeDesktopStage
          lang={lang}
          theme={theme}
          stageRef={stageRef}
          initialPrompt={launchPrompt}
          onConsumeInitialPrompt={consumePrompt}
          onToggleTheme={toggleTheme}
          onHide={handleHide}
          prewarm={!active}
          hydrated={active || warmStage >= 2}
          prewarmClip={prewarmClip}
        />
      )}
    </>
  );
}
