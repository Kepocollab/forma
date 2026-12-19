import type { JSX } from "react";
import { Clapperboard } from "lucide-react";
import type { ContextLang } from "@/context/types";
import { requestIntroReplay } from "@/components/companion/intro/introReplay";

export interface ReplayIntroButtonProps {
  lang?: ContextLang;
  onHome?: boolean;
  /** Opens the home first when a workspace is shown. */
  goHome?: () => void;
}

/** Plays the home entrance (wall of chat, snap, wave) again. */
export function ReplayIntroButton({ lang = "en", onHome = false, goHome }: ReplayIntroButtonProps): JSX.Element {
  const label = lang === "fr" ? "Rejouer l'intro" : "Replay intro";
  return (
    <button type="button" className="fs-icon fs-replay-btn forma-press forma-focus-glow" data-testid="replay-intro"
      aria-label={label} title={label} onClick={() => requestIntroReplay(onHome, goHome)}>
      <Clapperboard size={17} aria-hidden="true" />
    </button>
  );
}
