import { ArrowLeft, Layers, X } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { GridRevealRow } from "@/components/studio/GridRevealRow";
import type { ContextLang } from "@/context/types";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { useRetainedValue } from "./chipTrayMotion";
import type { MentionWorkspaceItem } from "./SourceAttachMenu";
import { formatRelativeDate, getSourceCopy } from "./contextLabels";
import { EASE, FactRows, PickupPreview, SCROLL, WorkspaceFactChoice, pickupWitness, reducedMotion,
  samePickup, useChooserMotion, type ChooserMotion, type PickupWitness, type WorkspaceValuePickup } from "./WorkspaceFactChoice";
import { MENTION_WORDS, knownFacts, sameFact, useMentionPosition } from "./workspaceMentionHelpers";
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
  const t = MENTION_WORDS[lang];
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
  const rowRoving = useRovingHighlight(".fc-mention-row");
  const factRoving = useRovingHighlight(".fc-mention-fact");
  const { clear: clearRowRoving } = rowRoving;
  const { clear: clearFactRoving } = factRoving;
  const setRowBodyRef = useCallback((el: HTMLDivElement | null) => {
    body.current = el;
    rowRoving.containerRef.current = el;
  }, [rowRoving.containerRef]);
  const setFactBodyRef = useCallback((el: HTMLDivElement | null) => {
    body.current = el;
    factRoving.containerRef.current = el;
  }, [factRoving.containerRef]);
  const currentRow = Math.min(Math.max(0, workspaces.length - 1), row);
  const currentFacts = picked ? knownFacts(getFacts?.(picked.id)) : [];
  const availableByKey = new Map(currentFacts.map(fact => [fact.key, fact]));
  const stale = !!picked && (currentFacts.length !== picked.facts.length ||
    picked.facts.some(fact => !sameFact(fact, availableByKey.get(fact.key))));
  const selected = picked?.facts.filter(fact => checked.has(fact.key)) ?? [];
  const chosen = selected[0];
  const pickupAnchor = pickup?.anchor;
  const changedSelection = selected.some(fact => !sameFact(fact,availableByKey.get(fact.key)));
  const targetChanged = !!(pickup && acceptedProjection && chosen &&
    !samePickup(acceptedProjection,pickupWitness(pickup,chosen)));
  const changed = stale || targetChanged;
  const showFailure = failure && !changed;
  const failureText = useRetainedValue(showFailure, pickup ? t.retry : t.failure);

  const close = useCallback((restore = true) => {
    if (!leave(() => dismiss.current())) return;
    if (restore && returnTo.current?.isConnected) returnTo.current.focus({ preventScroll: true });
  }, [leave]);
  const closeOutside = useCallback(() => close(false), [close]);
  useMentionPosition(panel, marker, returnTo, pickupAnchor, closeOutside);

  const workspaceId = picked?.id;
  const glide = useRef(1);
  const intro = useRef(true);
  useLayoutEffect(() => {
    clearRowRoving();
    clearFactRoving();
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
  }, [workspaceId, clearRowRoving, clearFactRoving]);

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
      if (!projection || !sameFact(fact,availableByKey.get(fact.key))) return;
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
    if (selected.some(fact => !sameFact(fact, latest.get(fact.key)))) { setFailure(true); return; }
    if (pickup && (picked.facts.length!==latest.size || picked.facts.some(fact=>!sameFact(fact,latest.get(fact.key))) ||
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
        <button type="button" data-testid="workspace-facts-close" className="fc-mention-icon forma-close-x forma-press"
          aria-label={t.close} onClick={() => close()}><X size={17} aria-hidden /></button>
      </div>
      {pickup && <PickupPreview pickup={pickup} choice={acceptedProjection} />}
      {picked ? <section data-testid="workspace-facts" className="fc-mention-contents">
        <div ref={setFactBodyRef} style={SCROLL} className="fc-mention-body forma-roving-host" role={pickup ? "radiogroup" : "group"} aria-label={pickup ? t.choose : t.available}
          onPointerMove={factRoving.onPointerMove} onPointerLeave={factRoving.onPointerLeave} onFocusCapture={factRoving.onFocusCapture} onBlurCapture={factRoving.onBlurCapture}>
          <RovingPill style={factRoving.pillStyle} />
          <GridRevealRow open={changed}>
            <div className="fc-mention-message" role={changed ? "status" : undefined}>
              <span>{pickup ? t.pickupChanged : t.changed}</span>
              <button type="button" disabled={!changed} className="fc-mention-refresh forma-press"
                onClick={() => { show(picked.id,picked.title); heading.current?.focus({preventScroll:true}); }}>{t.refresh}</button>
            </div>
          </GridRevealRow>
          {picked.facts.length === 0 && <p className="fc-mention-message fc-mention-empty">{pickup?.preview
            ? lang==="fr"?"Aucune mesure à reprendre dans cet espace.":"No measurements to use in this space."
            : t.empty}</p>}
          <FactRows facts={picked.facts} lang={lang} pickup={pickup} choice={changed ? null : acceptedProjection}
            row={fact => <WorkspaceFactChoice key={fact.key} fact={fact} checked={checked.has(fact.key)}
            stale={!sameFact(fact,availableByKey.get(fact.key))} pickup={pickup} group={headerId+"-pickup"} toggle={()=>toggle(fact)} />} />
          <GridRevealRow open={showFailure}>
            <p role={showFailure ? "status" : undefined} className="fc-mention-message">{failureText}</p>
          </GridRevealRow>
        </div>
        <div className="fc-mention-foot">
          <button type="button" className="fc-btn-primary forma-press motion-reduce:transition-none motion-reduce:transform-none"
            data-testid="workspace-facts-join"
            aria-label={pickup ? t.insertInto + pickup.name : undefined}
            disabled={!selected.length || changedSelection || !!(pickup && (!acceptedProjection || changed)) ||
              !workspaces.some(ws => ws.id===picked.id)} onClick={join}><LiquidValue text={joinLabel} /></button>
        </div>
      </section> : <div ref={setRowBodyRef} style={SCROLL} className="fc-mention-body forma-roving-host" role="listbox" aria-label={copy.workspacesTitle} onKeyDown={browse}
        onPointerMove={rowRoving.onPointerMove} onPointerLeave={rowRoving.onPointerLeave} onFocusCapture={rowRoving.onFocusCapture} onBlurCapture={rowRoving.onBlurCapture}>
        <RovingPill style={rowRoving.pillStyle} />
        {workspaces.length === 0 ? <p className="fc-mention-message fc-mention-empty">{copy.workspacesEmpty}</p> : workspaces.map((ws, idx) => {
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
