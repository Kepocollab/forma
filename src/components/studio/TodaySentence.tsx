import { Fragment, type CSSProperties } from "react";
import { AnimatedValue } from "@/openui/components/blocks/AnimatedValue";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";
import type { SinceChange } from "@/engine/todaySnapshot";
import type { TodayClause } from "@/engine/todayDigest";
import { SinceChip } from "./SinceChip";

/** A labelled workspace fact keeps its title case; a bare sentence start folds. */
export function clausePart(text: string, first: boolean): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (first || !clean) return clean;
  // `label · fact` is a named workspace, not a sentence fragment.
  if (clean.includes(" · ")) return clean;
  if (!/^[A-ZÀ-ÖØ-Þ]/u.test(clean)) return clean;
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

export function clauseConnector(index: number, total: number, lang: "fr" | "en"): string {
  const fr = lang === "fr";
  if (index <= 1) return total === 2 ? (fr ? " et " : " and ") : ", ";
  return fr ? ", et " : ", and ";
}

/** The clause itself names its family when the host has no live workspace to ask. */
export function clauseInk(clause: TodayClause): Ink {
  return workspaceInk({ id: clause.workspaceId, scenarioId: clause.kind === "money" ? "ledger" : clause.kind });
}

export function clauseHandler(onOpen: (id: string) => void, workspaceId: string): () => void {
  return () => onOpen(workspaceId);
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
        return (
          <Fragment key={`${clause.kind}:${clause.workspaceId}`}>
            {index > 0 && <span className="today-join" aria-hidden="true">{clauseConnector(index, visible.length, lang)}</span>}
            <span className="today-clause-wrap" data-testid="today-clause-wrap">
              <button type="button" className={reducedMotion ? "today-token forma-focus-glow" : "today-token today-rise forma-focus-glow"}
                data-ink={ink} data-workspace={clause.workspaceId}
                data-testid="today-clause" style={{ "--i": index } as CSSProperties}
                onClick={clauseHandler(onOpen, clause.workspaceId)}>
                <span className="today-token-text"><AnimatedValue text={clausePart(clause.text, index === 0)} /></span>
              </button>
              {change && <SinceChip change={change} lang={lang} reducedMotion={reducedMotion} />}
            </span>
          </Fragment>
        );
      })}
    </h1>
  );
}
