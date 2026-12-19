/**
 * Top-level native shell (Tauri v2): transparent always-on-top overlay over the real desktop.
 * Twin flames burn the retained app snapshot away to reveal Trait, windows and live OpenUI tools.
 * "Masquer" paints the snapshot, surfaces main underneath, fades the cover and unmounts the stage.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DesktopPromptLaunch } from "../DesktopCompanion";
import { attachBurnTarget, igniteBurn, prepareNativeReveal, releaseBurnCover } from "../fx/burnDirector";
import { releaseFireCover, waitFireReady, warmCoverTexture } from "../fx/burnFire";
import { acquireCover, clearCoverCache, installCoverPrefetch, nextPaint, retainCover, within, type RetainedCover } from "../fx/coverShot";
import { NativeCurtain } from "./NativeCurtain";
import { NativeDesktopStage } from "./NativeDesktopStage";
import {
  createOverlayFocusController, resolveBurnOrigin, resolveHandoffTrait, type OverlayPhase as Phase,
} from "./nativeOverlayFocus";
import {
  LANG_KEY, THEME_KEY, overlayHomeOrigin, paintOverlayTheme, readOverlayLang, readOverlayTheme,
  type OverlayLang as Lang, type OverlayTheme as Theme,
} from "./nativeOverlayEnv";
import { fadeOutReturnCover, prefersReturnReducedMotion } from "./returnCover";
import { prefersStageReducedMotion, prewarmTraitClip } from "./stagePrewarm";
import {
  hideOverlay, notifyCoverPainted, notifyOverlayReady, notifyReturnRevealed,
  onNativeLaunch, onReturnReveal, reportPhase, type NativeLaunchPayload,
} from "./tauriBridge";
import { useNativeHitRegions } from "./useNativeHitRegions";
import "./native.css";

installCoverPrefetch();

export function NativeOverlayRoot() {
  const [phase, setPhase] = useState<Phase>("cover");
  const phaseRef = useRef<Phase>("cover");
  phaseRef.current = phase;
  const focusCtl = useRef(createOverlayFocusController(phaseRef)).current;
  const [theme, setTheme] = useState<Theme>(readOverlayTheme);
  const [lang, setLang] = useState<Lang>(readOverlayLang);
  const [launchPrompt, setLaunchPrompt] = useState<DesktopPromptLaunch | null>(null);
  const [cover, setCover] = useState<RetainedCover | null>(null);
  const [coverPending, setCoverPending] = useState(false);
  const [handoffOrigin, setHandoffOrigin] = useState<{ x: number; y: number } | null>(null);
  const [returnLeaving, setReturnLeaving] = useState(false);
  const [warmStage, setWarmStage] = useState(0);
  const curtainRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const revealSeq = useRef(0), returnSeq = useRef(0), warmTimerRef = useRef(0);
  const returnLeavingRef = useRef(false);
  const retainedCover = useRef<RetainedCover | null>(null);
  const booted = useRef(false);
  const promptSeq = useRef(0);

  useNativeHitRegions(phase === "open");

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.shell;
    root.dataset.shell = "native";
    return () => { if (previous === undefined) delete root.dataset.shell; else root.dataset.shell = previous; };
  }, []);

  useEffect(() => {
    paintOverlayTheme(theme);
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try { window.localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  }, [lang]);

  useEffect(() => {
    prepareNativeReveal();
    let resizeTimer = 0;
    const onResize = () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => prepareNativeReveal(), 90); };
    const onVisibility = () => { if (document.visibilityState === "visible") prepareNativeReveal(); };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => { if (phase !== "revealing") releaseBurnCover(); }, [phase]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => { focusCtl.requestForPointer(event.target); };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [focusCtl]);

  const applyPayload = useCallback((payload: NativeLaunchPayload) => {
    if (payload.theme) { paintOverlayTheme(payload.theme); setTheme(payload.theme); }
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
    setReturnLeaving(false); setWarmStage(0); setHandoffOrigin(null);
    phaseRef.current = "revealing"; void reportPhase(2);
    setCover(null); setCoverPending(true); setPhase("revealing");
    attachBurnTarget(curtainRef.current);
    const token = payload.coverSeq;
    const calm = prefersStageReducedMotion();
    void (async () => {
      const [prepared] = await Promise.all([
        within(acquireCover(token).catch(() => null), 1800, null),
        calm ? Promise.resolve(false) : waitFireReady(700),
      ]);
      if (seq !== revealSeq.current) return;
      const retained = prepared ? retainCover(prepared) : null;
      if (prepared) {
        retainedCover.current = retained;
        if (!calm) warmCoverTexture(prepared.image);
      }
      const handedTrait = prepared
        ? resolveHandoffTrait(prepared.rect, prepared.traitX ?? payload.traitX, prepared.traitY ?? payload.traitY, window.innerWidth, window.innerHeight)
        : null;
      setHandoffOrigin(handedTrait); setCover(retained); setCoverPending(false);
      if (!calm) setWarmStage(1);
      await nextPaint();
      if (seq !== revealSeq.current) return;
      await within(notifyCoverPainted(token), 600, undefined);
      if (seq !== revealSeq.current) return;
      window.clearTimeout(warmTimerRef.current);
      warmTimerRef.current = calm ? 0 : window.setTimeout(() => { warmTimerRef.current = 0; if (seq === revealSeq.current) setWarmStage(2); }, 520);
      const origin = resolveBurnOrigin(prepared ? prepared.rect : null, payload);
      await igniteBurn("reveal", origin.x, origin.y, {
        twin: true, waitForTarget: false, durationMs: 1350, native: true,
        cover: prepared ? { image: prepared.image, ...prepared.rect } : null,
      });
      window.clearTimeout(warmTimerRef.current); warmTimerRef.current = 0;
      if (seq !== revealSeq.current) return;
      attachBurnTarget(null); releaseFireCover(); clearCoverCache(); setCover(null); setCoverPending(false);
      phaseRef.current = "open"; void reportPhase(3); setPhase("open");
    })();
  }, [applyPayload]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void reportPhase(1);
    void notifyOverlayReady().then((pending) => { if (pending) startReveal(pending); });
  }, [startReveal]);

  useEffect(() => onNativeLaunch((payload) => {
    if (phaseRef.current === "open") { applyPayload(payload); focusCtl.requestForLaunch(); return; }
    if (phaseRef.current === "revealing") { applyPayload(payload); return; }
    startReveal(payload);
  }), [applyPayload, focusCtl, startReveal]);

  const enterCover = useCallback(() => {
    revealSeq.current += 1; returnSeq.current += 1; returnLeavingRef.current = false;
    window.clearTimeout(warmTimerRef.current); warmTimerRef.current = 0;
    retainedCover.current = null;
    phaseRef.current = "cover"; void reportPhase(1);
    attachBurnTarget(null); releaseFireCover(); setWarmStage(0); clearCoverCache();
    setLaunchPrompt(null); setCover(null); setCoverPending(false); setHandoffOrigin(null); setReturnLeaving(false); setPhase("cover");
  }, []);

  useEffect(() => {
    const onHide = () => enterCover();
    window.addEventListener("forma-hide", onHide);
    return () => window.removeEventListener("forma-hide", onHide);
  }, [enterCover]);

  useEffect(() => onReturnReveal((seq) => {
    if (phaseRef.current !== "returning" || returnLeavingRef.current) return;
    returnLeavingRef.current = true;
    if (prefersReturnReducedMotion()) { void notifyReturnRevealed(seq); return; }
    setReturnLeaving(true);
    void fadeOutReturnCover(curtainRef.current).then(() => { if (phaseRef.current === "returning") void notifyReturnRevealed(seq); });
  }), []);

  const handleHide = useCallback(() => {
    if (phaseRef.current !== "open") return;
    const retained = retainedCover.current;
    phaseRef.current = "returning";
    if (!retained) { void hideOverlay({ theme, lang, cover: false }).finally(enterCover); return; }
    const seq = ++returnSeq.current;
    void reportPhase(1); attachBurnTarget(null); setLaunchPrompt(null);
    setCover(retained); setCoverPending(false); setPhase("returning");
    void (async () => {
      await nextPaint();
      if (seq !== returnSeq.current || phaseRef.current !== "returning") return;
      void hideOverlay({ theme, lang, cover: true });
    })();
  }, [enterCover, lang, theme]);

  const toggleTheme = useCallback(() => setTheme((current) => (current === "dark" ? "light" : "dark")), []);
  const consumePrompt = useCallback(() => setLaunchPrompt(null), []);
  const coverMode = phase === "revealing" || phase === "returning" ? (coverPending ? "prep" : cover ? "shot" : "paper") : "idle";
  const active = phase === "open";
  const stageMounted = active || (phase === "revealing" && warmStage > 0);
  const prewarmClip = phase === "revealing" && warmStage > 0 && cover && typeof window !== "undefined"
    ? prewarmTraitClip(cover.rect, { w: window.innerWidth, h: window.innerHeight }, overlayHomeOrigin())
    : null;

  return (
    <>
      {!active && (
        <NativeCurtain curtainRef={curtainRef} cover={cover} coverMode={coverMode}
          revealing={phase === "revealing"} returning={phase === "returning"} leaving={returnLeaving} />
      )}
      {stageMounted && (
        <NativeDesktopStage lang={lang} theme={theme} stageRef={stageRef} initialPrompt={launchPrompt}
          onConsumeInitialPrompt={consumePrompt} onToggleTheme={toggleTheme} onHide={handleHide}
          prewarm={!active} hydrated={active || warmStage >= 2} prewarmClip={handoffOrigin ? null : prewarmClip}
          handoffOrigin={handoffOrigin} />
      )}
    </>
  );
}
