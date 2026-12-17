import { useEffect, useRef } from "react";

/** Asks the home to play its entrance again (top bar "Replay intro"). */
export const REPLAY_INTRO_EVENT = "forma:replay-intro";
/** Same session flag HomeCanvas reads: cleared, the next home mount plays the full intro. */
const INTRO_KEY = "forma-intro-played";

export function requestIntroReplay(onHome: boolean, goHome?: () => void): void {
  if (onHome) { window.dispatchEvent(new Event(REPLAY_INTRO_EVENT)); return; }
  try { window.sessionStorage.removeItem(INTRO_KEY); } catch { /* private mode */ }
  goHome?.();
}

/** Runs `replay` when a replay is requested while the home is shown. */
export function useIntroReplay(replay: () => void): void {
  const latest = useRef(replay);
  latest.current = replay;
  useEffect(() => {
    const run = () => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      latest.current();
    };
    window.addEventListener(REPLAY_INTRO_EVENT, run);
    return () => window.removeEventListener(REPLAY_INTRO_EVENT, run);
  }, []);
}
