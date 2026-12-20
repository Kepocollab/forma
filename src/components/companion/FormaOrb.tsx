import { memo, useCallback, useEffect, useRef, useState, type JSX } from "react";
import "@/styles/companion.css";
import { TraitCompanion } from "./trait/TraitCompanion";
import { homeBase, type HomeMood, type TraitCue } from "./trait/traitCues";
import { IntroStage } from "./intro/IntroStage";
import { galleryCalm } from "./galleryMount";
import { PhenixEgg } from "./phenix/PhenixEgg";
import { TraitMemeHost } from "./memes/TraitMemeHost";

export type CompanionMood = HomeMood;

export interface FormaOrbProps {
  mood: CompanionMood;
  open: boolean;
  lang: "fr" | "en";
  onClick: () => void;
  /** Plays the entrance choreography over the companion; it calls onIntroEnd when finished. */
  intro?: boolean;
  onIntroEnd?: () => void;
}

const WINK_AFTER_MS = 1140;
const SETTLE_AFTER_WINK_MS = 980;

const OPEN_LABEL: Record<CompanionMood, { fr: string; en: string }> = {
  entering: { fr: "TRAIT arrive. Ouvrir l’invite", en: "TRAIT is arriving. Open the prompt" },
  wink: { fr: "TRAIT te fait un clin d’œil. Ouvrir l’invite", en: "TRAIT winks. Open the prompt" },
  idle: { fr: "Ouvrir l’invite de TRAIT", en: "Open TRAIT’s prompt" },
  listening: { fr: "TRAIT écoute. Ouvrir l’invite", en: "TRAIT is listening. Open the prompt" },
  thinking: { fr: "TRAIT réfléchit. Ouvrir l’invite", en: "TRAIT is thinking. Open the prompt" },
  conjuring: { fr: "TRAIT prépare ton espace. Ouvrir l’invite", en: "TRAIT is conjuring. Open the prompt" },
  "api-prompt": { fr: "Connecter une clé API à TRAIT", en: "Connect an API key to TRAIT" },
};

/**
 * The home companion: the hand-drawn Trait. It arrives, winks, watches the
 * pointer, listens while the prompt is open and can be dragged, thrown and spun.
 */
export const FormaOrb = memo(function FormaOrb({ mood, open, lang, onClick, intro = false, onIntroEnd }: FormaOrbProps): JSX.Element {
  const [cue, setCue] = useState<TraitCue | null>(null);
  const anchor = useRef<HTMLSpanElement | null>(null);
  const doneRef = useRef(onIntroEnd);
  doneRef.current = onIntroEnd;
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const handleIntroDone = useCallback((): void => {
    doneRef.current?.();
  }, []);
  const [waiting, setWaiting] = useState(() => mood === "entering" && !intro);
  useEffect(() => {
    if (intro || mood !== "entering") { setWaiting(false); return; }
    let live = true, wink = 0, settle = 0;
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setWaiting(false);
      doneRef.current?.();
      return;
    }
    void galleryCalm().then(() => {
      if (!live) return;
      setWaiting(false);
      setCue((prev) => ({ kind: "enter", key: (prev?.key ?? 0) + 1 }));
      wink = window.setTimeout(() => {
        if (!live || moodRef.current !== "entering") return;
        setCue((prev) => ({ kind: "wink", key: (prev?.key ?? 0) + 1 }));
        settle = window.setTimeout(() => {
          if (live && moodRef.current === "entering") doneRef.current?.();
        }, SETTLE_AFTER_WINK_MS);
      }, WINK_AFTER_MS);
    });
    return () => { live = false; window.clearTimeout(wink); window.clearTimeout(settle); };
  }, [intro, mood]);
  const [seenMood, setSeenMood] = useState(mood);
  if (mood !== seenMood) {
    setSeenMood(mood);
    if (mood === "wink") setCue((prev) => ({ kind: "wink", key: (prev?.key ?? 0) + 1 }));
  }
  const label = open ? (lang === "fr" ? "Fermer l’invite de TRAIT" : "Close TRAIT’s prompt") : OPEN_LABEL[mood][lang];

  return (
    <span ref={anchor} className="fm-companion-anchor" data-intro={intro ? "" : undefined} data-waiting={waiting && !intro ? "" : undefined}>
      <TraitCompanion base={homeBase(mood)} cue={cue} tether="free" bounds=".fm-companion-stage"
        label={label} expanded={open} className="fm-companion-trait" testId="forma-companion-orb" onActivate={onClick} />
      {intro && <IntroStage onDone={handleIntroDone} />}
      {!intro && <PhenixEgg anchor={anchor} lang={lang} />}
      {!intro && <TraitMemeHost anchor={anchor} scope="home" />}
    </span>
  );
});
