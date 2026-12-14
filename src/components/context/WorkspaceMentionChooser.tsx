import { ArrowLeft, Layers, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { ContextLang } from "@/context/types";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import type { MentionWorkspaceItem } from "./SourceAttachMenu";
import { formatRelativeDate, getSourceCopy } from "./contextLabels";
import { EASE, FactRows, PickupPreview, SCROLL, WorkspaceFactChoice, pickupWitness, reducedMotion,
  samePickup, useChooserMotion, type ChooserMotion, type PickupWitness, type WorkspaceValuePickup } from "./WorkspaceFactChoice";
export { displayedFactValue } from "./WorkspaceFactChoice";

export interface WorkspaceMentionMenuProps {
  open: boolean;
  lang: ContextLang;
  workspaces: ReadonlyArray<MentionWorkspaceItem>;
  getFacts?: (id: string) => readonly WorkspaceFact[];
  onSelect: (id: string, chosen: readonly WorkspaceFact[]) => boolean | void;
  onClose: () => void;
  pickup?: WorkspaceValuePickup;
}

const words = {
  fr: { back: "Retour aux espaces", close: "Fermer", available: "Valeurs à joindre",
    empty: "Aucune valeur visible à joindre.", changed: "Des valeurs ont changé. Relis-les avant de les joindre.",
    refresh: "Actualiser les valeurs", join: "Joindre les valeurs", one: "Joindre 1 valeur",
    many: (n: number) => "Joindre " + n + " valeurs", failure: "Impossible de joindre ces valeurs. Réessaie.",
    insert: "Insérer", insertInto: "Insérer dans ", choose: "Choisir une valeur", retry: "Impossible d’insérer cette valeur. Réessaie.",
    pickupChanged: "La valeur ou le champ a changé. Vérifie avant d’insérer." },
  en: { back: "Back to spaces", close: "Close", available: "Values to attach",
    empty: "No visible values to attach.", changed: "Some values changed. Review them before attaching.",
    refresh: "Refresh values", join: "Attach values", one: "Attach 1 value",
    many: (n: number) => "Attach " + n + " values", failure: "Could not attach these values. Try again.",
    insert: "Insert", insertInto: "Insert into ", choose: "Choose one value", retry: "Could not insert this value. Try again.",
    pickupChanged: "The value or field changed. Check before inserting." },
} as const;

function knownFacts(facts: readonly WorkspaceFact[] | undefined): WorkspaceFact[] {
  const entries = facts ?? [];
  const count = new Map<string, number>();
  for (const { key } of entries) count.set(key, (count.get(key) ?? 0) + 1);
  return entries.filter(fact => fact.key && fact.label.trim() && fact.value.trim() && count.get(fact.key) === 1);
}
const same = (a: WorkspaceFact, b?: WorkspaceFact) =>
  !!b && a.label === b.label && a.value === b.value && a.hint === b.hint && a.reviewKey === b.reviewKey;

/** Presence + exit glide live together: the host only unmounts once the close has played. */
export function WorkspaceMentionMenu({ open, lang, workspaces, getFacts, onSelect, onClose, pickup }: WorkspaceMentionMenuProps) {
  const motion = useChooserMotion(open);
  // Remount the chooser state on dismissal, even when its host keeps it mounted.
  return motion.present && typeof document !== "undefined"
    ? <OpenMention motion={motion} lang={lang} workspaces={workspaces} getFacts={getFacts}
        onSelect={onSelect} onClose={onClose} pickup={pickup} />
    : null;
}

function OpenMention({ motion, lang, workspaces, getFacts, onSelect, onClose, pickup }: Omit<WorkspaceMentionMenuProps,"open"> & { motion: ChooserMotion }) {
  const { panel, closing, leave } = motion;
  const copy = getSourceCopy(lang);
  const t = words[lang];
  const headerId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const dismiss = useRef(onClose);
  dismiss.current = onClose;
  const [row, setRow] = useState(0);
  const [picked, pick] = useState<{ id: string; title: string; facts: WorkspaceFact[] }>();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState(false);
  const [acceptedProjection, acceptProjection] = useState<PickupWitness | null>(null);
  const currentRow = Math.min(Math.max(0, workspaces.length - 1), row);
  const currentFacts = picked ? knownFacts(getFacts?.(picked.id)) : [];
  const availableByKey = new Map(currentFacts.map(fact => [fact.key, fact]));
  const stale = !!picked && (currentFacts.length !== picked.facts.length ||
    picked.facts.some(fact => !same(fact, availableByKey.get(fact.key))));
  const selected = picked?.facts.filter(fact => checked.has(fact.key)) ?? [];
  const chosen = selected[0];
  const pickupAnchor = pickup?.anchor;
  const changedSelection = selected.some(fact => !same(fact,availableByKey.get(fact.key)));
  const targetChanged = !!(pickup && acceptedProjection && chosen &&
    !samePickup(acceptedProjection,pickupWitness(pickup,chosen)));
  const changed = stale || targetChanged;

  function close(restore = true) {
    if (!leave(() => dismiss.current())) return;
    if (restore && returnTo.current?.isConnected) returnTo.current.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const root = panel.current;
    const host = marker.current?.closest(".fs-compose, .forma-dock-shell") ?? marker.current?.parentElement;
    if (!root) return;
    const field = host?.querySelector<HTMLElement>('[data-testid="forma-home-input"], [data-testid="space-update"]');
    const add = host?.querySelector<HTMLElement>('[data-testid="source-attach-btn"]');
    const focus = document.activeElement;
    returnTo.current = pickupAnchor ?? (focus === field ? field ?? null : add ?? field ?? null);
    const anchor = pickupAnchor ?? field?.closest(".forma-home-prompt-wrap, .forma-dock") ?? field ?? add;
    const minimum = pickupAnchor ? 212 : 164;
    const viewport = window.visualViewport;
    let frame = 0;
    let side: "above" | "below" | undefined;
    function place() {
      frame = 0;
      if (!root) return;
      const top = viewport?.offsetTop ?? 0, left = viewport?.offsetLeft ?? 0;
      const height = viewport?.height ?? window.innerHeight, width = viewport?.width ?? window.innerWidth;
      const rect = anchor?.getBoundingClientRect();
      const before = rect ? Math.max(0, rect.top - top - 16) : 0;
      const after = rect ? Math.max(0, top + height - rect.bottom - 16) : 0;
      const wide = Math.max(1, Math.min(360, width - 20, Math.max(312, rect?.width ?? 0)));
      const x = Math.max(left + 10, Math.min(rect?.left ?? left + 10, left + width - wide - 10));
      root.style.width = wide + "px";
      root.style.left = x + "px";
      if (rect && Math.max(before, after) >= minimum) {
        if (!side || (side === "above" ? before : after) < minimum)
          side = before > after ? "above" : "below";
        root.style.top = side === "above" ? "auto" : rect.bottom + 6 + "px";
        root.style.bottom = side === "above" ? window.innerHeight - rect.top + 6 + "px" : "auto";
        root.style.maxHeight = Math.min(428, side === "above" ? before : after) + "px";
      } else {
        root.style.top = top + 10 + "px";
        root.style.bottom = "auto";
        root.style.maxHeight = Math.max(1, Math.min(428, height - 20)) + "px";
      }
      root.style.transformOrigin = side === "above" ? "bottom center" : "top center";
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) close(false);
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (anchor) observer?.observe(anchor);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      document.removeEventListener("pointerdown", outside, true);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pickupAnchor]);

  const workspaceId = picked?.id;
  const glide = useRef(1);
  const intro = useRef(true);
  useLayoutEffect(() => {
    function focusFirst() {
      const target = workspaceId ? body.current?.querySelector<HTMLElement>("input:not(:disabled)") :
        body.current?.querySelector<HTMLElement>('[tabindex="0"]');
      (target ?? heading.current)?.focus({ preventScroll: true });
    }
    focusFirst();
    // Key-based glide between the workspace list and a fact panel; first paint rides the shell.
    if (!intro.current && body.current && typeof body.current.animate === "function" && !reducedMotion()) {
      body.current.animate([
        { opacity: 0, transform: `translate3d(${glide.current * 12}px, 0, 0)` },
        { opacity: 1, transform: "none" },
      ], { duration: 180, easing: EASE });
    }
    intro.current = false;
    const frame = requestAnimationFrame(() => {
      if (!panel.current?.contains(document.activeElement)) focusFirst();
    });
    return () => cancelAnimationFrame(frame);
  }, [workspaceId]);

  function browse(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || !workspaces.length) return;
    const key = event.key;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    const next = key === "Home" ? 0 : key === "End" ? workspaces.length - 1 :
      (currentRow + (key === "ArrowDown" ? 1 : -1) + workspaces.length) % workspaces.length;
    setRow(next);
    const nodes = event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=option]");
    nodes[next]?.focus({ preventScroll: true });
    nodes[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function show(id: string, title: string) {
    const facts = knownFacts(getFacts?.(id)).map(fact => ({ ...fact }));
    // Stable within each class; a suggested field is only first, never checked.
    facts.sort((a,b) => Number(Boolean(b.preferred)) - Number(Boolean(a.preferred)));
    glide.current = 1;
    pick({ id, title, facts });
    setChecked(new Set());
    acceptProjection(null);
    setFailure(false);
    if (body.current) body.current.scrollTop = 0;
  }
  function back() {
    glide.current = -1;
    pick(undefined);
    setChecked(new Set());
    acceptProjection(null);
    setFailure(false);
    if (body.current) body.current.scrollTop = 0;
  }
  function toggle(fact: WorkspaceFact) {
    setFailure(false);
    if (pickup) {
      const projection = pickupWitness(pickup,fact);
      if (!projection || !same(fact,availableByKey.get(fact.key))) return;
      acceptProjection(projection);
      setChecked(new Set([fact.key]));
      return;
    }
    setChecked(before => {
      const next = new Set(before);
      if (next.has(fact.key)) next.delete(fact.key); else next.add(fact.key);
      return next;
    });
  }
  function join() {
    if (!picked || !selected.length || !workspaces.some(ws => ws.id===picked.id)) return;
    const latest = new Map(knownFacts(getFacts?.(picked.id)).map(fact => [fact.key, fact]));
    if (selected.some(fact => !same(fact, latest.get(fact.key)))) { setFailure(true); return; }
    if (pickup && (picked.facts.length!==latest.size || picked.facts.some(fact=>!same(fact,latest.get(fact.key))) ||
        selected.length !== 1 || !chosen || !acceptedProjection || !pickup.anchor.isConnected ||
        !samePickup(acceptedProjection,pickupWitness(pickup,latest.get(chosen.key)!)))) {
      setFailure(true);
      return;
    }
    const done = onSelect(picked.id,selected);
    if (done === false || pickup && done !== true) { setFailure(true); return; }
    close(!pickup);
  }
  const joinLabel = pickup ? t.insert : selected.length === 1 ? t.one : selected.length > 1 ? t.many(selected.length) : t.join;
  return <>
    <span hidden ref={marker} />
    {createPortal(<div ref={panel} role="dialog" aria-labelledby={headerId} data-forma-portal="mention-menu"
      data-testid="workspace-mention-menu" data-pickup={!!pickup || undefined} data-closing={closing || undefined}
      inert={closing} style={{ animation: "none", pointerEvents: closing ? "none" : undefined }} className="fc-popover fc-mention-menu"
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault(); event.stopPropagation(); close();
        }
      }}>
      <div className="fc-mention-head">
        {picked && <button type="button" data-testid="workspace-facts-back" className="fc-mention-icon forma-press"
          aria-label={t.back} onClick={back}><ArrowLeft size={17} aria-hidden /></button>}
        <h2 id={headerId} tabIndex={-1} ref={heading}>{picked?.title ?? copy.workspacesTitle}</h2>
        <button type="button" data-testid="workspace-facts-close" className="fc-mention-icon forma-press"
          aria-label={t.close} onClick={() => close()}><X size={17} aria-hidden /></button>
      </div>
      {pickup && <PickupPreview pickup={pickup} choice={acceptedProjection} />}
      {picked ? <section data-testid="workspace-facts" className="fc-mention-contents">
        <div ref={body} style={SCROLL} className="fc-mention-body" role={pickup ? "radiogroup" : "group"} aria-label={pickup ? t.choose : t.available}>
          {changed && <div className="fc-mention-message" role="status">
            <span>{pickup ? t.pickupChanged : t.changed}</span>
            <button type="button" className="fc-mention-refresh forma-press"
              onClick={() => { show(picked.id,picked.title); heading.current?.focus({preventScroll:true}); }}>{t.refresh}</button>
          </div>}
          {picked.facts.length === 0 && <p className="fc-mention-message">{pickup?.preview
            ? lang==="fr"?"Aucune mesure à reprendre dans cet espace.":"No measurements to use in this space."
            : t.empty}</p>}
          <FactRows facts={picked.facts} lang={lang} pickup={pickup} choice={changed ? null : acceptedProjection}
            row={fact => <WorkspaceFactChoice key={fact.key} fact={fact} checked={checked.has(fact.key)}
            stale={!same(fact,availableByKey.get(fact.key))} pickup={pickup} group={headerId+"-pickup"} toggle={()=>toggle(fact)} />} />
          {failure && !changed && <p role="status" className="fc-mention-message">{pickup ? t.retry : t.failure}</p>}
        </div>
        <div className="fc-mention-foot">
          <button type="button" className="fc-btn-primary forma-press transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:hover:scale-[1.015] motion-reduce:transition-none motion-reduce:transform-none"
            data-testid="workspace-facts-join"
            aria-label={pickup ? t.insertInto + pickup.name : undefined}
            disabled={!selected.length || changedSelection || !!(pickup && (!acceptedProjection || changed)) ||
              !workspaces.some(ws => ws.id===picked.id)} onClick={join}>{joinLabel}</button>
        </div>
      </section> : <div ref={body} style={SCROLL} className="fc-mention-body" role="listbox" aria-label={copy.workspacesTitle} onKeyDown={browse}>
        {workspaces.length === 0 ? <p className="fc-mention-message">{copy.workspacesEmpty}</p> : workspaces.map((ws, idx) => {
          const dateLabel = formatRelativeDate(ws.updatedAt, lang);
          return <button key={ws.id} type="button" role="option" tabIndex={idx === currentRow ? 0 : -1}
            aria-selected={idx === currentRow} data-active={idx === currentRow}
            data-testid={`workspace-mention-item-${ws.id}`}
            onFocus={() => setRow(idx)} onClick={() => { setRow(idx); show(ws.id,ws.title); }}
            className="fc-menu-item fc-mention-row forma-press">
            <Layers size={13} strokeWidth={1.75} aria-hidden className="shrink-0 text-[var(--fg-muted)]" />
            <span className="min-w-0 flex-1 truncate text-left">{ws.title}</span>
            {dateLabel && <small className="fc-mention-date">{dateLabel}</small>}
          </button>;
        })}
      </div>}
    </div>, document.body)}
  </>;
}
