import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { Check, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import type { GeoSource, PointFeature } from "@/geography/geojson";
import {
  addPlace, deletePlace, editPlace, fullName, MAX_PLACES, movePlace, readPlaces, resolvePlace,
  streetWithoutNumber, type Choice, type Place, type PlaceState, type Resolution,
} from "@/geography/places";
import { useFormaHost } from "@/openui/hostContext";
import { LocalSource } from "./LocalSource";
import { PlaceMap, type Pin } from "./PlaceMap";
import { getCityAtlas, resolveCity, type Atlas } from "@/geography/cityAtlas";

interface BoardProps {
  fr: boolean;
  names: string[];
  value: unknown;
  save: (next: string) => void;
  disabled: boolean;
}

const statuses = {
  fr: { unknown: "À localiser", exact: "Point du fichier", approximate: "Centre indicatif", ambiguous: "À confirmer" },
  en: { unknown: "Not located", exact: "File point", approximate: "Approximate centre", ambiguous: "To confirm" },
};

function LocationInfo({ row, result, fr, choose, disabled }: {
  row: Place; result: Resolution; fr: boolean; disabled: boolean;
  choose: (row: Place, point: PointFeature) => void;
}) {
  const point = result.point;
  if (point) return <details>
    <summary>{fr ? "Vérifier la source" : "Check source"}</summary>
    <p>{point.origin && point.origin + " · "}{fullName(point)}</p>
    <p className="tabular-nums">Longitude {point.xy[0]}° · Latitude {point.xy[1]}°</p>
  </details>;
  if (result.choices.length && !disabled) return <select value="" className="geo-choice"
    aria-label={fr ? "Choisir le lieu" : "Choose the place"}
    onChange={event => {
      const match = result.choices.find(p => p.id === event.target.value);
      if (match) choose(row, match);
    }}>
    <option value="">{fr ? "Quel lieu correspond ?" : "Which place matches?"}</option>
    {result.choices.map(p => <option key={p.id} value={p.id}>
      {fullName(p)} · {p.xy[0]}°, {p.xy[1]}° · #{p.index}
    </option>)}
  </select>;
  if (result.status !== "unknown") return <p className="geo-text">
    {fr ? "Il manque une adresse précise dans le fichier." : "A precise address is missing from the file."}
  </p>;
  return null;
}

function Board({ fr, names, value, save, disabled }: BoardProps) {
  const state = useMemo(() => readPlaces(names, value), [names, value]);
  const [source, setSource] = useState<GeoSource | null>(null);
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const wantAtlas = state.rows.length > 0;
  useEffect(() => {
    if (!wantAtlas) return;
    let active = true;
    void getCityAtlas().then(data => { if (active) setAtlas(data); });
    return () => { active = false; };
  }, [wantAtlas]);
  const mapSource = source ?? atlas;
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [undo, setUndo] = useState<PlaceState | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const labels = statuses[fr ? "fr" : "en"];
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
  const active = state.selected;
  function change(next: PlaceState, record = true) {
    if (disabled) return;
    if (record) setUndo(state);
    save(JSON.stringify(next));
    setEditing(null);
  }
  function select(id: string) {
    if (active !== id) change({ ...state, selected: id }, false);
  }
  function choose(row: Place, point: PointFeature) {
    if (!mapSource || disabled) return;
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
  function forget(id: string) {
    setChoices(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }
  return <section className="forma-geo forma-reveal" data-testid="place-board">
    <div className="geo-top">
      <h2>{fr ? "Lieux" : "Places"}</h2>
      <span className="geo-text tabular-nums" aria-live="polite">
        {pins.length} / {rows.length} {fr ? "sur la carte" : "on map"}
      </span>
    </div>
    <div className="geo-split" data-map={pins.length > 0}>
      <div className="geo-list" ref={list}>
        {rows.map((row, i) => {
          const result = results[i]!;
          const selected = row.id === active;
          return <div key={row.id} data-place-id={row.id} className="geo-row" data-location-status={result.status} data-selected={selected}>
            {editing === row.id && !disabled ? <form className="geo-edit"
              onKeyDown={e => { if (e.key === "Escape") setEditing(null); }}
              onSubmit={e => {
                e.preventDefault();
                const label = String(new FormData(e.currentTarget).get("label") ?? "").trim();
                if (label) { forget(row.id); change(editPlace(state, row.id, label)); }
              }}>
              <input name="label" aria-label={fr ? "Adresse ou nom" : "Address or name"} autoFocus
                defaultValue={row.label} maxLength={256} required pattern=".*\S.*" />
              <button type="submit" className="geo-icon forma-press" aria-label={fr ? "Appliquer" : "Apply"}><Check size={17} aria-hidden /></button>
              <button type="button" className="geo-icon forma-press" onClick={() => setEditing(null)}
                aria-label={fr ? "Annuler" : "Cancel"}><X size={16} aria-hidden /></button>
            </form> : <div className="geo-choice-line">
              {selected && rows.length > 1 && !disabled
                ? <select aria-label={fr ? "Position du lieu" : "Place order"} value={i} className="geo-order"
                  onChange={event => change(movePlace(state, row.id, Number(event.currentTarget.value)))}>
                  {rows.map((entry, n) => <option key={entry.id} value={n}>{n + 1}</option>)}
                </select>
                : <span className="geo-order">{i + 1}</span>}
              <button type="button" className="geo-choose" onClick={() => select(row.id)} aria-pressed={selected}>
                <span>{row.label}<span className="geo-text">
                  {result.status === "unknown" && streetWithoutNumber(row.label)
                    ? (fr ? "Quel numéro dans cette rue ?" : "What street number?") : labels[result.status]}
                </span></span>
              </button>
              {selected && !disabled && <>
                <button type="button" className="geo-icon forma-press" onClick={() => edit(row)} aria-label={fr ? "Corriger ce lieu" : "Edit this place"}>
                  <Pencil size={15} aria-hidden />
                </button>
                <button type="button" className="geo-icon forma-press" onClick={() => { forget(row.id); change(deletePlace(state, row.id)); }}
                  aria-label={fr ? "Retirer ce lieu" : "Remove this place"}><Trash2 size={15} aria-hidden /></button>
              </>}
            </div>}
            {selected && (source || result.choices.length > 0) && editing !== row.id &&
              <LocationInfo row={row} fr={fr} result={result} choose={choose} disabled={disabled} />}
          </div>;
        })}
        {hasRoom && <form className="geo-edit" onSubmit={e => {
          e.preventDefault();
          if (!draft.trim()) return;
          change(addPlace(state, draft));
          setDraft("");
        }}>
          <input value={draft} maxLength={256} onChange={e => setDraft(e.currentTarget.value)}
            aria-label={fr ? "Ajouter un lieu" : "Add a place"} placeholder={fr ? "Nom ou adresse complète" : "Name or full address"} />
          <button type="submit" disabled={!draft.trim()} className="geo-icon forma-press" aria-label={fr ? "Ajouter" : "Add"}><Plus size={18} aria-hidden /></button>
        </form>}
        {hasRoom && source && <select className="geo-choice" aria-label={fr ? "Ajouter depuis le fichier" : "Add from file"} value=""
          onChange={e => {
            const point = source.points.find(p => p.id === e.currentTarget.value);
            if (point) change(addPlace(state, fullName(point)));
          }}>
          <option value="">{fr ? "Ajouter depuis le fichier…" : "Add from file…"}</option>
          {source.points.map(p => <option key={p.id} value={p.id}>{fullName(p)} · #{p.index}</option>)}
        </select>}
        {undo && !disabled && <button type="button" className="geo-action forma-press"
          onClick={() => { change(undo, false); setUndo(null); }}>
          <RotateCcw size={14} aria-hidden />{fr ? "Annuler la modification" : "Undo edit"}
        </button>}
      </div>
      <div className="geo-side">
        {mapSource && pins.length > 0 && <PlaceMap source={mapSource} pins={pins} selected={active} fr={fr} select={select} />}
        {!disabled && <LocalSource fr={fr} onSource={attach} source={source} />}
        <p className="geo-text">{!source && !pins.length && (fr ? "Aucun lieu reconnu dans la carte locale. " : "No matching place in the local map. ")}
          {fr ? "Temps de trajet inconnu." : "Travel time unknown."}</p>
      </div>
    </div>
  </section>;
}

export const PlaceBoard = defineComponent({
  name: "PlaceBoard",
  description: "Standalone offline locator. Use only requested search labels, language, and $locations initialized to an empty string. No coordinates, arbitrary sources, travel times or scores. Only an explicit local file can supply geometry.",
  props: z.object({ names: z.array(z.string()), lang: z.enum(["en", "fr"]), locations: reactive(z.string()) }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const streaming = useIsStreaming();
    const field = useStateField("locations", props.locations);
    return <div {...(bindSource ? bindSource() : {})}>
      <Board key={host?.workspaceId} names={props.names} fr={props.lang === "fr"} value={field.value}
        save={value => field.setValue(value)} disabled={streaming || Boolean(host?.readOnly)} />
    </div>;
  },
});
