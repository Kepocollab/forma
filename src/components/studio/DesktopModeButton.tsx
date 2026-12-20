import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { MonitorPlay } from "lucide-react";
import type { ContextLang } from "@/context/types";
import { enterRealDesktop } from "@/desktop/native/tauriBridge";
import { prepareMainCoverHandoff } from "@/desktop/native/mainHandshake";
import {
  detectDesktopTargetOs,
  isTauriRuntime,
  launchRealDesktopBridge,
  probeRealDesktop,
  type DesktopTargetOs,
} from "@/utils/osPlatform";
import "@/styles/desktopButton.css";
import { PlatformOsIcon } from "./OsBrandIcons";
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
const MIN_PROBE_SPIN_MS = 650;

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
    ? "Aperçu Web (Vercel) · Essayer TRAIT sur un bureau simulé"
    : "Web preview (Vercel) · Try TRAIT on a simulated desktop";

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
      <MonitorPlay size={16} strokeWidth={1.85} className="dm-preview-icon" aria-hidden="true" />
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
  const [os, setOs] = useState<DesktopTargetOs>(() => detectDesktopTargetOs());
  const [open, setOpen] = useState(false);
  const [bridgeState, setBridgeState] = useState<RealDesktopBridgeState>("idle");

  useEffect(() => {
    setOs(detectDesktopTargetOs());
    const timer = window.setTimeout(() => {
      if (!document.querySelector(".intro-stage")) warmBurnOnly();
    }, 3200);
    return () => window.clearTimeout(timer);
  }, []);

  const fireTwinBurnAt = useCallback((el: HTMLElement | null) => {
    const r = el?.getBoundingClientRect();
    const cx = r ? r.left + r.width / 2 : window.innerWidth / 2;
    const cy = r ? r.top + r.height / 2 : window.innerHeight / 2;
    if (burnFx) {
      void burnFx.igniteBurn("reveal", cx, cy, { twin: true, waitForTarget: false, durationMs: 920 });
      return;
    }
    void import("@/desktop/fx/burnDirector").then((fx) => {
      burnFx = fx;
      void fx.igniteBurn("reveal", cx, cy, { twin: true, waitForTarget: false, durationMs: 920 });
    });
  }, []);

  const checkBridge = useCallback(async (autoLaunch: boolean, spin = false): Promise<boolean> => {
    if (isTauriRuntime()) {
      setBridgeState("launched");
      return true;
    }
    if (spin) setBridgeState("probing");
    const startedAt = performance.now();
    const health = await probeRealDesktop();
    if (spin) {
      const waitMs = Math.max(0, MIN_PROBE_SPIN_MS - (performance.now() - startedAt));
      if (waitMs > 0) await new Promise((r) => window.setTimeout(r, waitMs));
    }
    if (!health.running) {
      setBridgeState("offline");
      return false;
    }
    if (health.platform === "mac" || health.platform === "windows") setOs(health.platform);
    if (autoLaunch) {
      const launched = await launchRealDesktopBridge({ lang: fr ? "fr" : "en", theme });
      setBridgeState(launched ? "launched" : "ready");
      return launched;
    }
    setBridgeState("ready");
    return true;
  }, [fr, theme]);

  const handleTriggerClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    onBeforeOpen?.();
    if (isTauriRuntime()) {
      const r = event.currentTarget.getBoundingClientRect();
      const burnX = Math.round(r.left + r.width / 2);
      const burnY = Math.round(r.top + r.height / 2);
      const handoff = prepareMainCoverHandoff();
      let launched = false;
      const launch = () => {
        if (launched) return;
        launched = true;
        window.clearTimeout(guard);
        void enterRealDesktop({ lang: fr ? "fr" : "en", theme, ...handoff, burnX, burnY, handoff: true });
      };
      const guard = window.setTimeout(launch, 70);
      if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(() => window.requestAnimationFrame(launch));
      else launch();
      return;
    }
    warmBurnOnly();
    setOpen((prev) => !prev);
  };

  const handleLaunchFromPopup = async (buttonEl: HTMLElement | null): Promise<boolean> => {
    fireTwinBurnAt(buttonEl ?? triggerRef.current);
    return checkBridge(true, true);
  };

  const osLabel = os === "mac" ? "Mac" : "Windows";
  const label = fr ? "Tester en réel" : `Test on ${osLabel}`;
  const title = fr
    ? `Tester TRAIT en réel sur votre ${osLabel}`
    : `Run TRAIT directly on your ${osLabel} desktop`;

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
        onClick={handleTriggerClick}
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
        onRecheck={() => checkBridge(false, true)}
        onLaunch={handleLaunchFromPopup}
        close={() => setOpen(false)}
        lang={lang}
      />
    </>
  );
}
