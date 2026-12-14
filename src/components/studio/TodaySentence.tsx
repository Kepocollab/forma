import { type CSSProperties } from "react";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";
import type { SinceChange } from "@/engine/todaySnapshot";
import type { TodayClause } from "@/engine/todayDigest";
import { clauseConnector, clauseText, type DigestLang } from "@/engine/todaySentence";
import { SinceChip } from "./SinceChip";

/** The clause itself names its family when the host has no live workspace to ask. */
export function clauseInk(clause: TodayClause): Ink {
  return workspaceInk({ id: clause.workspaceId, scenarioId: clause.kind === "money" ? "ledger" : clause.kind });
}

export function clauseHandler(onOpen: (id: string) => void, workspaceId: string): () => void {
  return () => onOpen(workspaceId);
}

/** "Open Example · spending" — the same words for the tooltip and the button name. */
export function clauseName(clause: TodayClause, lang: DigestLang): string {
  return `${lang === "fr" ? "Ouvrir" : "Open"} ${clause.title}`;
}

/** Only the fractional cents drop a size; the amount itself stays whole. */
function TokenBody({ text, cents }: { text: string; cents?: string }) {
  const at = cents ? text.indexOf(cents) : -1;
  if (!cents || at <= 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="today-cents">{cents}</span>
      {text.slice(at + cents.length)}
    </>
  );
}

export interface TodaySentenceProps {
  clauses: readonly TodayClause[];
  since?: readonly SinceChange[];
  lang: "fr" | "en";
  reducedMotion: boolean;
  onOpen: (id: string) => void;
  inkFor?: (workspaceId: string) => Ink;
}

/** One h1-level sentence; every clause is a real button in its workspace ink. */
export function TodaySentence({ clauses, since = [], lang, reducedMotion, onOpen, inkFor }: TodaySentenceProps) {
  const visible = clauses.slice(0, 3);
  return (
    <h1 className="today-sentence" data-testid="today-sentence">
      {visible.map((clause, index) => {
        const change = since.find(entry => entry.workspaceId === clause.workspaceId);
        const ink = inkFor?.(clause.workspaceId) ?? clauseInk(clause);
        const name = clauseName(clause, lang);
        const text = clauseText(clause, index, index > 0 ? visible[index - 1] : undefined);
        return (
          <span key={`${clause.kind}:${clause.workspaceId}`} className="today-clause-wrap" data-testid="today-clause-wrap">
            {index > 0 && (
              <span className="today-join" aria-hidden="true">
                {clauseConnector(index, visible.length, lang)}
              </span>
            )}
            <span role="button" tabIndex={0} className={reducedMotion ? "today-token forma-focus-glow" : "today-token today-rise forma-focus-glow"}
              data-ink={ink} data-workspace={clause.workspaceId} data-testid="today-clause"
              style={{ "--i": index } as CSSProperties} title={name} aria-label={name}
              onClick={clauseHandler(onOpen, clause.workspaceId)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(clause.workspaceId); }
              }}>
              <span className="today-token-text"><TokenBody text={text} cents={clause.cents} /></span>
            </span>
            {change && <SinceChip change={change} lang={lang} reducedMotion={reducedMotion} />}
          </span>
        );
      })}
      {"."}
    </h1>
  );
}
