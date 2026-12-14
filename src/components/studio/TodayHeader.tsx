import "@/styles/today.css";
import type { ReactNode } from "react";
import type { Ink } from "@/openui/workspaceInk";
import type { OpenLoop, TodayDigest } from "@/engine/todayDigest";
import { useReducedMotion } from "@/hooks/useToday";
import { OpenLoops } from "./OpenLoops";
import { TodaySentence } from "./TodaySentence";

export interface TodayHeaderProps {
  digest: TodayDigest;
  lang: "fr" | "en";
  /** Quiet sample notice, rendered above the greeting when the host has one. */
  sampleBanner?: ReactNode;
  /** Local ISO day, used only for the quiet date beside the greeting. */
  date?: string;
  /** Overrides the live media query; tests and server renders pass it explicitly. */
  reducedMotion?: boolean;
  onOpen: (workspaceId: string) => void;
  onCarry: (loop: OpenLoop) => boolean;
  onUndoCarry: (workspaceId: string) => boolean;
  inkFor?: (workspaceId: string) => Ink;
}

export function greetingWord(greeting: TodayDigest["greeting"], lang: "fr" | "en"): string {
  if (lang === "fr") return greeting === "evening" || greeting === "night" ? "Bonsoir" : "Bonjour";
  if (greeting === "morning") return "Good morning";
  if (greeting === "afternoon") return "Good afternoon";
  return "Good evening";
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function greetingDate(date: string | undefined, lang: "fr" | "en"): string {
  if (!date) return "";
  const value = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) return "";
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  let format = dateFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    dateFormats.set(locale, format);
  }
  const label = format.format(value);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * The returning home opens on one answer rather than an inventory. When no
 * space can answer, it falls back to the exact "My spaces" heading so the
 * page never shows an empty briefing.
 */
export function TodayHeader({
  digest, lang, sampleBanner, date, reducedMotion, onOpen, onCarry, onUndoCarry, inkFor,
}: TodayHeaderProps) {
  const fr = lang === "fr";
  const preferred = useReducedMotion();
  const quiet = reducedMotion ?? preferred;
  const empty = digest.clauses.length === 0;
  const loops = digest.loops.length > 0
    ? <OpenLoops loops={digest.loops} lang={lang} reducedMotion={quiet} onOpen={onOpen}
        onCarry={onCarry} onUndo={onUndoCarry} inkFor={inkFor} />
    : null;

  if (empty) {
    return (
      <header className="today-head" data-empty="true" data-motion={quiet ? "off" : "on"}>
        {sampleBanner}
        <h1 className="today-fallback">
          <span className="forma-mask-clip">
            <span className="forma-home-mask-roll">{fr ? "Mes espaces" : "My spaces"}</span>
          </span>
        </h1>
        {loops}
      </header>
    );
  }

  const day = greetingDate(date, lang);
  return (
    <header className="today-head" data-motion={quiet ? "off" : "on"}>
      {sampleBanner}
      <p className="today-greet">
        <span className={quiet ? "today-greet-word" : "today-greet-word today-greet-in"}>
          {greetingWord(digest.greeting, lang)}
        </span>
        {day && <span className="today-greet-date">{day}</span>}
      </p>
      <TodaySentence clauses={digest.clauses} since={digest.since} lang={lang}
        reducedMotion={quiet} onOpen={onOpen} inkFor={inkFor} />
      {loops}
    </header>
  );
}

export interface ExampleMorningLinkProps {
  lang: "fr" | "en";
  onClick: () => void;
}

/** First-run invitation: three synthetic spaces, opened by the host. */
export function ExampleMorningLink({ lang, onClick }: ExampleMorningLinkProps) {
  return (
    <button type="button" className="today-example forma-focus-glow forma-press" onClick={onClick}
      data-testid="today-example">
      {lang === "fr" ? "Voir un exemple de matin" : "See an example morning"}
    </button>
  );
}
