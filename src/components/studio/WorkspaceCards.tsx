import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { usePaperTurn } from "@/openui/components/instruments/usePaperTurn";
import { activeCentre, cityToConfirm, requestCityChoice } from "./cityChoice";
import { useCityAtlas } from "@/openui/components/geography/PlaceThumbnail";
import { CardSnapshot, SPECIAL_CHARTS } from "./CardSnapshots";
import { ListReturn } from "./ListReturn";
import { CompletionCount } from "@/openui/components/interactive/CompletionCount";
import { requestPlacement } from "@/composition/assignmentReturn";
import { placementLabel } from "./PlacementStamp";
import { requestTableLine } from "./tableLine";
import { requestPinnedInstrument } from "./pinnedInstrument";
import { ArrowUpRight, Pin, Plus, Minus, RotateCw, Check, Lock, StickyNote, Undo2, X } from "lucide-react";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";
import type { HomePreview } from "@/engine/homePreview";
import { isHiddenSampleHelperId } from "@/engine/exampleSpaces";
import { TabRunIndicator } from "../TabRunIndicator";

const QUOTA_ERROR_TYPES = new Set(["promotion_blocked", "rate_limited", "limit_exceeded", "insufficient_balance", "missing_api_key"]);

function formatAge(updatedAt: number | undefined, fr: boolean): string {
  if (!updatedAt) return "";
  const mins = Math.max(0, Math.floor((Date.now() - updatedAt) / 60000));
  if (mins < 2) return fr ? "À l’instant" : "Just now";
  if (mins < 60) return fr ? `Il y a ${mins} min` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return fr ? `Il y a ${hrs} h` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return fr ? "Hier" : "Yesterday";
  if (days < 7) return fr ? `Il y a ${days} j` : `${days}d ago`;
  return new Date(updatedAt).toLocaleDateString(fr ? "fr-FR" : "en-US", { month: "short", day: "numeric" });
}

function MiniMeasure({ day, commit, fr, title, featured }: {
  day: NonNullable<HomePreview["dayEdit"]>; commit: (value: number) => boolean; fr: boolean; title: string; featured: boolean;
}) {
  const grip = useRef<{ pointer: number; start: number; next: number } | null>(null);
  const [preview, setPreview] = useState<number>();
  const [writeFailed, setWriteFailed] = useState(false);
  const rendered = preview ?? day.value;
  const ratio = rendered / day.max;
  function change(next: number) { if (day.value !== next) setWriteFailed(!commit(next)); }
  function finish(pointer: number, save: boolean) {
    const current = grip.current;
    if (!current || pointer !== current.pointer) return;
    grip.current = null;
    setPreview(undefined);
    if (!save) return;
    if (day.value !== current.start) setWriteFailed(true);
    else change(current.next);
  }
  return <div className="fs-quick-day" data-testid="home-day-controls">
    {featured && <span className="fs-measure-action">{fr ? "Ajuster la durée" : "Adjust duration"}</span>}
    <div className="fs-day-plot" data-grab={preview !== undefined}>
      <span className="fs-day-fill" aria-hidden="true" style={{ transform: "scaleY(" + ratio + ")" }} />
      <span className="fs-day-knob" aria-hidden="true" style={{ "--point": "calc((var(--measure-height) - 24px) * " + (1 - ratio) + ")" } as CSSProperties}>
        {preview === undefined ? <i /> : rendered + (fr ? " j" : " d")}
      </span>
      <input type="range" dir="rtl" aria-orientation="vertical" min={0} step={1} max={day.max} value={rendered}
        data-testid="home-day-plot" aria-label={(fr ? "Durée en jours : " : "Duration in days: ") + title}
        aria-valuetext={rendered + (fr ? (rendered <= 1 ? " jour" : " jours") : (rendered === 1 ? " day" : " days"))}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          grip.current = { pointer: e.pointerId, start: day.value, next: day.value };
          setPreview(day.value);
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* Native range still works. */ }
        }}
        onPointerUp={(e) => finish(e.pointerId, true)}
        onPointerCancel={(e) => finish(e.pointerId, false)}
        onLostPointerCapture={(e) => finish(e.pointerId, true)}
        onBlur={() => { if (grip.current) finish(grip.current.pointer, false); }}
        onChange={(e) => {
          const next = e.currentTarget.valueAsNumber;
          if (!grip.current) return change(next);
          grip.current.next = next;
          setPreview(next);
        }} />
    </div>
    {writeFailed && <span role="alert">{fr ? "Non enregistré" : "Not saved"}</span>}
    {([-1, 1] as const).map((delta) => <button type="button" key={delta} className="forma-press"
      disabled={delta === 1 ? day.value >= day.max : day.value <= 0} onClick={() => change(day.value + delta)}
      aria-label={delta === 1 ? (fr ? "Ajouter un jour" : "Add a day") : (fr ? "Retirer un jour" : "Remove a day")}>
      {delta === 1 ? <Plus size={17} /> : <Minus size={17} />}
    </button>)}
  </div>;
}

type Card = HomePreview & { ink?: Ink };
const toolNames: Record<NonNullable<HomePreview["tool"] | HomePreview["kind"]>, readonly [string, string]> = {
  room: ["Plan de salle", "Room layout"], budget: ["Budget", "Budget"], measure: ["Durée", "Duration"],
  review: ["Révision", "Review"], map: ["Carte", "Map"], assignments: ["Répartition", "Assignments"],
  checklist: ["Liste", "Checklist"], timeline: ["Frise", "Timeline"], table: ["Tableau", "Table"],
  annotation: ["Repères", "Annotations"], day: ["Journée", "Day plan"], ledger: ["Dépenses", "Spending"],
  project: ["Projet", "Project"], quotes: ["Devis", "Quotes"], evidence: ["Données", "Data"],
  matrix: ["Matrice", "Matrix"], projection: ["Simulateur", "Simulator"], other: ["", ""],
};
const normalize = (label: string) => label.normalize("NFC").trim().toLocaleLowerCase().replace(/\s+/gu, " ");

function MiniReview({ card, count, fr, open, featured, onUse }: {
  card: Card; count: number; fr: boolean; open: () => void; featured: boolean; onUse: () => void;
}) {
  const { review } = card;
  const [revealed, show] = useState<{ pair: NonNullable<Card["review"]>; failed: boolean }>();
  const back = !!review && revealed?.pair === review;
  const flip = useRef<HTMLButtonElement>(null);
  const face = review ? (back ? review.back : review.front) : count + (fr ? (count === 1 ? " carte" : " cartes") : (count === 1 ? " card" : " cards"));
  const view = fr ? "Ouvrir le jeu" : "Open deck";
  const turnLabel = back ? (fr ? "Revoir la question" : "Show question") : featured ? (fr ? "Retourner la carte" : "Turn the card") : (fr ? "Retourner" : "Flip");
  const turn = usePaperTurn(JSON.stringify([card.reviewTarget?.key, review]), back, () => {
    if (!review) return;
    show(back ? undefined : { pair: review, failed: false });
    onUse();
  });
  function mark(known: boolean) {
    if (!review || !back) return;
    if (!card.onReview?.(known)) { show({ pair: review, failed: true }); return; }
    show(undefined);
    flip.current?.focus({ preventScroll: true });
  }
  return <div className="fs-leaf">
    <button ref={flip} type="button" className="fs-quick-card" data-testid={review ? "home-review-card" : "home-review-summary"}
      aria-label={(review ? (back ? turnLabel : (fr ? "Retourner la carte" : "Turn card")) : view) + (fr ? " : " : ": ") + face}
      aria-pressed={review ? back : undefined} data-long={face.length > 54} {...(review ? turn : { onClick: open })}>
      <span className="fs-leaf-paper" aria-hidden="true" />
      <span key={String(back)} className="fs-leaf-face">{face}</span>
      <span className="fs-leaf-turn">{review ? <RotateCw size={15} /> : <ArrowUpRight size={15} />}<span>{review ? turnLabel : view}</span></span>
    </button>
    {back && card.onReview && <div className="fs-leaf-actions">
      <button type="button" className="forma-press" onClick={() => mark(false)}>{fr ? "À revoir" : "Again"}</button>
      <button type="button" className="forma-press" onClick={() => mark(true)}><Check size={16} />{fr ? "Je sais" : "I know this"}</button>
    </div>}
    {back && revealed?.failed && <span role="alert">{fr ? "La carte a changé. Rouvre-la avant de répondre." : "The card changed. Reopen it before answering."}</span>}
  </div>;
}

export function canAnnounceArrival(
  phase: NonNullable<HomePreview["run"]>["phase"] | undefined, observed: boolean, usable: unknown, blocked: boolean,
): boolean {
  return phase === "done" && observed && !blocked && Boolean(usable);
}

function WorkspaceCard({ card, fr, onOpen, onRemove, featured }: {
  card: Card; fr: boolean; onOpen?: (id: string) => void; onRemove?: (id: string) => void; featured: boolean;
}) {
  const { id, title, kind = "other", ink, primary, secondary, chart, run, updatedAt, locked, failed, pin, dayEdit, onDayChange, review } = card;
  const [undoFailed, setUndoFailed] = useState(false);
  const phase = run?.phase;
  const previousPhase = useRef(phase);
  const [arrival, setArrival] = useState(false);
  useEffect(() => { setArrival(phase === "done" && previousPhase.current === "streaming"); previousPhase.current = phase; }, [phase]);
  const pending = run && phase !== "done";
  const map = !pending && chart?.type === "places" ? chart : undefined;
  const atlas = useCityAtlas(Boolean(map?.places.rows.length));
  const choice = useMemo(() => (!locked && !card.recovering && !failed && map ? cityToConfirm(map.places, atlas) : undefined), [map, atlas, locked, card.recovering, failed]);
  const centre = map && !choice && !locked && !card.recovering && !failed && activeCentre(map.places, atlas, fr);
  const resume = !locked && !pending && !card.recovering && chart?.type === "sheet" && chart.key && secondary;
  const placement = !locked && !pending && !failed && !card.recovering && chart?.type === "placement" && chart.next ? chart : undefined;
  const progress = !pending ? card.progress : undefined;
  const quick = !pending && !locked && dayEdit && onDayChange;
  const count = chart?.type === "structure" && chart.style === "cards" ? chart.count : 0;
  const deck = !pending && Boolean(review || count);
  const leaves = progress?.leaves;
  const liveSnap = !pending && !quick && !deck && !leaves && card.snapshot && (!chart || !SPECIAL_CHARTS.has(chart.type))
    ? card.snapshot : undefined;
  const hasArt = Boolean(leaves || liveSnap || (chart && !pending && !quick && !deck));
  const ready = canAnnounceArrival(phase, arrival, quick || !!review || hasArt, !!locked || !!failed);
  const readyLabel = quick || review ? (fr ? "Prêt à utiliser" : "Ready to use") : (fr ? "Prêt à ouvrir" : "Ready to open");
  function dismissArrival() { setArrival(false); }
  function open() {
    dismissArrival();
    const line = !pending && !locked && chart?.type === "sheet" && chart.key ? chart : undefined;
    requestCityChoice(id, map?.target, choice);
    requestPlacement(id, placement);
    requestPinnedInstrument(id, line || choice || placement ? undefined : progress?.target ?? pin, !!progress?.target && !locked);
    requestTableLine(id, line?.target, line?.key);
    onOpen?.(id);
  }
  const tone = ink ?? workspaceInk({ id, kind });
  const quotaFailure = phase === "error" && Boolean(run?.errorType && QUOTA_ERROR_TYPES.has(run.errorType));
  const fact = pending ? (phase === "error"
    ? (quotaFailure ? (fr ? "Quota IA atteint · Ouvrir pour générer en local" : "AI limit reached · Open to build locally") : (fr ? "La demande a échoué" : "The request failed"))
    : (fr ? "Demande interrompue" : "Request interrupted"))
    : choice?.label || centre || primary || secondary;
  const age = formatAge(updatedAt, fr);
  const tool = !pending ? toolNames[card.tool ?? kind][fr ? 0 : 1] : "";
  const action = choice ? (fr ? "Préciser le lieu" : "Confirm the place") : centre ? (fr ? "Revoir sur la carte" : "View on map") : resume || placementLabel(placement, fr);
  const role = tool && normalize(tool) !== normalize(title) && normalize(tool) !== normalize(fact ?? "") ? tool : "";
  const baseMeta = ready ? (role ? readyLabel + " · " + role : readyLabel) : role;
  const meta = baseMeta && age ? `${baseMeta} · ${age}` : baseMeta || age;
  const caption = chart?.type === "day" && !card.recovering ? chart.caption : secondary;
  const noteText = !pending && !failed && !choice && card.note ? card.note : undefined;
  const extra = choice ? choice.count + (fr ? " villes possibles" : " possible cities")
    : !resume && !centre && !pending && primary && caption && primary !== caption && normalize(caption) !== normalize(role) ? caption : undefined;
  const subline = noteText ?? extra;
  const showMeta = Boolean(pin || ready || (progress?.total && !leaves)) && !(noteText && action && !ready);
  // The remove control floats over the top-right corner; keep the title clear of it.
  const clearRemove = Boolean(onRemove) && !locked && !quick && !deck && !card.onUndoHome;

  return <div className="fs-work-item" data-featured={featured} data-day={!!quick} data-pin={!!pin} data-ink={tone} data-review={deck} data-plot={chart?.type} data-opens={id}>
    <div className={quick || deck || card.onUndoHome ? "fs-quick-heading" : undefined}>
      <button type="button" className="fs-card forma-press" data-featured={featured} data-ink={tone} data-testid={"forma-home-recent-" + id}
        data-has-art={hasArt} data-returns={leaves ? "list" : undefined} data-spatial={chart?.type === "spatial"} onClick={open}
        aria-label={(fr ? "Ouvrir " : "Open ") + title} aria-describedby={"card-" + id}>
        <span className={clearRemove ? "fs-card-name pe-7 [@media(pointer:coarse)]:pe-[42px]" : "fs-card-name"}><span>{title}</span>
          {locked && <Lock size={15} aria-label={fr ? "Verrouillé" : "Locked"} />}{!leaves && !action && <ArrowUpRight size={17} aria-hidden="true" />}
        </span>
        <span className="fs-card-body" id={"card-" + id} data-kind={kind}>
          <span className="fs-card-fact" aria-live={phase !== "streaming" && (run || quick || deck) ? "polite" : undefined}>
            {showMeta && <span className="fs-card-context">
              {progress && leaves && <span className="sr-only">{progress.done} / {progress.total}</span>}
              {!!progress?.total && !leaves && <span data-progress-origin=""><CompletionCount done={progress.done} total={progress.total} lang={fr ? "fr" : "en"} /></span>}
              {meta && (!leaves || ready) && <span className="fs-card-tool" data-index-arrival={ready || undefined}>{meta}</span>}
              {pin && <span className="fs-pin-label"><Pin size={14} fill="currentColor" aria-hidden="true" /><span>{fr ? "Épinglé" : "Pinned"}</span></span>}
            </span>}
            {run?.phase === "streaming" ? <TabRunIndicator run={run} /> : fact && <strong>{fact}</strong>}
            {subline && <small data-testid={noteText ? "home-card-note" : undefined} title={noteText} className={noteText ? "line-clamp-1" : undefined}>
              {noteText ? <><StickyNote size={12} aria-hidden="true" className="mr-1 inline-block align-[-1.5px]" />{noteText}</> : subline}
            </small>}
            {action && <span className="fs-return-action" data-place-choice={!!choice}>{action}<ArrowUpRight size={16} aria-hidden="true" /></span>}
            {failed && <small role="status">{fr ? "Non enregistré" : "Not saved"}</small>}
          </span>
          {leaves && <ListReturn leaves={leaves} fr={fr} />}
          {hasArt && <span className="fs-card-art">
            <CardSnapshot id={id} chart={chart} atlas={atlas} question={choice?.label} liveSnap={liveSnap} />
          </span>}
        </span>
      </button>
      {onRemove && !locked && (
        <button type="button" className="fs-card-remove forma-press" data-testid={`home-remove-${id}`}
          aria-label={fr ? `Supprimer ${title}` : `Remove ${title}`} title={fr ? "Supprimer" : "Remove"}
          onClick={(e) => { e.stopPropagation(); onRemove(id); }}>
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      )}
      {card.onUndoHome && <button type="button" className="fs-home-undo forma-press" data-testid="home-undo" aria-label={fr ? "Annuler" : "Undo"} title={fr ? "Annuler" : "Undo"}
        onClick={(event) => {
          const undo = event.currentTarget;
          const ok = card.onUndoHome?.();
          setUndoFailed(!ok);
          if (ok && (event.detail === 0 || document.activeElement === undo)) undo.closest(".fs-work-item")?.querySelector<HTMLElement>(".fs-quick-card, .fs-day-plot input")?.focus({ preventScroll: true });
        }}><Undo2 size={16} /><span>{fr ? "Annuler" : "Undo"}</span></button>}
    </div>
    {quick && <MiniMeasure day={dayEdit} commit={(value) => { const changed = onDayChange(value); if (changed) dismissArrival(); return changed; }} fr={fr} title={title} featured={featured} />}
    {deck && <MiniReview card={card} count={count} fr={fr} open={open} featured={featured} onUse={dismissArrival} />}
    {undoFailed && card.onUndoHome && <span role="alert">{fr ? "Annulation impossible. Ouvre l’espace." : "Could not undo. Open the space."}</span>}
  </div>;
}

export function WorkspaceCards({ cards, fr, onOpen, onRemove }: {
  cards: readonly Card[]; fr: boolean; onOpen?: (id: string) => void; onRemove?: (id: string) => void;
}) {
  // Yesterday's plan powers the carry loops; it must never become a fourth card.
  const visible = cards.filter((card) => !isHiddenSampleHelperId(card.id));
  if (!visible.length) return null;
  const featured = visible.find((card) => card.pin) ?? visible.find((card) => (!card.run || card.run.phase === "done") && (card.chart || card.review || card.dayEdit || card.progress));
  const ordered = featured ? [featured, ...visible.filter((card) => card !== featured)] : visible;
  return <div className="fs-collection relative z-[1]" role="group" aria-label={fr ? "Mes espaces" : "My spaces"}>
    {ordered.map((card) => <WorkspaceCard key={card.id} card={card} fr={fr} onOpen={onOpen} onRemove={onRemove} featured={card === featured} />)}
  </div>;
}
