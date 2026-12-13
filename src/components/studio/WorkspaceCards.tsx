import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { usePaperTurn } from "@/openui/components/instruments/usePaperTurn";
import { DayRuler } from "./DayRuler";
import { activeCentre, cityToConfirm, requestCityChoice } from "./cityChoice";
import { PlaceThumbnail, useCityAtlas } from "@/openui/components/geography/PlaceThumbnail";
import { AmountThumbnail, RoomThumbnail } from "./WorkspaceThumbnail";
import { LiveSurfaceThumb } from "./LiveSurfaceThumb";
import { ArrivalThumbnail } from "./ArrivalThumbnail";
import { ListReturn } from "./ListReturn";
import { CompletionCount } from "@/openui/components/interactive/CompletionCount";
import { requestPlacement } from "@/composition/assignmentReturn";
import { PlacementStamp, placementLabel } from "./PlacementStamp";
import { requestTableLine } from "./tableLine";
import { requestPinnedInstrument } from "./pinnedInstrument";
import { ArrowUpRight, Pin, Plus, Minus, RotateCw, Check, Lock, Undo2 } from "lucide-react";
import { workspaceInk, type Ink } from "@/openui/workspaceInk";
import type { HomePreview } from "@/engine/homePreview";
import { TabRunIndicator } from "../TabRunIndicator";

const STACK_PALETTE = ["var(--signal)", "var(--violet)", "var(--positive)", "var(--warning)", "var(--prism-warm)"];
const SPECIAL_CHARTS = new Set(["spatial", "places", "placement", "quotes", "day", "sheet", "amounts"]);

function CurveSnapshot({ data, baseline }: { data: number[]; baseline?: number[] }) {
  const gradId = useId();
  const all = baseline ? [...data, ...baseline] : data;
  const low = Math.min(0, ...all), span = Math.max(1, Math.max(...all) - low);
  const pt = (v: number, i: number, len: number) => [3 + (i * 94) / Math.max(1, len - 1), 43 - ((v - low) * 37) / span] as const;
  const pts = data.map((v, i) => pt(v, i, data.length));
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = pts.length > 1 ? `M ${pts[0]![0].toFixed(1)},45 L ${line} L ${pts.at(-1)![0].toFixed(1)},45 Z` : "";
  const baseLine = baseline && baseline.length > 1 ? baseline.map((v, i) => pt(v, i, baseline.length).map((n) => n.toFixed(1)).join(",")).join(" ") : "";
  const last = pts.at(-1);
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.38" /><stop offset="100%" stopColor="currentColor" stopOpacity="0.02" /></linearGradient></defs>
    <path d="M3 45H97" stroke="var(--line)" strokeWidth="0.7" />
    {baseLine && <polyline fill="none" stroke="var(--fg-muted)" strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.65" points={baseLine} />}
    {area && <path d={area} fill={`url(#${gradId})`} />}
    {pts.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.2" points={line} />}
    {pts.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={line} />}
    {last && <circle cx={last[0]} cy={last[1]} r="2.8" fill="currentColor" stroke="var(--bg-canvas)" strokeWidth="1" />}
  </svg>;
}

function Snapshot({ chart, atlas, question }: { question?: string; atlas: ReturnType<typeof useCityAtlas>; chart: NonNullable<HomePreview["chart"]> }) {
  if (chart.type === "placement") return <PlacementStamp chart={chart} />;
  if (chart.type === "quotes") return <ArrivalThumbnail chart={chart} />;
  if (chart.type === "sheet") return <span className="fs-sheet" aria-hidden="true">{chart.lines.map((l) => <span key={l.index} data-chosen={l.chosen}><b>{l.index}</b><span>{l.name}</span>{l.value && <span>{l.value}</span>}</span>)}</span>;
  if (chart.type === "places") return <PlaceThumbnail question={question} atlas={atlas} places={chart.places} fr={chart.fr} />;
  if (chart.type === "spatial") return <RoomThumbnail room={chart} />;
  if (chart.type === "amounts") return <AmountThumbnail values={chart.values} />;
  if (chart.type === "curve" || chart.type === "line") return <CurveSnapshot data={chart.data} baseline={chart.type === "curve" ? chart.baseline : undefined} />;
  if (chart.type === "stacked") {
    const total = Math.max(1, chart.slices.reduce((s, item) => s + item.value, 0));
    let cursor = 4;
    return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      <rect x="4" y="9" width="92" height="10" rx="5" fill="var(--surface-hover)" />
      {chart.slices.map((s, i) => { const w = Math.max(4, (s.value / total) * 92), x = cursor; cursor += w; return <rect key={i} x={x} y="9" width={Math.max(2, w - 1)} height="10" rx="3" fill={STACK_PALETTE[i % STACK_PALETTE.length]} />; })}
      {chart.slices.slice(0, 3).map((s, i) => <g key={i} transform={`translate(4 ${27 + i * 7})`}><circle cx="2.5" cy="2" r="2" fill={STACK_PALETTE[i % STACK_PALETTE.length]} /><rect x="8" y="0.5" width={Math.max(14, (s.value / total) * 74)} height="3" rx="1.5" fill="var(--fg-muted)" opacity="0.55" /></g>)}
    </svg>;
  }
  if (chart.type === "matrix") {
    const maxScore = Math.max(1, ...chart.bars.map((b) => b.score));
    const radar = chart.radar ?? [0.85, 0.72, 0.9, 0.65, 0.78];
    const poly = radar.map((v, i) => { const a = (i * Math.PI * 2) / radar.length - Math.PI / 2, r = 4 + v * 13; return `${(80 + Math.cos(a) * r).toFixed(1)},${(24 + Math.sin(a) * r).toFixed(1)}`; }).join(" ");
    return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
      {chart.bars.slice(0, 4).map((b, i) => <g key={i} transform={`translate(4 ${8 + i * 9})`}><rect width="54" height="5" rx="2.5" fill="var(--surface-hover)" /><rect width={Math.max(6, (b.score / maxScore) * 54)} height="5" rx="2.5" fill={b.chosen ? "currentColor" : "var(--fg-muted)"} opacity={b.chosen ? 1 : 0.55} /></g>)}
      <circle cx="80" cy="24" r="15" fill="none" stroke="var(--line-strong)" strokeWidth="0.7" />
      <polygon points={poly} fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
    </svg>;
  }
  if (chart.type === "grid") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <rect x="4" y="6" width="92" height="36" rx="4" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.8" />
    <rect x="4" y="6" width="92" height="9" rx="3" fill="currentColor" opacity="0.18" />
    {[15, 24, 33].map((y) => <path key={y} d={`M4 ${y}H96`} stroke="var(--line)" strokeWidth="0.7" />)}
    {[36, 68].map((x) => <path key={x} d={`M${x} 6V42`} stroke="var(--line)" strokeWidth="0.7" />)}
    <rect x="6" y="25.5" width="88" height="6" rx="1.5" fill="currentColor" opacity="0.22" />
  </svg>;
  if (chart.type === "marks") return <svg className="fs-mini" viewBox="-4 -4 108 64" aria-hidden="true"><rect width={100} height={56} rx={3} fill="var(--surface-hover)" stroke="var(--fg-muted)" strokeWidth={0.6} />{chart.points.map(([x, y], i) => <circle key={i} cx={x} cy={y * 0.56} r={3.5} fill="currentColor" stroke="var(--surface-alt)" />)}</svg>;
  if (chart.type === "column") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true"><path d="M8 9h84M8 24h84M8 43h84" fill="none" stroke="currentColor" opacity=".23" /><rect x="36" y={43 - chart.ratio * 36} width="29" height={Math.max(2, chart.ratio * 36)} rx="3" fill="currentColor" /></svg>;
  if (chart.type === "slots") return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    {[24, 50, 76].map((x) => <path key={x} d={`M${x} 4V44`} stroke="var(--line)" strokeWidth="0.7" strokeDasharray="1.5 2" />)}
    {chart.slots.slice(0, 5).map(([start, duration, done], i) => <g key={i}><rect x={3 + start * 92} y={5 + i * 8.2} width={Math.max(6, duration * 92)} height={5.2} rx={2.6} fill={done ? "var(--positive)" : "currentColor"} opacity={done ? 0.9 : 0.85} /><circle cx={3 + start * 92 + 2.5} cy={7.6 + i * 8.2} r="1.4" fill="var(--bg-canvas)" /></g>)}
  </svg>;
  if (chart.type === "day") return <DayRuler chart={chart} />;
  return <svg className="fs-mini" viewBox="0 0 100 48" aria-hidden="true">
    <rect x="4" y="6" width="92" height="36" rx="5" fill="var(--surface-alt)" stroke="var(--line-strong)" strokeWidth="0.8" />
    <rect x="10" y="12" width="22" height="7" rx="3.5" fill="currentColor" opacity="0.82" />
    <rect x="36" y="12" width="18" height="7" rx="3.5" fill="var(--fg-muted)" opacity="0.32" />
    <rect x="10" y="24" width="80" height="4" rx="2" fill="var(--surface-hover)" />
    <rect x="10" y="24" width="52" height="4" rx="2" fill="currentColor" opacity="0.75" />
    <circle cx="62" cy="26" r="3" fill="currentColor" stroke="var(--bg-canvas)" strokeWidth="1" />
    <rect x="10" y="33" width="60" height="3.5" rx="1.75" fill="var(--fg-muted)" opacity="0.28" />
  </svg>;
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

function WorkspaceCard({ card, fr, onOpen, featured }: { card: Card; fr: boolean; onOpen?: (id: string) => void; featured: boolean }) {
  const { id, title, kind = "other", ink, primary, secondary, chart, run, locked, failed, pin, dayEdit, onDayChange, review } = card;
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
  const fact = pending ? (phase === "error" ? (fr ? "La demande a échoué" : "The request failed") : (fr ? "Demande interrompue" : "Request interrupted"))
    : choice?.label || centre || primary || secondary;
  const tool = !pending ? toolNames[card.tool ?? kind][fr ? 0 : 1] : "";
  const action = choice ? (fr ? "Préciser le lieu" : "Confirm the place") : centre ? (fr ? "Revoir sur la carte" : "View on map") : resume || placementLabel(placement, fr);
  const role = tool && normalize(tool) !== normalize(title) && normalize(tool) !== normalize(fact ?? "") ? tool : "";
  const meta = ready ? (role ? readyLabel + " · " + role : readyLabel) : role;
  const caption = chart?.type === "day" && !card.recovering ? chart.caption : secondary;
  const extra = choice ? choice.count + (fr ? " villes possibles" : " possible cities")
    : !resume && !centre && !pending && primary && caption && primary !== caption && normalize(caption) !== normalize(role) ? caption : undefined;

  return <div className="fs-work-item" data-featured={featured} data-day={!!quick} data-pin={!!pin} data-ink={tone} data-review={deck} data-plot={chart?.type} data-opens={id}>
    <div className={quick || deck || card.onUndoHome ? "fs-quick-heading" : undefined}>
      <button type="button" className="fs-card forma-press" data-featured={featured} data-ink={tone} data-testid={"forma-home-recent-" + id}
        data-has-art={hasArt} data-returns={leaves ? "list" : undefined} data-spatial={chart?.type === "spatial"} onClick={open}
        aria-label={(fr ? "Ouvrir " : "Open ") + title} aria-describedby={"card-" + id}>
        <span className="fs-card-name"><span>{title}</span>
          {locked && <Lock size={15} aria-label={fr ? "Verrouillé" : "Locked"} />}{!leaves && !action && <ArrowUpRight size={17} aria-hidden="true" />}
        </span>
        <span className="fs-card-body" id={"card-" + id} data-kind={kind}>
          <span className="fs-card-fact" aria-live={phase !== "streaming" && (run || quick || deck) ? "polite" : undefined}>
            {(meta || pin || progress) && <span className="fs-card-context">
              {progress && leaves && <span className="sr-only">{progress.done} / {progress.total}</span>}
              {!!progress?.total && !leaves && <span data-progress-origin=""><CompletionCount done={progress.done} total={progress.total} lang={fr ? "fr" : "en"} /></span>}
              {meta && (!leaves || ready) && <span className="fs-card-tool" data-index-arrival={ready || undefined}>{meta}</span>}
              {pin && <span className="fs-pin-label"><Pin size={14} fill="currentColor" aria-hidden="true" /><span>{fr ? "Épinglé" : "Pinned"}</span></span>}
            </span>}
            {run?.phase === "streaming" ? <TabRunIndicator run={run} /> : fact && <strong>{fact}</strong>}
            {extra && <small>{extra}</small>}
            {action && <span className="fs-return-action" data-place-choice={!!choice}>{action}<ArrowUpRight size={16} aria-hidden="true" /></span>}
            {failed && <small role="status">{fr ? "Non enregistré" : "Not saved"}</small>}
          </span>
          {leaves && <ListReturn leaves={leaves} fr={fr} />}
          {hasArt && <span className="fs-card-art">
            {liveSnap ? <LiveSurfaceThumb id={id} code={liveSnap.code} state={liveSnap.state} /> : chart ? <Snapshot chart={chart} atlas={atlas} question={choice?.label} /> : null}
          </span>}
        </span>
      </button>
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

export function WorkspaceCards({ cards, fr, onOpen }: { cards: readonly Card[]; fr: boolean; onOpen?: (id: string) => void }) {
  if (!cards.length) return null;
  const featured = cards.find((card) => card.pin) ?? cards.find((card) => (!card.run || card.run.phase === "done") && (card.chart || card.review || card.dayEdit || card.progress));
  const ordered = featured ? [featured, ...cards.filter((card) => card !== featured)] : cards;
  return <div className="fs-collection relative z-[1]" role="group" aria-label={fr ? "Mes espaces" : "My spaces"}>
    {ordered.map((card) => <WorkspaceCard key={card.id} card={card} fr={fr} onOpen={onOpen} featured={card === featured} />)}
  </div>;
}
