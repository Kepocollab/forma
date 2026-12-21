import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GridRevealRow } from "@/components/studio/GridRevealRow";
import { usePanelPresence } from "@/components/studio/Popup";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import { useRetainedValue } from "./chipTrayMotion";

interface TransferEffect { id: string; label: string; before: string; after: string; }
type NumberTransferPreview = (value: string) => readonly TransferEffect[];

export type WorkspaceValuePickup = {
  anchor: HTMLElement;
  preview?: NumberTransferPreview;
  name: string;
  current: string;
  project: (fact: WorkspaceFact) => { value: string } | { problem: string };
};
export type PickupWitness = Pick<WorkspaceValuePickup,"anchor"|"name"|"current"> & {
  value:string; key:string; effects?: readonly TransferEffect[];
};

export function pickupWitness(pickup: WorkspaceValuePickup, fact: WorkspaceFact): PickupWitness | null {
  const projected = pickup.project(fact);
  return "value" in projected ? { anchor:pickup.anchor, name:pickup.name, current:pickup.current, value: projected.value, key: fact.key, effects:pickup.preview?.(fact.value) } : null;
}
export const samePickup = (a: PickupWitness, b: PickupWitness | null) =>
  !!b && a.anchor === b.anchor && a.name === b.name && a.current === b.current && a.key === b.key && a.value === b.value &&
    JSON.stringify(a.effects)===JSON.stringify(b.effects);

/** Strip a repeated label only for the visible row, never from a chosen fact. */
export function displayedFactValue(label: string, value: string): string {
  const name = label.trim();
  const text = value.trim();
  if (!name || !text.startsWith(name)) return value;
  const colon = /^[ \u00a0\u202f]*:[ \u00a0\u202f]*/u.exec(text.slice(name.length));
  const suffix = colon ? text.slice(name.length + colon[0].length) : "";
  return suffix.trim() ? suffix : value;
}

/** One motion vocabulary for the workspace chooser and its fact rows. */
export const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SHUT = { opacity: 0, transform: "translate3d(0, 8px, 0) scale(0.97)" };
const OPEN = { opacity: 1, transform: "none" };

/** Scroll lists keep a clean inner inset so rings, radii and ticks never meet the scrollbar. */
export const SCROLL: CSSProperties = { padding: "8px 8px 10px", scrollbarGutter: "stable",
  scrollbarWidth: "thin", scrollPaddingBlock: 8, overscrollBehavior: "contain" };

/** Presence + 220ms GPU entrance + exact 180ms reverse close: never a hard cut. */
export function useChooserMotion(open: boolean) {
  const present = usePanelPresence(open, 200);
  const panel = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const gone = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || typeof node.animate !== "function" || reducedMotion()) return;
    const anim = node.animate([SHUT, OPEN], { duration: 220, easing: EASE });
    return () => anim.cancel();
  }, []);
  const closing = leaving || !open;
  useLayoutEffect(() => {
    const node = panel.current;
    if (!closing || !node || typeof node.animate !== "function" || reducedMotion()) return;
    node.animate([OPEN, SHUT], { duration: 180, easing: EASE, fill: "forwards" });
  }, [closing]);
  useLayoutEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const leave = (commit: () => void) => {
    if (gone.current) return false;
    gone.current = true;
    setLeaving(true);
    timer.current = window.setTimeout(commit, reducedMotion() ? 0 : 190);
    return true;
  };
  return { present, panel, closing, leave };
}

/** Staggered GPU arrival for list rows; no-op under reduced motion. */
export function useArrive(index: number) {
  const node = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = node.current;
    if (!el || typeof el.animate !== "function" || reducedMotion()) return;
    const anim = el.animate([
      { opacity: 0, transform: "translate3d(0, 7px, 0)" },
      { opacity: 1, transform: "none" },
    ], { duration: 220, delay: Math.min(index, 6) * 26, easing: EASE, fill: "backwards" });
    return () => anim.cancel();
  }, [index]);
  return node;
}
export type ChooserMotion = ReturnType<typeof useChooserMotion>;

/** The native control stays real (form state, `.check()`, AT) but invisible under the glyph. */
const tickInput: CSSProperties = {
  position: "absolute", inset: 0, width: "100%", height: "100%", margin: 0, padding: 0,
  appearance: "none", WebkitAppearance: "none", background: "transparent", border: 0,
  color: "transparent", cursor: "pointer", zIndex: 1, WebkitTapHighlightColor: "transparent",
};
const tickRow = "transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] " +
  "active:scale-[0.995] has-[:disabled]:active:scale-100 motion-reduce:transition-none motion-reduce:transform-none";

export function WorkspaceFactChoice({ fact, checked, stale, toggle, pickup, group }: {
  fact: WorkspaceFact; checked: boolean; stale: boolean; toggle: () => void;
  pickup?: WorkspaceValuePickup; group: string;
}) {
  const problemId = useId();
  const tick = useRef<HTMLSpanElement>(null);
  const wasChecked = useRef(checked);
  const shown = displayedFactValue(fact.label,fact.value);
  const sameText = (a: string, b: string) => a.normalize("NFC").trim() === b.normalize("NFC").trim();
  const rawHint = fact.hint;
  const hint = rawHint && ![fact.label, fact.value, shown].some(part => sameText(part,rawHint)) ? rawHint : undefined;
  const projected = pickup?.project(fact);
  const problem = projected && "problem" in projected ? projected.problem : undefined;
  useLayoutEffect(() => {
    const node = tick.current;
    const checking = checked && !wasChecked.current;
    wasChecked.current = checked;
    if (!node || !checking || typeof node.animate !== "function" || reducedMotion()) return;
    node.animate([
      { transform: "scale(0.88)" },
      { transform: "scale(1)" },
    ], { duration: 220, easing: EASE });
  }, [checked]);
  return <label data-testid="workspace-fact" className={"fc-mention-fact " + tickRow} data-incompatible={!!problem || undefined}>
    <span ref={tick} className="relative mt-[2px] grid h-[18px] w-[18px] shrink-0 place-items-center">
      <input type={pickup ? "radio" : "checkbox"} name={pickup ? group : undefined} checked={checked}
        aria-describedby={problem ? problemId : undefined}
        disabled={stale || !!problem} onChange={toggle}
        style={{ ...tickInput, borderRadius: pickup ? 999 : 6 }} />
      <span
        aria-hidden="true"
        className={`pointer-events-none grid h-[16px] w-[16px] place-items-center border transition-colors ${
          pickup ? "rounded-full" : "rounded-[5px]"
        } ${checked ? "border-[var(--fg)] bg-[var(--fg)] text-[var(--bg-canvas)]" : "border-[var(--control-edge)] bg-transparent"}`}
      >
        <svg viewBox="0 0 12 12" className="h-[11px] w-[11px]" fill="none" aria-hidden="true">
          <path
            d="M2.5 6.2 L4.8 8.4 L9.5 3.6"
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={checked ? "forma-tick-draw" : "forma-tick"}
          />
        </svg>
      </span>
    </span>
    <span className="fc-mention-fact-copy">
      <span className="fc-mention-fact-name">{fact.label}</span>
      <strong>{shown}</strong>
      {hint && <small>{hint}</small>}
      {problem && <small id={problemId} data-testid="workspace-fact-problem">{problem}</small>}
    </span>
  </label>;
}

/** Keep the live operation legible. Rejected measures still explain why on demand. */
export function FactRows({facts,pickup,choice,lang,row}:{
  facts:readonly WorkspaceFact[]; pickup?:WorkspaceValuePickup; choice:PickupWitness|null;
  lang:"fr"|"en"; row:(fact:WorkspaceFact)=>ReactNode;
}) {
  if (!pickup?.preview) return <>{facts.map(row)}</>;
  const usable:WorkspaceFact[]=[], refused:WorkspaceFact[]=[];
  for (const fact of facts) ("value" in pickup.project(fact) ? usable : refused).push(fact);
  if (!usable.length) return <>{refused.map(row)}</>;
  const n=refused.length;
  const effects = choice?.effects;
  const hasEffects = Boolean(effects && effects.length > 0);
  const shownEffects = useRetainedValue(hasEffects, effects ?? []);
  return <>
    {usable.map(row)}
    <GridRevealRow open={hasEffects}>
      {shownEffects.length > 0 ? <dl className="fm-preview" data-testid="measure-preview"
        aria-label={lang==="fr"?"Aperçu des résultats":"Preview of results"} aria-live="polite">
        {shownEffects.map(({id,label,before,after})=><div key={id}>
          <dt><bdi>{label}</bdi></dt>
          <dd><bdi>{before}</bdi> → <strong><bdi>{after}</bdi></strong></dd>
        </div>)}
      </dl> : null}
    </GridRevealRow>
    {n>0 && <details className="fm-refused">
      <summary>{n} {lang==="fr" ? n===1?"valeur écartée":"valeurs écartées" : n===1?"unavailable value":"unavailable values"}</summary>
      {refused.map(row)}
    </details>}
  </>;
}

export function PickupPreview({ pickup, choice }: {
  pickup: WorkspaceValuePickup; choice: PickupWitness | null;
}) {
  const { name, current } = choice ?? pickup;
  return <p className="fc-mention-destination" data-testid="workspace-facts-destination" aria-live="polite" aria-atomic="true">
    <bdi>{name}</bdi>{current && <>{" · "}<bdi data-testid="workspace-facts-before">{current}</bdi></>}
    {choice && <>{" → "}<strong key={choice.key} className="forma-footer-swap inline-block" data-testid="workspace-facts-after"><bdi>{choice.value}</bdi></strong></>}
  </p>;
}
