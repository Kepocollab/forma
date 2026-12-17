import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { ContextLang } from "@/context/types";
import {
  detectDesktopTargetOs,
  isTauriRuntime,
  launchRealDesktopBridge,
  probeRealDesktop,
  type DesktopTargetOs,
} from "@/utils/osPlatform";
import "@/styles/desktopButton.css";
import { PlatformOsIcon, WindowsIcon } from "./OsBrandIcons";
import { RealDesktopPopup, type RealDesktopBridgeState } from "./RealDesktopPopup";

export interface DesktopModeButtonProps {
  lang?: ContextLang;
  active?: boolean;
  onClick?: () => void;
}

export interface RealDesktopButtonProps {
  lang?: ContextLang;
  theme?: "light" | "dark";
  onBeforeOpen?: () => void;
}

type BurnFx = typeof import("@/desktop/fx/burnDirector");
let burnFx: BurnFx | null = null;

/** Warm the desktop chunk and its GPU programs on intent, so the click lights the fire at once. */
const prefetchDesktop = () => {
  void import("@/desktop/WindowsDesktopStage");
  void import("@/desktop/fx/burnDirector").then((fx) => {
    burnFx = fx;
    fx.warmBurn();
  });
};

const warmBurnOnly = () => {
  void import("@/desktop/fx/burnDirector").then((fx) => {
    burnFx = fx;
    fx.warmBurn();
  });
};

export function DesktopModeButton({ lang = "en", active = false, onClick }: DesktopModeButtonProps): JSX.Element {
  const fr = lang === "fr";
  useEffect(() => {
    // Compile the PC's shaders while idle, before any click, but never during the home
    // intro: loading its styles and nodes restyles the whole page (~60 ms, a visible hitch).
    let cancelled = false;
    let idle: number | undefined;
    let timer = 0;
    const attempt = () => {
      if (cancelled) return;
      if (document.querySelector(".intro-stage")) { timer = window.setTimeout(attempt, 1500); return; }
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(() => { if (!cancelled) prefetchDesktop(); }, { timeout: 4000 });
      } else {
        prefetchDesktop();
      }
    };
    timer = window.setTimeout(attempt, 4500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
    };
  }, []);
  const label = fr ? "Essayer ici" : "Try it here";
  const title = fr
    ? "Aperçu Web (Vercel) · Essayer Forma sur un bureau simulé"
    : "Web preview (Vercel) · Try Forma on a simulated desktop";

  return (
    <button
      type="button"
      className="dm-trigger forma-press forma-focus-glow"
      data-testid="desktop-mode-trigger"
      data-active={active ? "true" : "false"}
      aria-pressed={active}
      aria-label={title}
      title={title}
      onClick={(event) => {
        if (!active && burnFx) {
          const r = event.currentTarget.getBoundingClientRect();
          void burnFx.igniteBurn("reveal", r.left + r.width / 2, r.top + r.height / 2);
        }
        onClick?.();
      }}
      onPointerEnter={prefetchDesktop}
      onPointerDown={prefetchDesktop}
      onFocus={prefetchDesktop}
    >
      <WindowsIcon size={15} className="dm-win-icon" />
      <span className="dm-label">{label}</span>
    </button>
  );
}

export function RealDesktopButton({
  lang = "en",
  theme = "dark",
  onBeforeOpen,
}: RealDesktopButtonProps): JSX.Element {
  const fr = lang === "fr";
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeRunRef = useRef(0);
  const [os, setOs] = useState<DesktopTargetOs>(() => detectDesktopTargetOs());
  const [open, setOpen] = useState(false);
  const [bridgeState, setBridgeState] = useState<RealDesktopBridgeState>("idle");

  useEffect(() => {
    setOs(detectDesktopTargetOs());
  }, []);

  const checkBridge = useCallback(async (autoLaunch: boolean): Promise<boolean> => {
    if (isTauriRuntime()) {
      setBridgeState("launched");
      return true;
    }
    setBridgeState("probing");
    const health = await probeRealDesktop();
    if (!health.running) {
      setBridgeState("offline");
      return false;
    }
    if (health.platform === "mac" || health.platform === "windows") {
      setOs(health.platform);
    }
    if (autoLaunch) {
      const launched = await launchRealDesktopBridge({ lang: fr ? "fr" : "en", theme });
      setBridgeState(launched ? "launched" : "ready");
      return launched;
    }
    setBridgeState("ready");
    return true;
  }, [fr, theme]);

  const triggerBurn = async (el: HTMLButtonElement): Promise<void> => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const fx = burnFx ?? await import("@/desktop/fx/burnDirector");
    burnFx = fx;
    await fx.igniteBurn("reveal", cx, cy, { twin: true, waitForTarget: false, durationMs: 950 });
  };

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    onBeforeOpen?.();
    if (open) {
      activeRunRef.current += 1;
      setOpen(false);
      return;
    }
    const runId = ++activeRunRef.current;
    const burnDone = triggerBurn(event.currentTarget);
    const probeDone = checkBridge(true);
    void Promise.all([burnDone, probeDone]).then(([, launched]) => {
      if (activeRunRef.current !== runId) return;
      if (launched && isTauriRuntime()) return;
      setOpen(true);
    });
  };

  const osLabel = os === "mac" ? "Mac" : "Windows";
  const label = fr ? "Tester en réel" : "Test on PC";
  const title = fr
    ? `Tester Forma en réel sur votre ${osLabel}`
    : `Run Forma directly on your ${osLabel} desktop`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="dm-trigger dm-real-trigger forma-press forma-focus-glow"
        data-testid="real-desktop-trigger"
        data-os={os}
        data-active={open ? "true" : "false"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={title}
        title={title}
        onClick={handleClick}
        onPointerEnter={warmBurnOnly}
        onPointerDown={warmBurnOnly}
        onFocus={warmBurnOnly}
      >
        <PlatformOsIcon os={os} size={15} className={os === "mac" ? "dm-apple-icon" : "dm-win-icon"} />
        <span className="dm-label">{label}</span>
      </button>
      <RealDesktopPopup
        anchor={triggerRef}
        open={open}
        os={os}
        onSelectOs={setOs}
        bridgeState={bridgeState}
        onRecheck={() => { void checkBridge(false); }}
        onLaunchBridge={() => { void launchRealDesktopBridge({ lang: fr ? "fr" : "en", theme }).then((ok) => { if (ok) setBridgeState("launched"); }); }}
        close={() => setOpen(false)}
        lang={lang}
      />
    </>
  );
}
