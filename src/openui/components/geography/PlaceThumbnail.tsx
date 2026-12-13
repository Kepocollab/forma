import { useEffect, useMemo, useState } from "react";
import { getCachedCityAtlas, getCityAtlas, resolveCity, type Atlas } from "@/geography/cityAtlas";
import type { PlaceState } from "@/geography/places";
import { project } from "@/geography/projection";

interface PlaceThumbnailProps {
  places: PlaceState;
  fr: boolean;
  atlas?: Atlas | null;
  question?: string;
}

const WIDTH = 300;
const HEIGHT = 108;

export function useCityAtlas(wantsAtlas:boolean, atlas?: Atlas | null) {
  const [local, setLocal] = useState(getCachedCityAtlas);
  useEffect(() => {
    if (!wantsAtlas) return;
    let active = true;
    void getCityAtlas().then(result => { if (active) setLocal(result); });
    return () => { active = false; };
  }, [wantsAtlas]);
  return atlas === undefined ? local : atlas;
}

/** Private file layers live inside the workspace. A thumbnail may use only the shared public atlas. */
export function PlaceThumbnail({ places, fr, atlas, question }: PlaceThumbnailProps) {
  const source = useCityAtlas(atlas === undefined && places.rows.length > 0,atlas);
  const geometry = useMemo(() => {
    if (!source) return null;
    const marks = places.rows.flatMap(row => {
      const match = resolveCity(row, source).point;
      return match && match.xy.every(Number.isFinite) ? [{ id: row.id, xy: match.xy, name:match.name }] : [];
    });
    if (!marks.length) return null;
    return { marks, screen: project(marks.map(mark => mark.xy), [], WIDTH, HEIGHT, source.land, 26) };
  }, [places.rows, source]);

  if (!geometry) return <span className="geo-thumb-list" data-testid="place-thumb-list">
    <strong>{fr ? "À localiser" : "To locate"}</strong>
    <span>{places.rows.slice(0, 2).map(row => row.label).join(" · ") || (fr ? "Aucun lieu ajouté" : "No places yet")}</span>
  </span>;

  const shown=question && geometry.marks.length<=2 ? geometry.marks.map(mark=>mark.name).join(fr ? " et " : " and ") : "";
  const current=(id:string)=>!question && places.selected===id;
  return <span className="geo-thumb" data-testid="place-thumb-map">
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {geometry.screen.backdrop && <path d={geometry.screen.backdrop} className="geo-thumb-land" />}
      {geometry.marks.map((mark, i) => {
        const point = geometry.screen.points[i]!;
        return <circle key={mark.id} cx={point.x} cy={point.y}
          r={current(mark.id) ? 5.8 : 5} vectorEffect="non-scaling-stroke" data-current={current(mark.id)} />;
      })}
    </svg>
    <span className="geo-thumb-caption">
      {question && <span className="geo-thumb-note">{question}{fr ? " non placé" : " not shown"}</span>}
      {fr ? "Centres indicatifs" : "Approximate centres"}{shown && " : "+shown}
      {" · " + geometry.marks.length + (fr ? " sur " : " of ") + places.rows.length}
    </span>
  </span>;
}
