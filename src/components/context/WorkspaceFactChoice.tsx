import { useId, type ReactNode } from "react";
import type { NumberTransfer } from "@/openui/hostContext";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";

export type WorkspaceValuePickup = {
  anchor: HTMLElement;
  preview?:NumberTransfer["preview"];
  name: string;
  current: string;
  project: (fact: WorkspaceFact) => { value: string } | { problem: string };
};
export type PickupWitness = Pick<WorkspaceValuePickup,"anchor"|"name"|"current"> & {
  value:string; key:string; effects?:ReturnType<NonNullable<NumberTransfer["preview"]>>;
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

export function WorkspaceFactChoice({ fact, checked, stale, toggle, pickup, group }: {
  fact: WorkspaceFact; checked: boolean; stale: boolean; toggle: () => void;
  pickup?: WorkspaceValuePickup; group: string;
}) {
  const problemId = useId();
  const shown = displayedFactValue(fact.label,fact.value);
  const sameText = (a: string, b: string) => a.normalize("NFC").trim() === b.normalize("NFC").trim();
  const rawHint = fact.hint;
  const hint = rawHint && ![fact.label, fact.value, shown].some(part => sameText(part,rawHint)) ? rawHint : undefined;
  const projected = pickup?.project(fact);
  const problem = projected && "problem" in projected ? projected.problem : undefined;
  return <label data-testid="workspace-fact" className="fc-mention-fact" data-incompatible={!!problem || undefined}>
    <input type={pickup ? "radio" : "checkbox"} name={pickup ? group : undefined} checked={checked}
      aria-describedby={problem ? problemId : undefined}
      disabled={stale || !!problem} onChange={toggle} />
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
  return <>
    {usable.map(row)}
    {choice?.effects?.length ? <dl className="fm-preview" data-testid="measure-preview"
      aria-label={lang==="fr"?"Aperçu des résultats":"Preview of results"} aria-live="polite">
      {choice.effects.map(({id,label,before,after})=><div key={id}>
        <dt><bdi>{label}</bdi></dt>
        <dd><bdi>{before}</bdi> → <strong><bdi>{after}</bdi></strong></dd>
      </div>)}
    </dl> : null}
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
    {choice && <>{" → "}<strong data-testid="workspace-facts-after"><bdi>{choice.value}</bdi></strong></>}
  </p>;
}
