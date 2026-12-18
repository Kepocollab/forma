/**
 * Drawn once, in the desktop's window layer: the liquid that rises from whichever window
 * the avatar is over, the "drop to link" capsule, the reading line, and the repères of the
 * linked window. Nothing here knows which apps exist: windows are found in the page.
 */
import { useEffect, useId, useState, type JSX } from "react";
import { ReperesOverlay } from "./ReperesOverlay";
import type { LinkedWindowInfo } from "./linkTypes";
import { useLinkController } from "./useLinkController";
import "@/styles/link.css";

export function LinkLayer({ lang, enabled = true }: { lang: "fr" | "en"; enabled?: boolean }): JSX.Element {
  const fr = lang === "fr";
  const link = useLinkController(enabled);
  const clipId = `lk-clip-${useId().replace(/:/g, "")}`;
  const { refs } = link;

  // The chat stays a beat after a manual unlink so it can fade out; a closed or minimised
  // window is never followed by an orphan overlay, it leaves immediately.
  const [shown, setShown] = useState<{ win: LinkedWindowInfo; leaving: boolean } | null>(null);
  useEffect(() => {
    if (link.phase === "linked" && link.info) { setShown({ win: link.info, leaving: false }); return undefined; }
    if (link.gone) { setShown(null); return undefined; }
    setShown((cur) => (cur && !cur.leaving ? { ...cur, leaving: true } : cur));
    const t = window.setTimeout(() => setShown((cur) => (cur?.leaving ? null : cur)), 180);
    return () => window.clearTimeout(t);
  }, [link.phase, link.info, link.gone]);

  const visible = shown && !link.gone ? shown : null;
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
      {visible ? (
        <ReperesOverlay key={visible.win.id} win={visible.win} lang={lang} leaving={visible.leaving} onUnlink={link.unlink} onApplied={link.splash} />
      ) : null}
    </>
  );
}
