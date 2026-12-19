/**
 * Drawn once, in the desktop's window layer: the liquid that rises from whichever window
 * the avatar is over, the "drop to link" capsule, and the repères of the linked window
 * (portaled to #forma-desktop-host so z:140..143 escape .wd-stage z:60).
 */
import { useEffect, useId, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { desktopHost } from "../fx/burnDirector";
import { ReperesOverlay } from "./ReperesOverlay";
import { prefersReducedMotion } from "./linkPerch";
import type { LinkedWindowInfo } from "./linkTypes";
import { useLinkController } from "./useLinkController";
import "@/styles/link.css";

const LEAVE_EXIT_MS = 210;

interface ShownOverlay {
  readonly win: LinkedWindowInfo;
  readonly session: number;
  readonly leaving: boolean;
}

export function LinkLayer({ lang, enabled = true }: { lang: "fr" | "en"; enabled?: boolean }): JSX.Element {
  const fr = lang === "fr";
  const link = useLinkController(enabled);
  const clipId = `lk-clip-${useId().replace(/:/g, "")}`;
  const { refs } = link;

  // Smooth 210ms GPU exit on both unlink and gone (0ms under reduced-motion or hidden tab);
  // never schedules a timer on initial mount when nothing is shown.
  const [shown, setShown] = useState<ShownOverlay | null>(null);
  const hasShown = shown !== null;
  const shownLeaving = shown?.leaving ?? false;
  useEffect(() => {
    if (link.phase === "linked" && link.info) {
      const nextWin = link.info;
      setShown((cur) => (cur && !cur.leaving && cur.win.id === nextWin.id
        ? { ...cur, win: nextWin }
        : { win: nextWin, session: (cur?.session ?? 0) + 1, leaving: false }));
      return undefined;
    }
    if (!hasShown) return undefined;
    if (prefersReducedMotion() || (typeof document !== "undefined" && document.hidden)) {
      setShown(null);
      return undefined;
    }
    if (!shownLeaving) {
      setShown((cur) => (cur && !cur.leaving ? { ...cur, leaving: true } : cur));
      return undefined;
    }
    const t = window.setTimeout(() => setShown((cur) => (cur?.leaving ? null : cur)), LEAVE_EXIT_MS);
    return () => window.clearTimeout(t);
  }, [link.phase, link.info, link.gone, hasShown, shownLeaving]);

  const portalNode = shown && typeof document !== "undefined"
    ? createPortal(
      <div
        data-link-portal="true"
        data-closing={shown.leaving ? "true" : undefined}
        inert={shown.leaving || undefined}
        style={{ position: "fixed", inset: 0, zIndex: 140, pointerEvents: "none" }}
      >
        <ReperesOverlay
          key={`${shown.win.id}-${shown.session}`}
          win={shown.win}
          lang={lang}
          leaving={shown.leaving}
          onUnlink={link.unlink}
          onApplied={link.splash}
        />
      </div>,
      desktopHost(),
    )
    : null;

  return (
    <>
      <div ref={(el) => { refs.current.layer = el; }} className="lk-layer" aria-hidden="true">
        <div ref={(el) => { refs.current.ring = el; }} className="lk-ring" />
        <svg ref={(el) => { refs.current.svg = el; }} className="lk-skin" data-phase={link.phase}>
          <defs>
            <clipPath id={clipId}><path ref={(el) => { refs.current.clip = el; }} clipRule="evenodd" /></clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}><path ref={(el) => { refs.current.path = el; }} /></g>
          <circle ref={(el) => { refs.current.bead = el; }} r="0" />
        </svg>
        <span ref={(el) => { refs.current.hint = el; }} className="lk-hint" data-show={link.phase === "hover" ? "" : undefined}>
          {fr ? "Lâcher pour relier" : "Drop to link"}
        </span>
      </div>
      {portalNode}
    </>
  );
}
