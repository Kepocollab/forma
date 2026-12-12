import type { GeoPoint, GeoSource, PointFeature } from "./geojson";
import type { Choice, Place, Resolution } from "./places";

export interface Atlas extends GeoSource { atlas: true; land: GeoPoint[][] }
type AtlasRow = [name: string, ascii: string, country: string, region: string, lon: number, lat: number];
const ORIGIN = "Natural Earth 1:110m · v5.1.2";
const key = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[\s,]+/g," ").trim();
const localNames: Record<string, string> = { london:"Londres", lisbon:"Lisbonne", brussels:"Bruxelles", geneva:"Genève",
  zurich:"Zurich", barcelona:"Barcelone", valencia:"Valence", vienna:"Vienne", seville:"Séville", beijing:"Pékin",
  naples:"Naples", florence:"Florence", copenhagen:"Copenhague", stockholm:"Stockholm" };
const distinctText = (values: string[]) => [...new Set(values.filter(Boolean))];

let index: Promise<Atlas | null> | undefined;
export const getCityAtlas = (): Promise<Atlas | null> => index ??= fetch(import.meta.env.BASE_URL + "geography/natural-earth-110m.json").then(async (response): Promise<Atlas | null> => {
  if (!response.ok) return null;
  const { land, places } = await response.json() as { places: AtlasRow[]; land: GeoPoint[][] };
  if (!Array.isArray(places) || !Array.isArray(land) || places.length > 500) return null;
  const points = places.map(([name, ascii, country, region, lng, lat], index): PointFeature => ({
    id: 'ne-' + index, name, address: ascii, city: region, country, index: index + 1,
    xy: [lng, lat], origin: ORIGIN, precision: "approximate",
  }));
  return { atlas: true, file: ORIGIN, opened: 0, lines: [], land, points };
}).catch(() => null);

/** City centroids, never address or routing estimates. Missing and ambiguous names remain unknown. */
export function resolveCity(place: Place, atlas: Atlas | null, choice?: Choice): Resolution {
  const request = key(place.label);
  if (!atlas || !request) return { status: "unknown", choices: [] };
  const matches = atlas.points.filter(p => distinctText([p.name, p.address, localNames[key(p.name)] ?? ""]).some(alias =>
    [alias, alias + " " + p.country, alias + " " + p.city, alias + " " + p.city + " " + p.country].some(s => key(s) === request)));
  if (!matches.length) return { status: "unknown", choices: [] };
  const selected = choice?.source === atlas && choice.revision === place.revision && choice.label === place.label
    ? matches.find(point => point.id === choice.pointId) : undefined;
  if (selected) return { status: "approximate", point: selected, choices: [] };
  if (matches.length > 1) return { status: "ambiguous", choices: matches };
  return { status: "approximate", point: matches[0], choices: [] };
}
