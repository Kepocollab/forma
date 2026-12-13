import { namedCity, resolveCity, type Atlas } from "@/geography/cityAtlas";
import type { Place, PlaceState } from "@/geography/places";

type Choice = Place & { count:number; identity:string };

/** Only the bundled atlas can give a public, reproducible choice on the home screen.
 * Never surface an arbitrary unknown address, nor a point from a private layer. */
export function cityToConfirm(places:PlaceState | undefined, atlas:Atlas | null):Choice | undefined {
  if (!places || !atlas) return;
  const selected=places.rows.find(row=>row.id===places.selected);
  const inspect=(row:Place) => {
    const match=resolveCity(row,atlas);
    if (match.status!=="ambiguous" || match.choices.length<2) return;
    return { ...row,count:match.choices.length,identity:JSON.stringify(match.choices.map(city=>city.id)) };
  };
  if (selected) {
    const current=inspect(selected);
    if (current) return current;
  }
  for (const row of places.rows) {
    if (row===selected) continue;
    const next=inspect(row);
    if (next) return next;
  }
}

/** A named point here must be the same public centre that the preview plots. */
export function activeCentre(places:PlaceState,atlas:Atlas | null,fr:boolean) {
  const selected=places.rows.find(row=>row.id===places.selected);
  if (!selected || !atlas) return;
  const point=resolveCity(selected,atlas).point;
  return point && namedCity(point,fr);
}

let pending:{owner:string;map:string;choice:Choice;time:number} | undefined;

export function requestCityChoice(owner:string,map?:string,choice?:Choice) {
  pending=owner && map && choice ? {owner,map,choice,time:Date.now()} : undefined;
}

/** A single click from the index identifies a question, never the answer to it. */
export function takeCityChoice(owner:string,map:string,current?:Choice) {
  if (!pending || pending.owner!==owner || pending.map!==map) return false;
  const {choice,time}=pending;
  pending=undefined;
  const age=Date.now()-time;
  return age>=0 && age<3000 && current?.id===choice.id && current.label===choice.label &&
    current.revision===choice.revision && current.identity===choice.identity;
}
