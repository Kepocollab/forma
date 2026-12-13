import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { Plus, RotateCcw } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { z } from "zod";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import {
  addPlace, deletePlace, editPlace, fullName, MAX_PLACES, movePlace, readPlaces, resolvePlace,
  type Choice, type Place, type PlaceState,
} from "@/geography/places";
import { useFormaHost } from "@/openui/hostContext";
import { cityToConfirm, takeCityChoice } from "@/components/studio/cityChoice";
import { LocalSource } from "./LocalSource";
import { haversineKm, PlaceMap, routeDistanceKm, type Pin } from "./PlaceMap";
import { LocationInfo, placeStatus, PlaceActions, PlaceEditor } from "./PlaceActive";
import { getCachedCityAtlas, getCityAtlas, namedCity, resolveCity, searchCities } from "@/geography/cityAtlas";

interface BoardProps {
  symbol?: string; space?: string;
  fr: boolean;
  names: string[];
  value: unknown;
  save: (next: string) => void;
  disabled: boolean;
}

type SelectionOrigin = "map" | "list";

function Board({ fr, names, value, save, disabled, space, symbol }: BoardProps) {
  const state = useMemo(() => readPlaces(names, value), [names, value]);
  const [source, setSource] = useState<GeoSource | null>(null);
  const [atlas, setAtlas] = useState(getCachedCityAtlas);
  const suggestionsId = useId();
  useEffect(() => {
    let active = true;
    void getCityAtlas().then(data => { if (active) setAtlas(data); });
    return () => { active = false; };
  }, []);
  const mapSource = source ?? atlas;
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [undo, setUndo] = useState<{ before: PlaceState; after: PlaceState } | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [focusRequest, refocus] = useReducer((n:number) => n+1, 0);
  const [viewSelection, setViewSelection] = useState("");
  const [issue, setIssue] = useState("");
  const activePanel = useRef<HTMLElement>(null);
  const rows = state.rows;
  const list = useRef<HTMLDivElement>(null);
  const former = useRef(new Map<string, number>());
  // Read all positions before writing. Retarget an interrupted reorder from its visible position.
  useLayoutEffect(() => {
    const nodes = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-place-id]") ?? []);
    const now = new Map(nodes.map(node => [node.dataset.placeId!, node.offsetTop]));
    if (now.size === former.current.size && nodes.every(n => former.current.has(n.dataset.placeId!))) {
      const shifts = nodes.map(node => former.current.get(node.dataset.placeId!)! - node.offsetTop);
      const offsets = nodes.map(node => new DOMMatrixReadOnly(getComputedStyle(node).transform === "none"
        ? undefined : getComputedStyle(node).transform).m42);
      nodes.forEach((node, i) => {
        node.getAnimations().filter(animation => animation.id === "place-order").forEach(animation => animation.cancel());
        const distance = shifts[i]! + offsets[i]!;
        if (distance && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          node.animate([{ transform: "translateY(" + distance + "px)" }, { transform: "none" }],
            { duration: 280, easing: "cubic-bezier(.45,0,.15,1)", id: "place-order" });
        }
      });
    }
    former.current = now;
  }, [rows.map(row => row.id).join(",")]);
  const suggestions = useMemo(() => searchCities(atlas, draft, fr, 8), [atlas, draft, fr]);
  const [results, pins] = useMemo(() => {
    const matched = rows.map(row => source ? resolvePlace(row, source, choices[row.id]) : resolveCity(row, atlas, choices[row.id]));
    const pinned: Pin[] = [];
    rows.forEach((row, i) => {
      const point = matched[i]?.point;
      if (point) pinned.push({ ...row, index: i + 1, point });
    });
    return [matched, pinned] as const;
  }, [rows, source, atlas, choices]);
  const hasRoom = !disabled && rows.length < MAX_PLACES;
  const active = disabled && rows.some(row => row.id === viewSelection) ? viewSelection : state.selected;
  const selectedIndex = rows.findIndex(row=>row.id===active);
  const activeRow = pins.length ? rows[selectedIndex] : undefined;
  const activeResult = activeRow ? results[selectedIndex] : undefined;
  const hasActivePanel = Boolean(activeRow && activeResult);
  const totalRouteKm = useMemo(() => pins.length >= 2 ? Math.round(routeDistanceKm(pins)) : 0, [pins]);
  const activePinIndex = activeRow ? pins.findIndex(pin => pin.id === activeRow.id) : -1;
  const activeLegKm = activePinIndex > 0 ? Math.round(haversineKm(pins[activePinIndex - 1]!.point.xy, pins[activePinIndex]!.point.xy)) : null;
  // Focus the decision, not a candidate. A second Enter must not resolve an
  // ambiguity or change the current marker until a person chooses a city.
  useLayoutEffect(()=>{
    if (!space || !symbol || !atlas || source || disabled) return;
    const frame=requestAnimationFrame(()=>{
      const next=cityToConfirm(state,atlas);
      if (!takeCityChoice(space,symbol,next) || !next) return;
      const host=next.id===active && hasActivePanel ? activePanel.current
        : Array.from(list.current?.querySelectorAll<HTMLElement>("[data-place-id]") ?? [])
          .find(row=>row.dataset.placeId===next.id);
      const group=host?.querySelector<HTMLElement>(".geo-homonyms");
      if (!group) return;
      group.focus({preventScroll:true});
      const box=group.getBoundingClientRect();
      if (box.bottom>window.innerHeight-104 || box.top<108)
        group.scrollIntoView({behavior:"instant",block:"center",inline:"nearest"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[space,symbol,atlas,source,disabled,state,active,hasActivePanel]);
  const canUndo = undo && state.next === undo.after.next && rows.length === undo.after.rows.length &&
    rows.every((row, i) => row.id === undo.after.rows[i]?.id && row.revision === undo.after.rows[i]?.revision && row.label === undo.after.rows[i]?.label);
  const duplicate = fr ? "Ce lieu est déjà dans la liste." : "This place is already in the list.";
  function change(next: PlaceState, record = true) {
    if (disabled || next === state) return false;
    if (record) setUndo({ before: state, after: next });
    save(JSON.stringify(next));
    setEditing(null);
    setIssue("");
    return true;
  }
  function select(id: string) {
    refocus();
    if (active === id) return;
    if (disabled) setViewSelection(id);
    else change({ ...state, selected: id }, false);
  }
  function focusListRow(id: string) {
    Array.from(list.current?.querySelectorAll<HTMLElement>("[data-place-id]") ?? [])
      .find(node => node.dataset.placeId === id)?.querySelector<HTMLButtonElement>(".geo-choose")?.focus({ preventScroll: true });
  }
  function focusSelection(id: string, where: SelectionOrigin) {
    if (where === "map") activePanel.current?.focus({ preventScroll: true });
    else focusListRow(id);
  }
  function choose(row: Place, point: PointFeature, where: SelectionOrigin) {
    if (!mapSource || disabled) return;
    if (!source && atlas) {
      for (const region of [false,true]) {
        const label=namedCity(point,fr,region);
        if (resolveCity({...row,label},atlas).point?.id!==point.id) continue;
        const next=editPlace(state,row.id,label);
        if (next===state) { setIssue(duplicate); return; }
        if (change({...next, selected:row.id})) {
          refocus();
          focusSelection(row.id, where);
        }
        return;
      }
    }
    refocus();
    setChoices(current => ({
      ...current, [row.id]: { source: mapSource, revision: row.revision, label: row.label, pointId: point.id },
    }));
  }
  function attach(next: GeoSource | null) {
    setSource(next);
    setChoices({});
  }
  function edit(row: Place) {
    select(row.id);
    setEditing(row.id);
  }
  function closeEdit(row: Place, where: SelectionOrigin) {
    setEditing(null);
    if (where === "map") focusSelection(row.id, where);
    else requestAnimationFrame(()=>focusListRow(row.id));
  }
  function editForm(row: Place, where: SelectionOrigin) {
    return <PlaceEditor key={row.id} row={row} fr={fr} cancel={()=>closeEdit(row, where)} save={label=>{
      if (!label || label === row.label) { closeEdit(row, where); return; }
      if (change(editPlace(state, row.id, label))) { forget(row.id); closeEdit(row, where); }
      else setIssue(duplicate);
    }} />;
  }
  function rowActions(row: Place, where: SelectionOrigin) {
    return <PlaceActions fr={fr} edit={()=>edit(row)} besideMap={where==="map"}
      remove={()=>{ forget(row.id); change(deletePlace(state,row.id)); }} />;
  }
  function forget(id: string) {
    setChoices(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }
  const mapPane = <div className="geo-side" key="map-pane">
    {mapSource && pins.length > 0 && <PlaceMap source={mapSource} pins={pins} selected={active} fr={fr} select={select} focusRequest={focusRequest}
      key={source ? "file" : "atlas"} owner={!source && !disabled && space && symbol ? {space,symbol} : undefined} />}
    {!source && !pins.length && <p className="geo-text">
      {fr ? "Aucun lieu reconnu dans la carte locale. Temps de trajet inconnu."
        : "No matching place in the local map. Travel time unknown."}
    </p>}
  </div>;
  return <section className="forma-geo forma-reveal" data-testid="place-board">
    <div className="geo-top">
      <h2>{fr ? "Lieux" : "Places"}</h2>
      <span className="geo-text tabular-nums" aria-live="polite">
        {pins.length} / {rows.length} {fr ? pins.length===1 ? "localisé" : "localisés" : "located"}
        {pins.length >= 2 && ` · ${totalRouteKm.toLocaleString(fr ? "fr-FR" : "en-US")} km`}
        {pins.length >= 2 && totalRouteKm >= 450 && (() => {
          const totalMin = Math.round((totalRouteKm / 820 + 0.5) * 60);
          const hrs = Math.floor(totalMin / 60), mins = totalMin % 60;
          const time = `${hrs}h${mins ? String(mins).padStart(2, "0") : ""}`;
          return fr ? ` (~${time} en vol)` : ` (~${time} flight est.)`;
        })()}
      </span>
    </div>
    <div className="geo-split" data-map={pins.length > 0} data-active={Boolean(activeRow && activeResult)}>
      {pins.length > 0 && mapPane}
      {hasActivePanel && activeRow && activeResult && <aside ref={activePanel} tabIndex={-1} className="geo-active" data-testid="place-active"
        aria-label={fr ? "Lieu sélectionné" : "Selected place"}>
        {editing === activeRow.id && !disabled ? editForm(activeRow, "map") :
          <div className="geo-active-heading">
            <div aria-live="polite" aria-atomic="true">
              <strong data-testid="place-active-name">{activeRow.label}</strong>
              <span className="geo-text tabular-nums">
                {placeStatus(activeRow, activeResult, fr)}
                {activeLegKm !== null && ` · +${activeLegKm.toLocaleString(fr ? "fr-FR" : "en-US")} km ${fr ? "du précédent" : "from previous"}`}
              </span>
            </div>
            {!disabled && <div className="geo-active-tools">
              {rows.length > 1 && <select aria-label={fr ? "Position du lieu" : "Place order"} value={selectedIndex} className="geo-order"
                onChange={event => change(movePlace(state, activeRow.id, Number(event.currentTarget.value)))}>
                {rows.map((entry, n) => <option key={entry.id} value={n}>{n + 1}</option>)}
              </select>}
              {rowActions(activeRow, "map")}
            </div>}
          </div>}
        {editing !== activeRow.id && <LocationInfo key={activeRow.id} row={activeRow}
          fr={fr} result={activeResult} disabled={disabled} besideMap choose={(row, point) => choose(row, point, "map")} />}
      </aside>}
      <div className="geo-list" ref={list} key="place-list">
        {hasRoom && <form className="geo-edit" onSubmit={e => {
          e.preventDefault();
          if (!draft.trim()) return;
          if (change(addPlace(state, draft))) setDraft("");
          else setIssue(duplicate);
        }}>
          <input list={suggestionsId} value={draft} maxLength={256} onChange={e => { setDraft(e.currentTarget.value); if (issue) setIssue(""); }}
            aria-label={fr ? "Ajouter un lieu" : "Add a place"} placeholder={fr ? "Ville, lieu ou adresse…" : "City, place or address…"} />
          <datalist id={suggestionsId}>
            {suggestions.map((option) => <option key={option} value={option} />)}
          </datalist>
          <button type="submit" disabled={!draft.trim()} className="geo-icon forma-press" aria-label={fr ? "Ajouter" : "Add"}><Plus size={18} aria-hidden /></button>
        </form>}
        {hasRoom && source && <select className="geo-choice" aria-label={fr ? "Ajouter depuis le fichier" : "Add from file"} value=""
          onChange={e => {
            const point = source.points.find(p => p.id === e.currentTarget.value);
            if (point && !change(addPlace(state, fullName(point)))) setIssue(duplicate);
          }}>
          <option value="">{fr ? "Ajouter depuis le fichier…" : "Add from file…"}</option>
          {source.points.map(p => <option key={p.id} value={p.id}>{fullName(p)} · #{p.index}</option>)}
        </select>}
        <p className="geo-text geo-command-status" role="status">{issue}</p>
        {rows.map((row, i) => {
          const result = results[i]!;
          const selected = row.id === active;
          return <div key={row.id} data-place-id={row.id} className="geo-row" data-location-status={result.status} data-selected={selected}>
            {editing === row.id && !hasActivePanel && !disabled ? editForm(row, "list") : <div className="geo-choice-line">
              {selected && !hasActivePanel && rows.length > 1 && !disabled
                ? <select aria-label={fr ? "Position du lieu" : "Place order"} value={i} className="geo-order"
                  onChange={event => change(movePlace(state, row.id, Number(event.currentTarget.value)))}>
                  {rows.map((entry, n) => <option key={entry.id} value={n}>{n + 1}</option>)}
                </select>
                : <span className="geo-order">{i + 1}</span>}
              <button type="button" className="geo-choose" onClick={() => select(row.id)} aria-pressed={selected}>
                <span>{row.label}<span className="geo-text">{placeStatus(row, result, fr)}</span></span>
              </button>
              {selected && !hasActivePanel && !disabled && rowActions(row, "list")}
            </div>}
            {(!hasActivePanel ? (selected && (source || result.point) || result.choices.length > 0 && (!source || selected))
              : (!selected && !source && result.choices.length > 0)) && editing !== row.id &&
              <LocationInfo row={row} fr={fr} result={result} choose={(place, point) => choose(place, point, "list")} disabled={disabled} />}
          </div>;
        })}
      </div>
      {pins.length === 0 && mapPane}
      {!disabled && <div className="geo-footer">
        {canUndo && <button type="button" className="geo-action forma-press"
          onClick={() => { change({ ...undo.before, next: Math.max(state.next, undo.before.next) }, false); setUndo(null); }}>
          <RotateCcw size={14} aria-hidden />{fr ? "Annuler la modification" : "Undo edit"}
        </button>}
        <LocalSource fr={fr} onSource={attach} source={source} />
      </div>}
    </div>
  </section>;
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
        save={value => field.setValue(value)} disabled={streaming || Boolean(host?.readOnly)} />
    </div>;
  },
});
