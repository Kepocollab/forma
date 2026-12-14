import { useEffect, useState } from "react";
import type { SinceChange } from "@/engine/todaySnapshot";

const VISIBLE_MS = 6000;

function whenOf(label: string, lang: "fr" | "en"): string {
  const tail = label.split(" · ").at(-1)?.trim() ?? "";
  if (!tail) return "";
  if (lang === "fr") {
    if (tail === "depuis hier") return "hier";
    const older = /^depuis le (.+)$/u.exec(tail);
    return older ? `le ${older[1]}` : tail;
  }
  if (tail === "since yesterday") return "yesterday";
  const older = /^since (.+)$/u.exec(tail);
  return older ? `on ${older[1]}` : tail;
}

/** "Done by 11:40" -> "11:40", "Ends December 24" -> "December 24". */
function valueOf(before: string, lang: "fr" | "en"): string {
  if (before === "Day complete") return "complete";
  if (before === "Journée terminée") return "terminée";
  const time = /\b\d{1,2}:\d{2}(?:\s\+\d+)?/u.exec(before);
  if (time) return time[0];
  const frenchDate = lang === "fr" ? /^Fin le (.+)$/u.exec(before) : null;
  if (frenchDate?.[1]) return `le ${frenchDate[1]}`;
  const stripped = before.replace(/^(?:Done by|Ends|Fin à)\s+/u, "").trim();
  return stripped || before.trim();
}

/** "was 11:40 yesterday" / "était 11:40 hier", from one real previous measure. */
export function sinceChipText(change: SinceChange, lang: "fr" | "en"): string {
  const verb = lang === "fr" ? "était" : "was";
  const when = whenOf(change.label, lang);
  const value = valueOf(change.before, lang);
  return when ? `${verb} ${value} ${when}` : `${verb} ${value}`;
}

export interface SinceChipProps {
  change: SinceChange;
  lang: "fr" | "en";
  reducedMotion: boolean;
}

/**
 * One quiet delta after its clause. It announces itself for six seconds on
 * the day's first look, then steps back visually while staying in the
 * accessibility tree and returning on hover or keyboard focus.
 */
export function SinceChip({ change, lang, reducedMotion }: SinceChipProps) {
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setTimeout(() => setFaded(true), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [reducedMotion]);
  const full = `${change.label} · ${change.before}`;
  return (
    <span className="today-since" data-testid="today-since" data-shown={!faded || reducedMotion}
      title={full} aria-description={full}>
      {sinceChipText(change, lang)}
    </span>
  );
}
