import { Check, Pencil, Trash2, X } from "lucide-react";
import type { PointFeature } from "@/geography/geojson";
import { fullName, streetWithoutNumber, type Place, type Resolution } from "@/geography/places";
import { namedCity } from "@/geography/cityAtlas";

const statuses = {
  fr: { unknown: "À localiser", exact: "Point du fichier", approximate: "Centre indicatif", ambiguous: "À confirmer" },
  en: { unknown: "Not located", exact: "File point", approximate: "Approximate centre", ambiguous: "To confirm" },
};

export function placeStatus(row: Place, result: Resolution, fr: boolean) {
  return result.status === "unknown" && streetWithoutNumber(row.label)
    ? fr ? "Quel numéro dans cette rue ?" : "What street number?"
    : statuses[fr ? "fr" : "en"][result.status];
}

export function LocationInfo({ row, result, fr, choose, disabled, besideMap }: {
  row: Place; result: Resolution; fr: boolean; disabled: boolean; besideMap?: boolean;
  choose: (row: Place, point: PointFeature) => void;
}) {
  const point = result.point;
  if (point) return <details className="geo-proof" onToggle={event=>{
    if (event.currentTarget.open) event.currentTarget.querySelector(".geo-coordinates")
      ?.scrollIntoView({ block:"nearest", inline:"nearest" });
  }}>
    <summary data-testid={besideMap ? "place-active-source" : undefined}>{fr ? "Vérifier la source" : "Check source"}</summary>
    <p>{point.origin && point.origin + " · "}{point.precision==="approximate" ? namedCity(point,fr) : fullName(point)}</p>
    <p className="geo-coordinates tabular-nums">Longitude {point.xy[0]}° · Latitude {point.xy[1]}°</p>
  </details>;
  if (!disabled && result.choices[0]?.precision==="approximate") {
    const qualified = (item: PointFeature) => namedCity(item,fr,
      result.choices.some(p => p.id!==item.id && namedCity(p,fr)===namedCity(item,fr)));
    return <div className="geo-homonyms" role="group" tabIndex={-1} aria-label={(fr ? "Préciser " : "Locate ")+row.label}>
      {result.choices.map(point=><button key={point.id} type="button" className="forma-press"
        onClick={()=>choose(row,point)}>{qualified(point)}</button>)}
    </div>;
  }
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

export function PlaceActions({ fr, edit, remove, besideMap }: {
  fr: boolean; edit: () => void; remove: () => void; besideMap?: boolean;
}) {
  return <div className="geo-place-actions">
    <button type="button" className="geo-icon forma-press" data-testid={besideMap ? "place-active-edit" : undefined}
      onClick={edit} aria-label={fr ? "Corriger ce lieu" : "Edit this place"}><Pencil size={15} aria-hidden /></button>
    <button type="button" className="geo-icon forma-press" onClick={remove}
      aria-label={fr ? "Retirer ce lieu" : "Remove this place"}><Trash2 size={15} aria-hidden /></button>
  </div>;
}

export function PlaceEditor({ row, fr, save, cancel }: {
  row: Place; fr: boolean; save: (label: string) => void; cancel: () => void;
}) {
  return <form className="geo-edit"
    onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); } }}
    onSubmit={e => { e.preventDefault(); save(String(new FormData(e.currentTarget).get("label") ?? "").trim()); }}>
    <input name="label" aria-label={fr ? "Adresse ou nom" : "Address or name"} autoFocus
      defaultValue={row.label} maxLength={256} required pattern=".*\S.*" />
    <button type="submit" className="geo-icon forma-press" aria-label={fr ? "Appliquer" : "Apply"}><Check size={17} aria-hidden /></button>
    <button type="button" className="geo-icon forma-press" onClick={cancel}
      aria-label={fr ? "Annuler" : "Cancel"}><X size={16} aria-hidden /></button>
  </form>;
}
