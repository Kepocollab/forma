import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { Plus, RotateCcw } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { z } from "zod";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import {
  addPlace, deletePlace, editPlace, fullName, MAX_PLACES, movePlace, readPlaces, resolvePlace,
  type Choice, type Place, type PlaceState,
} from "@/geography/places";
import { useFormaHost } from "@/openui/hostContext";
import { LocalSource } from "./LocalSource";
import { haversineKm, PlaceMap, routeDistanceKm, type Pin } from "./PlaceMap";
import { LocationInfo, placeStatus, PlaceActions, PlaceEditor } from "./PlaceActive";
import { PlaceOrderMenu } from "./PlaceOrderMenu";
import { PlaceListRow } from "./PlaceListRow";
import { animatePlaceReorder, focusPendingCityChoice, formatFlightEstimate } from "./placeBoardUtils";
import { getCachedCityAtlas, getCityAtlas, namedCity, resolveCity, searchCities } from "@/geography/cityAtlas";

interface BoardProps {
  symbol?: string; space?: string; fr: boolean; names: string[];
  value: unknown; save: (next: string) => void; disabled: boolean;
}
type SelectionOrigin = "map" | "list";

function Board({ fr, names, value, save, disabled, space, symbol }: BoardProps) {
  const state = useMemo(() => readPlaces(names, value), [names, value]);
  const [source, setSource] = useState<GeoSource | null>(null);
  const [atlas, setAtlas] = useState(getCachedCityAtlas);
  const suggestionsId = useId();
  useEffect(() => {
    let active = true;
    void getCityAtlas().then((data) => { if (active) setAtlas(data); });
    return () => { active = false; };
  }, []);
  const mapSource = source ?? atlas;
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [undo, setUndo] = useState<{ before: PlaceState; after: PlaceState } | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [focusRequest, refocus] = useReducer((n: number) => n + 1, 0);
  const [viewSelection, setViewSelection] = useState("");
  const [issue, setIssue] = useState("");
  const [evaluation, setEvaluation] = useState("");
  const activePanel = useRef<HTMLElement>(null);
  const rows = state.rows;
  const list = useRef<HTMLDivElement>(null);
  const former = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    former.current = animatePlaceReorder(list.current, former.current);
  }, [rows.map((row) => row.id).join(",")]);

  const suggestions = useMemo(() => searchCities(atlas, draft, fr, 8), [atlas, draft, fr]);
  const [results, pins] = useMemo(() => {
    const matched = rows.map((row) => source ? resolvePlace(row, source, choices[row.id]) : resolveCity(row, atlas, choices[row.id]));
    const pinned: Pin[] = [];
    rows.forEach((row, i) => {
      const point = matched[i]?.point;
      if (point) pinned.push({ ...row, index: i + 1, point });
    });
    return [matched, pinned] as const;
  }, [rows, source, atlas, choices]);

  const hasRoom = !disabled && rows.length < MAX_PLACES;
  const active = disabled && rows.some((row) => row.id === viewSelection) ? viewSelection : state.selected;
  const selectedIndex = rows.findIndex((row) => row.id === active);
  const activeRow = pins.length ? rows[selectedIndex] : undefined;
  const activeResult = activeRow ? results[selectedIndex] : undefined;
  const hasActivePanel = Boolean(activeRow && activeResult);
  const totalRouteKm = useMemo(() => (pins.length >= 2 ? Math.round(routeDistanceKm(pins)) : 0), [pins]);
  const activePinIndex = activeRow ? pins.findIndex((pin) => pin.id === activeRow.id) : -1;
  const activeLegKm = activePinIndex > 0 ? Math.round(haversineKm(pins[activePinIndex - 1]!.point.xy, pins[activePinIndex]!.point.xy)) : null;

  useLayoutEffect(() => {
    if (!space || !symbol || !atlas || source || disabled) return;
    const frame = requestAnimationFrame(() =>
      focusPendingCityChoice(space, symbol, atlas, state, active, hasActivePanel, activePanel.current, list.current),
    );
    return () => cancelAnimationFrame(frame);
  }, [space, symbol, atlas, source, disabled, state, active, hasActivePanel]);

  const canUndo = undo && state.next === undo.after.next && rows.length === undo.after.rows.length
    && rows.every((row, i) => row.id === undo.after.rows[i]?.id && row.revision === undo.after.rows[i]?.revision && row.label === undo.after.rows[i]?.label);
  const duplicate = fr ? "Ce lieu est déjà dans la liste." : "This place is already in the list.";

  function change(next: PlaceState, record = true) {
    if (disabled || next === state) return false;
    if (record) setUndo({ before: state, after: next });
    save(JSON.stringify(next));
    setEditing(null);
    setIssue("");
    setEvaluation("");
    return true;
  }
  function announce(label: string, index: number, total: number, km: number | null = null) {
    const amount = km === null ? "" : ` · +${km.toLocaleString(fr ? "fr-FR" : "en-US")} km`;
    setEvaluation(`${label} · ${fr ? "étape" : "stop"} ${index}/${total}${amount}`);
  }
  function announcePin(id: string) {
    select(id);
    const at = pins.findIndex((pin) => pin.id === id);
    const pin = pins[at];
    if (pin) announce(pin.label, pin.index, rows.length, at > 0 ? Math.round(haversineKm(pins[at - 1]!.point.xy, pin.point.xy)) : null);
  }
  function addPoint(point: PointFeature) {
    const next = addPlace(state, fullName(point));
    if (!change(next)) { setIssue(duplicate); setEvaluation(""); return; }
    const km = pins.length ? Math.round(haversineKm(pins.at(-1)!.point.xy, point.xy)) : null;
    announce(fullName(point), next.rows.length, next.rows.length, km);
  }
  function add() {
    if (!draft.trim()) return;
    const next = addPlace(state, draft);
    if (!change(next)) { setIssue(duplicate); setEvaluation(""); return; }
    setDraft("");
    const row = next.rows.at(-1);
    if (!row) return;
    const point = (source ? resolvePlace(row, source) : resolveCity(row, atlas)).point;
    announce(row.label, next.rows.length, next.rows.length,
      point && pins.length ? Math.round(haversineKm(pins.at(-1)!.point.xy, point.xy)) : null);
  }
  function reorder(nextIndex: number) {
    if (!activeRow) return;
    const order = pins.filter((pin) => pin.id !== activeRow.id);
    const moved = pins.find((pin) => pin.id === activeRow.id);
    if (moved) order.splice(nextIndex, 0, moved);
    if (!change(movePlace(state, activeRow.id, nextIndex))) return;
    setEvaluation(`${activeRow.label} · ${fr ? "étape" : "stop"} ${nextIndex + 1}/${rows.length} · ${Math.round(routeDistanceKm(order)).toLocaleString(fr ? "fr-FR" : "en-US")} km`);
  }
  function select(id: string) {
    refocus();
    if (active === id) return;
    if (disabled) setViewSelection(id);
    else change({ ...state, selected: id }, false);
  }
  function focusListRow(id: string) {
    Array.from(list.current?.querySelectorAll<HTMLElement>("[data-place-id]") ?? [])
      .find((node) => node.dataset.placeId === id)?.querySelector<HTMLButtonElement>(".geo-choose")?.focus({ preventScroll: true });
  }
  function focusSelection(id: string, where: SelectionOrigin) {
    if (where === "map") activePanel.current?.focus({ preventScroll: true });
    else focusListRow(id);
  }
  function forget(id: string) {
    setChoices((current) => { const next = { ...current }; delete next[id]; return next; });
  }
  function choose(row: Place, point: PointFeature, where: SelectionOrigin) {
    if (!mapSource || disabled) return;
    if (!source && atlas) {
      for (const region of [false, true]) {
        const label = namedCity(point, fr, region);
        if (resolveCity({ ...row, label }, atlas).point?.id !== point.id) continue;
        const next = editPlace(state, row.id, label);
        if (next === state) { setIssue(duplicate); return; }
        if (change({ ...next, selected: row.id })) { refocus(); focusSelection(row.id, where); }
        return;
      }
    }
    refocus();
    setChoices((current) => ({ ...current, [row.id]: { source: mapSource, revision: row.revision, label: row.label, pointId: point.id } }));
  }
  function closeEdit(row: Place, where: SelectionOrigin) {
    setEditing(null);
    if (where === "map") focusSelection(row.id, where);
    else requestAnimationFrame(() => focusListRow(row.id));
  }
  const editForm = (row: Place, where: SelectionOrigin) => (
    <PlaceEditor key={row.id} row={row} fr={fr} cancel={() => closeEdit(row, where)} save={(label) => {
      if (!label || label === row.label) { closeEdit(row, where); return; }
      if (change(editPlace(state, row.id, label))) { forget(row.id); closeEdit(row, where); }
      else setIssue(duplicate);
    }} />
  );
  const rowActions = (row: Place, where: SelectionOrigin) => (
    <PlaceActions fr={fr} edit={() => { select(row.id); setEditing(row.id); }} besideMap={where === "map"}
      remove={() => { forget(row.id); change(deletePlace(state, row.id)); }} />
  );
  const mapPane = (
    <div className="geo-side" key="map-pane">
      {mapSource && pins.length > 0 && <PlaceMap source={mapSource} pins={pins} selected={active} fr={fr} select={announcePin} focusRequest={focusRequest}
        key={source ? "file" : "atlas"} owner={!source && !disabled && space && symbol ? { space, symbol } : undefined} />}
      {!source && !pins.length && <p className="geo-text">
        {fr ? "Aucun lieu reconnu dans la carte locale. Temps de trajet inconnu." : "No matching place in the local map. Travel time unknown."}
      </p>}
    </div>
  );

  return (
    <section className="forma-geo forma-reveal" data-testid="place-board">
      <div className="geo-top">
        <h2>{fr ? "Lieux" : "Places"}</h2>
        <span className="geo-text tabular-nums" aria-live="polite">
          {pins.length} / {rows.length} {fr ? (pins.length === 1 ? "localisé" : "localisés") : "located"}
          {pins.length >= 2 && ` · ${totalRouteKm.toLocaleString(fr ? "fr-FR" : "en-US")} km`}
          {pins.length >= 2 && totalRouteKm >= 450 && formatFlightEstimate(totalRouteKm, fr)}
        </span>
      </div>
      <p className="geo-text geo-command-status tabular-nums" role="status" aria-live="polite" aria-atomic="true"
        data-testid="geo-eval" style={{ fontSize: 12 }}>{evaluation}</p>
      <div className="geo-split" data-map={pins.length > 0} data-active={Boolean(activeRow && activeResult)}>
        {pins.length > 0 && mapPane}
        {hasActivePanel && activeRow && activeResult && (
          <aside ref={activePanel} tabIndex={-1} className="geo-active" data-testid="place-active" aria-label={fr ? "Lieu sélectionné" : "Selected place"}>
            {editing === activeRow.id && !disabled ? editForm(activeRow, "map") : (
              <div className="geo-active-heading">
                <div className="min-w-0 flex-1" aria-live="polite" aria-atomic="true">
                  <strong data-testid="place-active-name">{activeRow.label}</strong>
                  <span className="geo-text tabular-nums">
                    {placeStatus(activeRow, activeResult, fr)}
                    {activeLegKm !== null && ` · +${activeLegKm.toLocaleString(fr ? "fr-FR" : "en-US")} km ${fr ? "du précédent" : "from previous"}`}
                  </span>
                </div>
                {!disabled && (
                  <div className="geo-active-tools">
                    {rows.length > 1 && <PlaceOrderMenu value={selectedIndex} count={rows.length} labels={rows.map((entry) => entry.label)}
                      fr={fr} onChange={reorder} />}
                    {rowActions(activeRow, "map")}
                  </div>
                )}
              </div>
            )}
            {editing !== activeRow.id && <LocationInfo key={activeRow.id} row={activeRow} fr={fr} result={activeResult}
              disabled={disabled} besideMap choose={(row, point) => choose(row, point, "map")} />}
          </aside>
        )}
        <div className="geo-list" ref={list} key="place-list">
          {hasRoom && (
            <form className="geo-edit" onSubmit={(e) => { e.preventDefault(); add(); }}>
              <input list={suggestionsId} value={draft} maxLength={256} onChange={(e) => { setDraft(e.currentTarget.value); if (issue) setIssue(""); }}
                aria-label={fr ? "Ajouter un lieu" : "Add a place"} placeholder={fr ? "Ville, lieu ou adresse…" : "City, place or address…"} />
              <datalist id={suggestionsId}>{suggestions.map((option) => <option key={option} value={option} />)}</datalist>
              <button type="submit" disabled={!draft.trim()} className="geo-icon forma-press" aria-label={fr ? "Ajouter" : "Add"}><Plus size={18} aria-hidden /></button>
            </form>
          )}
          {hasRoom && source && (
            <AtelierSelect className="geo-choice" ariaLabel={fr ? "Ajouter depuis le fichier" : "Add from file"}
              value="" placeholder={fr ? "Ajouter depuis le fichier…" : "Add from file…"}
              options={source.points.map((point) => ({ value: point.id, label: `${fullName(point)} · #${point.index}` }))}
              onChange={(id) => {
                const point = source.points.find((entry) => entry.id === id);
                if (point) addPoint(point);
              }} />
          )}
          <p className="geo-text geo-command-status" role="status">{issue}</p>
          {rows.map((row, i) => (
            <PlaceListRow key={row.id} row={row} index={i} rows={rows} result={results[i]!} selected={row.id === active}
              hasActivePanel={hasActivePanel} editing={editing === row.id} disabled={disabled} source={source} fr={fr}
              editForm={editForm(row, "list")} actions={rowActions(row, "list")}
              onSelect={() => select(row.id)} onMove={(nextIdx) => change(movePlace(state, row.id, nextIdx))}
              onChoose={(place, point) => choose(place, point, "list")} />
          ))}
        </div>
        {pins.length === 0 && mapPane}
        {!disabled && (
          <div className="geo-footer">
            {canUndo && <button type="button" className="geo-action forma-press"
              onClick={() => { change({ ...undo.before, next: Math.max(state.next, undo.before.next) }, false); setUndo(null); }}>
              <RotateCcw size={14} aria-hidden />{fr ? "Annuler la modification" : "Undo edit"}
            </button>}
            <LocalSource fr={fr} onSource={(next) => { setSource(next); setChoices({}); }} source={source} />
          </div>
        )}
      </div>
    </section>
  );
}

export const PlaceBoard = defineComponent({
  name: "PlaceBoard",
  description: "Offline locator. Use only requested place labels, language, and an empty $locations string. No coordinates, travel estimates or arbitrary sources: only the bundled city atlas and explicit local files supply geometry.",
  props: z.object({ names: z.array(z.string()), lang: z.enum(["en", "fr"]), locations: reactive(z.string()) }),
  component: ({ props, bindSource, statementId }) => {
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const field = useStateField("locations", props.locations);
    return <div {...(bindSource ? bindSource() : {})}>
      <Board key={host?.workspaceId} space={host?.workspaceId} symbol={statementId} names={props.names} fr={props.lang === "fr"} value={field.value}
        save={(value) => field.setValue(value)} disabled={streaming || Boolean(host?.readOnly)} />
    </div>;
  },
});
