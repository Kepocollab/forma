/**
 * Top-level native shell (Tauri v2): a transparent, always-on-top overlay window over the
 * real PC desktop. While idle it only paints an opaque Forma curtain; when launched (bridge
 * /launch, tray, deep link or direct boot) twin flames burn the curtain away to reveal the
 * real desktop with Trait, Forma's windows and live OpenUI tools. "Masquer" hides the OS
 * window and unmounts the desktop layer to keep idle RAM/CPU near zero.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FormaMark } from "@/components/FormaMark";
import type { DesktopPromptLaunch } from "../DesktopCompanion";
import { attachBurnTarget, desktopHost, igniteBurn, nativeRevealPoint, prepareNativeReveal, releaseBurnCover } from "../fx/burnDirector";
import { NativeDesktopStage } from "./NativeDesktopStage";
import { focusOverlay, hideOverlay, notifyOverlayReady, onNativeLaunch, reportPhase, type NativeLaunchPayload } from "./tauriBridge";
import { useNativeHitRegions } from "./useNativeHitRegions";
import "./native.css";

type Phase = "cover" | "revealing" | "open";
type Theme = "light" | "dark";
type Lang = "fr" | "en";

const THEME_KEY = "forma-theme";
const LANG_KEY = "forma-native-lang";

function readTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* private mode: fall through */ }
  return "light";
}

function readLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (saved === "fr" || saved === "en") return saved;
  } catch { /* private mode: fall through */ }
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

function homeOrigin(): { x: number; y: number } {
  return { x: Math.max(160, window.innerWidth - 170), y: Math.max(160, window.innerHeight - 178) };
}

function paintTheme(next: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle("dark", next === "dark");
}

export function NativeOverlayRoot() {
  const [phase, setPhase] = useState<Phase>("cover");
  const phaseRef = useRef<Phase>("cover");
  phaseRef.current = phase;
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [lang, setLang] = useState<Lang>(readLang);
  const [launchPrompt, setLaunchPrompt] = useState<DesktopPromptLaunch | null>(null);
  const curtainRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const revealSeq = useRef(0);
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
    paintTheme(theme);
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
      paintTheme(payload.theme);
      setTheme(payload.theme);
    }
    if (payload.lang) setLang(payload.lang);
    if (payload.prompt) {
      promptSeq.current += 1;
      setLaunchPrompt({ id: Date.now() + promptSeq.current, prompt: payload.prompt, origin: homeOrigin() });
    }
  }, []);

  const startReveal = useCallback((payload: NativeLaunchPayload) => {
    applyPayload(payload);
    const seq = ++revealSeq.current;
    phaseRef.current = "revealing";
    void reportPhase(2);
    setPhase("revealing");
    // The curtain is already painted while covered: ignite synchronously (no rAF delay).
    attachBurnTarget(curtainRef.current);
    const origin = nativeRevealPoint();
    void igniteBurn("reveal", origin.x, origin.y, { twin: true, waitForTarget: false, durationMs: 1100, native: true }).then(() => {
      if (seq !== revealSeq.current) return;
      attachBurnTarget(null);
      phaseRef.current = "open";
      void reportPhase(3);
      setPhase("open");
    });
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
    phaseRef.current = "cover";
    void reportPhase(1);
    attachBurnTarget(null);
    setLaunchPrompt(null);
    setPhase("cover");
  }, []);

  // Tray "Masquer" or the dock: unmount the desktop layer and keep the curtain ready.
  useEffect(() => {
    const onHide = () => enterCover();
    window.addEventListener("forma-hide", onHide);
    return () => window.removeEventListener("forma-hide", onHide);
  }, [enterCover]);

  const handleHide = useCallback(() => {
    void hideOverlay().finally(enterCover);
  }, [enterCover]);

  const toggleTheme = useCallback(() => setTheme((current) => (current === "dark" ? "light" : "dark")), []);
  const consumePrompt = useCallback(() => setLaunchPrompt(null), []);

  return (
    <>
      {phase !== "open" && createPortal(
        <div ref={curtainRef} className="ns-curtain" data-testid="native-curtain" data-revealing={phase === "revealing" ? "true" : undefined}>
          <div className="ns-curtain-brand" aria-hidden="true">
            <FormaMark size={36} />
            <span>Forma</span>
          </div>
        </div>,
        desktopHost(),
      )}
      {phase === "open" && (
        <NativeDesktopStage
          lang={lang}
          theme={theme}
          stageRef={stageRef}
          initialPrompt={launchPrompt}
          onConsumeInitialPrompt={consumePrompt}
          onToggleTheme={toggleTheme}
          onHide={handleHide}
        />
      )}
    </>
  );
}
