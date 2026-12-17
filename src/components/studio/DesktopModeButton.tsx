import { useEffect, type JSX } from "react";
import type { ContextLang } from "@/context/types";
import "@/styles/desktopButton.css";

export interface DesktopModeButtonProps {
  lang?: ContextLang;
  active?: boolean;
  onClick?: () => void;
}

export function WindowsIcon({ size = 15, className }: { size?: number; className?: string }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <linearGradient id="forma-win11-grad" x1="1" y1="1" x2="15" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#35B6F7" />
          <stop offset="100%" stopColor="#0078D4" />
        </linearGradient>
      </defs>
      <rect className="dm-pane dm-pane-tl" x="1" y="1" width="6.5" height="6.5" fill="url(#forma-win11-grad)" />
      <rect className="dm-pane dm-pane-tr" x="8.5" y="1" width="6.5" height="6.5" fill="url(#forma-win11-grad)" />
      <rect className="dm-pane dm-pane-bl" x="1" y="8.5" width="6.5" height="6.5" fill="url(#forma-win11-grad)" />
      <rect className="dm-pane dm-pane-br" x="8.5" y="8.5" width="6.5" height="6.5" fill="url(#forma-win11-grad)" />
    </svg>
  );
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
    ? "Aperçu Web (Vercel) · Essayer Forma sur un bureau Windows"
    : "Web preview (Vercel) · Try Forma on a Windows desktop";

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
