import type { GeoPoint, GeoSource, PointFeature } from "./geojson";
import type { Choice, Place, Resolution } from "./places";

export interface Atlas extends GeoSource { atlas: true; land: GeoPoint[][]; borders?: GeoPoint[][] }
type City = PointFeature & { names?: string[]; iso?: string };
const ORIGIN = "Natural Earth 1:10m · v5.1.2";
const key = (text: string) => text.trim().normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
  .replace(/[’‘]/gu, "'").replace(/[\s,]+/gu," ");
const indexes = new WeakMap<Atlas, Map<string, City[]>>();
const countries: Partial<Record<"fr"|"en", Intl.DisplayNames>> = {};

function country(city: City, language:"fr"|"en") {
  if (!city.iso || !/^[A-Z]{2}$/.test(city.iso)) return city.country;
  try {
    const names=countries[language] ??= new Intl.DisplayNames([language], { type:"region", fallback:"none" });
    return names.of(city.iso) ?? city.country;
  } catch { return city.country; }
}

export function namedCity(point: PointFeature, fr: boolean, region = false) {
  return [point.name, region && point.city, country(point,fr ? "fr":"en")].filter(Boolean).join(", ");
}

function byName(atlas: Atlas) {
  let names = indexes.get(atlas);
  if (names) return names;
  names = new Map<string, City[]>();
  for (const city of atlas.points as City[]) {
    for (const alias of new Set((city.names ?? [city.name,city.address]).filter(Boolean).map(key))) {
      const list = names.get(alias);
      if (list) list.push(city);
      else names.set(alias,[city]);
    }
  }
  indexes.set(atlas,names);
  return names;
}

function candidates(atlas: Atlas, request: string) {
  const names = byName(atlas);
  const matches = new Set(names.get(request));
  for (let end=request.lastIndexOf(" "); end>0; end=request.lastIndexOf(" ",end-1)) {
    const found = names.get(request.slice(0,end));
    if (!found) continue;
    const qualifier = request.slice(end+1);
    for (const city of found) {
      const aliases = [city.country,country(city,"fr"),country(city,"en")];
      if (city.city && key(city.city) === qualifier || aliases.some(c => c &&
        (key(c)===qualifier || key(city.city+" "+c)===qualifier))) matches.add(city);
    }
  }
  return Array.from(matches);
}

function point(value:unknown): value is GeoPoint {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) &&
    Math.abs(value[0])<=180 && Math.abs(value[1])<=90;
}
function lines(value:unknown, max:number, minSize:number): value is GeoPoint[][] {
  return Array.isArray(value) && value.length<=max && value.every(line=>Array.isArray(line) &&
    line.length>=minSize && line.length<=8_000 && line.every(point));
}
function label(value:unknown): value is string {
  return typeof value==="string" && value.length<=180 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function atlasFrom(detail:unknown, base:unknown): Atlas | null {
  if (!detail || typeof detail !== "object" || !("places" in detail) || !("borders" in detail) ||
      !Array.isArray(detail.places) || detail.places.length!==7_342 || !lines(detail.borders,512,2)) return null;
  const ids = new Set<number>();
  const points: City[] = [];
  for (const row of detail.places) {
    if (!Array.isArray(row) || row.length!==7) return null;
    const [id,iso,nation,region,names,lon,lat] = row;
    if (!Number.isSafeInteger(id) || ids.has(id) || !label(iso) || !label(nation) || !nation || !label(region) ||
      !Array.isArray(names) || !names.length || names.length>4 || !names.every(n=>label(n)&&n) || !point([lon,lat])) return null;
    ids.add(id);
    points.push({ id:"ne-"+id, iso, name:names[0], names, address:names[0], city:region, country:nation,
      xy:[lon,lat], index:points.length+1, origin:ORIGIN, precision:"approximate" });
  }
  const land=base && typeof base==="object" && "land" in base && lines(base.land,512,4) ? base.land : [];
  return { atlas:true, file:ORIGIN, opened:0, lines:[], points, land, borders:detail.borders };
}

async function asset(name:string): Promise<unknown> {
  const result = await fetch(import.meta.env.BASE_URL+"geography/"+name,
    { credentials:"omit", referrerPolicy:"no-referrer", redirect:"error", mode:"same-origin" });
  return result.ok ? result.json() : null;
}

let index: Promise<Atlas | null> | undefined;
let ready: Atlas | null = null;
export const getCachedCityAtlas = () => ready;
export const getCityAtlas = (): Promise<Atlas | null> => index ??= Promise.all([
  asset("places-and-borders-v5.json"), asset("natural-earth-110m.json").catch(()=>null),
]).then(([detail,base])=>atlasFrom(detail,base)).catch(()=>null).then(result=>{
  ready=result;
  if (!result) index=undefined;
  return result;
});

/** A matching atlas centre is never a street address or a verified route. */
export function resolveCity(place: Place, atlas: Atlas | null, choice?: Choice): Resolution {
  const request=key(place.label);
  if (!atlas || !request) return { status:"unknown", choices:[] };
  const matches=candidates(atlas,request);
  if (!matches.length) return { status:"unknown", choices:[] };
  const selected=choice?.source===atlas && choice.revision===place.revision && choice.label===place.label
    ? matches.find(point=>point.id===choice.pointId) : undefined;
  if (selected) return { status:"approximate", point:selected, choices:[] };
  const only=matches[0]!;
  const unqualified=byName(atlas).get(request)?.includes(only);
  if (matches.length>1 || (unqualified && (!only.city || !only.country))) return { status:"ambiguous", choices:matches };
  return { status:"approximate", point:only, choices:[] };
}

/** Fast client-side prefix + substring city search over the bundled 7,342-city atlas. */
export function searchCities(atlas: Atlas | null, query: string, fr: boolean, limit = 8): string[] {
  const q = key(query);
  if (!atlas || q.length < 2) return [];
  const prefix: string[] = [];
  const sub: string[] = [];
  const seen = new Set<string>();
  for (const city of atlas.points as City[]) {
    const names = city.names ?? [city.name, city.address];
    let hit: 0 | 1 | 2 = 0;
    for (const raw of names) {
      if (!raw) continue;
      const norm = key(raw);
      if (norm.startsWith(q)) { hit = 2; break; }
      if (norm.includes(q)) hit = 1;
    }
    if (!hit) continue;
    const labelText = namedCity(city, fr);
    if (seen.has(labelText)) continue;
    seen.add(labelText);
    if (hit === 2) prefix.push(labelText);
    else sub.push(labelText);
    if (prefix.length >= limit) break;
  }
  return [...prefix, ...sub].slice(0, limit);
}
