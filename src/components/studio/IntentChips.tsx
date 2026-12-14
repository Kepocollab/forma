import { useRef, type RefObject } from "react";
import { clock } from "@/day/clock";
import type { DayPlan } from "@/day/schedule";
import type { IntentToken } from "@/engine/intentTokens";
import type { ContextLang } from "@/context/types";
import { assumedStartAt, minutesLabel, useDayPlan, useIntentTokens } from "./useIntent";
import "@/styles/intent.css";

export interface IntentChip {
  key: string;
  kind: "deadline" | "start" | "task";
  label: string;
  value: string;
  token?: IntentToken;
  assumed?: true;
}

const counts = {
  en: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }),
} as const;

const RANK: Record<IntentToken["kind"], number> = { deadline: 0, start: 1, task: 2, duration: 2 };

/** Deadline, start (or its declared assumption), then every task the parser counted. */
export function buildChips(
  tokens: readonly IntentToken[],
  plan: DayPlan | null,
  assumedStart: number | null,
  lang: ContextLang,
): IntentChip[] {
  if (!tokens.length) return [];
  const fr = lang === "fr";
  const chips: IntentChip[] = [];
  const ordered = [...tokens].sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.start - b.start);
  for (const token of ordered) {
    if (token.kind === "deadline") {
      chips.push({ key: `deadline-${token.start}`, kind: "deadline", label: fr ? "Échéance" : "Deadline", value: token.label, token });
    } else if (token.kind === "start") {
      chips.push({ key: `start-${token.start}`, kind: "start", label: fr ? "Début" : "Start", value: token.label, token });
    } else if (token.minutes !== null && token.minutes !== undefined) {
      chips.push({
        key: `${token.kind}-${token.start}`, kind: "task", label: token.label,
        value: `· ${minutesLabel(token.minutes, lang)}`, token,
      });
    } else {
      chips.push({ key: `task-${token.start}`, kind: "task", label: token.label, value: "", token });
    }
  }
  if (plan && plan.start === null && assumedStart !== null) {
    chips.splice(Math.min(1, chips.length), 0, {
      key: "assumed-start", kind: "start", label: fr ? "Départ maintenant" : "Start now",
      value: `· ${clock(assumedStart)}`, assumed: true,
    });
  }
  return chips;
}

type Selectable = Pick<HTMLTextAreaElement, "focus" | "setSelectionRange">;

/** Shared by the chip click and its test: focus the field, then select exactly the recognised range. */
export function selectRange(field: Selectable, start: number, end: number): void {
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
}

interface Props {
  text: string;
  lang: ContextLang;
  onSelectToken?: (start: number, end: number) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  now?: Date;
}

export function IntentChips({ text, lang, onSelectToken, textareaRef, now }: Props) {
  const tokens = useIntentTokens(text, lang);
  const plan = useDayPlan(text);
  const root = useRef<HTMLDivElement>(null);
  const fr = lang === "fr";
  const assumed = plan && plan.start === null ? assumedStartAt(now ?? new Date()) : null;
  const chips = buildChips(tokens, plan, assumed, lang);
  const visible = chips.slice(0, 5);
  const hidden = chips.length - visible.length;
  const open = visible.length > 0;

  function pick(chip: IntentChip) {
    const token = chip.token;
    if (!token) return;
    const field = textareaRef?.current
      ?? root.current?.closest("form")?.querySelector<HTMLTextAreaElement>("textarea")
      ?? (typeof document === "undefined" ? null : document.querySelector<HTMLTextAreaElement>(".forma-home-bar textarea"));
    if (field) selectRange(field, token.start, token.end);
    onSelectToken?.(token.start, token.end);
  }

  return (
    <div ref={root} className="intent-chips" data-testid="intent-chips" data-open={open} aria-hidden={open ? undefined : true}>
      <div className="intent-chips-clip">
        <div className="intent-chips-row">
          {visible.map((chip, index) => chip.assumed ? (
            <span key={chip.key} className="intent-chip intent-chip-assumed" data-assumed="true"
              data-testid="intent-chip-assumed" aria-label={`${chip.label} ${chip.value}`}>
              <span className="intent-chip-label">{chip.label}</span>
              <span className="intent-chip-value">{chip.value}</span>
            </span>
          ) : (
            <button key={chip.key} type="button" className="intent-chip forma-focus-glow" data-kind={chip.kind}
              data-testid={`intent-chip-${index}`} aria-label={chip.value ? `${chip.label} ${chip.value}` : chip.label}
              onClick={() => pick(chip)}>
              <span className="intent-chip-label">{chip.label}</span>
              {chip.value && <span className="intent-chip-value">{chip.value}</span>}
            </button>
          ))}
          {hidden > 0 && (
            <span className="intent-chip-more" aria-label={fr ? `${counts.fr.format(hidden)} de plus` : `${counts.en.format(hidden)} more`}>
              +{counts[lang].format(hidden)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
