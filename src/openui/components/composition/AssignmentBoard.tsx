import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  allPeople, nameKey, previewMove, readAssignmentState, readSpec, suggestSlots, validName, validateSlots,
  type AssignmentSpec, type AssignmentState, type Conflict, type Slots,
} from "@/composition/assignments";
import { useFormaHost } from "@/openui/hostContext";

const button = "forma-press min-h-9 rounded-xl px-3 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2";
const strong = button + " bg-[var(--fg)] text-[var(--bg-canvas)]";
const neutral = button + " bg-[var(--surface-alt)] text-[var(--fg)]";
const fieldStyle = "min-h-9 min-w-0 w-full rounded-lg border border-[var(--fg-muted)] bg-[var(--surface)] px-2 text-sm text-[var(--fg)] focus-visible:outline-2";

export const AssignmentBoard = defineComponent({
  name: "AssignmentBoard",
  description: "On-device distribution of explicitly supplied items into groups with capacity and together/apart constraints. The host builds its JSON spec from the user's request. Never invent people, capacities or constraints; never replace or clear its saved state.",
  props: z.object({ spec: z.string(), state: reactive(z.string()) }),
  component: ({ props, bindSource }) => {
    const field = useStateField("assignment", props.state);
    const spec = useMemo(() => readSpec(props.spec), [props.spec]);
    const host = useFormaHost();
    const raw = typeof field.value === "string" ? field.value : "";
    return <div {...(bindSource?.() ?? {})}>{spec
      ? <Board spec={spec} raw={raw} disabled={!!host?.readOnly} save={value => field.setValue(JSON.stringify(value))} />
      : <p role="status" className="p-3 text-sm">Répartition indisponible / Assignments unavailable</p>}</div>;
  },
});

function Board({ spec, raw, disabled, save }: {
  spec: AssignmentSpec; raw: string; disabled: boolean; save: (value: AssignmentState) => void;
}) {
  const state = useMemo(() => readAssignmentState(raw), [raw]);
  const people = allPeople(spec, state);
  const fr = spec.lang === "fr";
  const [picked, setPicked] = useState("");
  const [pending, setPending] = useState<{ slots: Slots; before: string } | null>(null);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const moving = useRef("");
  const editing = pending !== null;
  const capacity = spec.groups.reduce((total, group) => total + group.cap, 0);
  const slots = pending?.slots ?? state.slots;
  const missing = Math.max(0, spec.limit - people.length);
  const byId = new Map(people.map(person => [person.id, person.name]));
  const placed = people.filter(p => slots[p.id]).length;
  function warning(error: Conflict) {
    if (error.type === "capacity") return fr ? error.group + " est complet." : error.group + " is full.";
    const a = byId.get(error.a), b = byId.get(error.b);
    return fr ? a + " et " + b + (error.relation === "together" ? " doivent rester ensemble." : " doivent rester séparés.")
      : a + " and " + b + (error.relation === "together" ? " must stay together." : " must stay apart.");
  }
  function show(next: Slots) {
    const conflict = validateSlots(spec, next);
    setPending(conflict ? null : { slots: next, before: raw });
    setMessage(conflict ? warning(conflict) : "");
    if (!conflict) setPicked("");
  }
  function move(id: string, group: string, exchange?: string) {
    if (disabled || editing || !byId.has(id)) return;
    show(previewMove(state.slots, id, group, exchange));
  }
  function suggest() {
    if (disabled || editing) return;
    const proposal = suggestSlots(spec, people, state.slots);
    if (proposal.kind === "ok") show(proposal.value);
    else if (proposal.kind === "limit") setMessage(fr ? "Recherche interrompue. Place un élément puis réessaie." : "Search limit reached. Place an item and try again.");
    else if (proposal.kind === "incomplete") setMessage(fr ? "Ajoute les noms manquants." : "Add the missing names.");
    else setMessage(fr ? "Aucune place ne respecte les règles avec ce placement." : "No assignment satisfies the rules with these placements.");
  }
  function add(event: FormEvent) {
    event.preventDefault();
    if (disabled || editing || people.length >= Math.min(24, capacity)) return;
    const clean = name.trim();
    if (!validName(clean) || people.some(p => nameKey(p.name) === nameKey(clean))) {
      setMessage(fr ? "Saisis un nom court qui n’est pas encore dans la liste." : "Enter a short name not already in the list.");
      return;
    }
    const id = "person-added-" + String(state.extra.length + 1);
    save({ ...state, extra: [...state.extra, { name: clean, id }] });
    setName(""); setMessage("");
  }

  return <section data-testid="assignment-board" className="min-w-0 space-y-4 pb-2">
    <header className="flex flex-wrap items-baseline gap-2">
      <h2 className="sr-only">{spec.title}</h2>
      <span className="text-sm tabular-nums text-[var(--fg-muted)]">{placed}/{people.length} {fr ? "placés" : "placed"}</span>
    </header>
    <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2" onKeyDown={event => {
      if (event.key === "Escape") { setPicked(""); setPending(null); setMessage(""); }
    }}>
      {[...(picked || placed < people.length ? [{ id: "", name: fr ? "À placer" : "Unassigned", cap: 0 }] : []), ...spec.groups].map(group => {
        const members = people.filter(p => (slots[p.id] ?? "") === group.id);
        return <section key={group.id} data-testid="assignment-group" aria-label={group.name} className="min-w-0 rounded-2xl bg-[var(--surface-alt)] p-3"
          onDragOver={event => { if (!disabled && !editing && moving.current) event.preventDefault(); }}
          onDrop={event => {
            if (!moving.current || editing || disabled) return;
            event.preventDefault(); move(moving.current, group.id); moving.current = "";
          }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{group.name} {group.cap ? <span className="ml-1 font-normal tabular-nums text-[var(--fg-muted)]">{members.length}/{group.cap}</span> : null}</h3>
            {group.cap > 0 && group.cap <= 8 ? <span className="mr-auto flex gap-1" aria-hidden="true">
              {Array.from({ length: group.cap }, (_, index) => <i key={index} className={"size-2 rounded-sm border " + (index < members.length ? "border-[var(--ink-data,var(--fg-muted))] bg-[var(--ink-data,var(--fg-muted))]" : "border-[var(--control-edge)]")} />)}
            </span> : null}
            {picked && !disabled && !editing && (state.slots[picked] ?? "") !== group.id
              ? <button type="button" className={neutral} onClick={() => move(picked, group.id)}>{fr ? "Placer ici" : "Place here"}</button> : null}
          </div>
          <ul className="mt-2 space-y-2">
            {members.map(person => <li key={person.id} className={"min-w-0 " + (spec.fields.length === 1 ? "grid grid-cols-2 items-start gap-1.5" : "space-y-1")}>
              <button type="button" data-item={person.id} data-testid="assignment-person" aria-pressed={picked === person.id}
                disabled={disabled || editing}
                className={button + " w-full break-words text-left " + (picked === person.id ? "bg-[var(--fg)] text-[var(--bg-canvas)]" : "bg-[var(--surface)] border border-[var(--control-edge)]")}
                draggable={!disabled && !editing}
                onDragStart={event => { moving.current = person.id; event.dataTransfer.setData("application/x-forma-assignment", person.id); event.dataTransfer.effectAllowed = "move"; }}
                onDragEnd={() => { moving.current = ""; }}
                onClick={() => {
                  if (picked && picked !== person.id && (state.slots[picked] ?? "") !== group.id) move(picked, group.id, person.id);
                  else { setPicked(picked === person.id ? "" : person.id); setMessage(""); }
                }}>{person.name}</button>
              {spec.fields.map(field => {
                const value = state.values[person.id]?.[field.id] ?? "";
                return <input key={field.id + ":" + value} aria-label={field.name + " : " + person.name}
                  className={fieldStyle} placeholder={field.name}
                  data-testid="assignment-field" maxLength={80} defaultValue={value} disabled={disabled || editing}
                  onKeyDown={event => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.value = value; event.currentTarget.blur(); }
                  }}
                  onBlur={event => {
                    const next = event.currentTarget.value.trim();
                    if (next !== value && !disabled && !editing) save({ ...state, values: { ...state.values, [person.id]: { ...state.values[person.id], [field.id]: next } } });
                  }} />;
              })}
            </li>)}
          </ul>
        </section>;
      })}
    </div>
    {spec.fields.map(field => {
      const counts = new Map<string, number>();
      for (const p of people) {
        const answer = state.values[p.id]?.[field.id]?.trim();
        if (answer) counts.set(answer, (counts.get(answer) ?? 0) + 1);
      }
      const remaining = Math.max(spec.limit, people.length) - [...counts.values()].reduce((sum, n) => sum + n, 0);
      return <p key={field.id} className="break-words text-sm tabular-nums" data-testid="assignment-count">
        {field.name} : {[...counts].map(([value, n]) => n + " " + value).join(", ")}{counts.size ? " · " : ""}{remaining} {fr ? "à confirmer" : "unconfirmed"}
      </p>;
    })}
    {spec.rules.length ? <details className="text-sm text-[var(--fg-muted)]">
      <summary className="w-fit">{fr ? "Règles" : "Rules"} ({spec.rules.length})</summary>
      <ul className="mt-2 space-y-1">{spec.rules.map((rule, n) => <li key={n}>{warning({ type: "rule", ...rule })}</li>)}</ul>
    </details> : null}
    {message ? <p role="alert" data-testid="assignment-conflict" className="text-sm text-[var(--fg)]">{message}</p> : null}
    {pending && !disabled ? <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-alt)] p-3">
      <span role="status" className="mr-auto text-sm">{fr ? "Aperçu, rien n’est encore appliqué." : "Preview, not yet applied."}</span>
      <button className={neutral} type="button" onClick={() => setPending(null)}>{fr ? "Annuler" : "Cancel"}</button>
      <button className={strong} type="button" data-testid="assignment-apply" onClick={() => {
        if (pending.before !== raw) setMessage(fr ? "Le placement a changé. Réessaie." : "The assignment changed. Try again.");
        else save({ ...state, slots: pending.slots });
        setPending(null);
      }}>{fr ? "Appliquer" : "Apply"}</button>
    </div> : null}
    {!disabled && !editing && (people.length < capacity || placed < people.length) ? <div className="flex flex-wrap items-center gap-2">
      {people.length < Math.min(24, capacity) ? <form onSubmit={add} className="flex min-w-0 flex-[1_1_210px] items-center gap-2">
        <input aria-label={fr ? "Nom à ajouter" : "Name to add"} value={name} onChange={event => setName(event.currentTarget.value)}
          maxLength={48} className={fieldStyle} placeholder={missing ? (fr ? missing + " nom(s) à ajouter" : missing + " name(s) missing") : (fr ? "Nom à ajouter" : "Name to add")} />
        <button className={neutral} disabled={!name.trim()} type="submit">{fr ? "Ajouter" : "Add"}</button>
      </form> : null}
      {placed < people.length || missing > 0 ? <button type="button" data-testid="assignment-suggest" disabled={missing > 0 || !people.length}
        className={strong + " disabled:opacity-70"} onClick={suggest}>{fr ? "Proposer un placement" : "Suggest assignments"}</button> : null}
    </div> : null}
  </section>;
}
