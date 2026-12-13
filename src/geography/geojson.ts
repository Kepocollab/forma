/** The one geometry input is a user-selected file. Program arguments cannot create a GeoSource. */
export type GeoPoint = [number, number];
type Extent = [number, number, number, number];
export interface PointFeature {
  id: string;
  index: number;
  name: string;
  address: string;
  city: string;
  country: string;
  origin: string;
  xy: GeoPoint;
  precision: "point" | "approximate" | "unspecified";
}
export interface GeoSource {
  file: string;
  opened: number;
  lines: GeoPoint[][];
  points: PointFeature[];
}
export const MAX_FILE_BYTES = 1_000_000;
const LIMIT_POINTS = 512;
const LIMIT_VERTICES = 20_000;

function valid(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid or unsupported GeoJSON.");
}
function object(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && !!v && !Array.isArray(v);
}
function text(value: unknown): string {
  return typeof value === "string" && value.trim().length <= 180 ? value.trim() : "";
}

function coord(raw: unknown, bounds: Extent[]): GeoPoint {
  valid(Array.isArray(raw) && (raw.length === 2 || raw.length === 3) && raw.every(Number.isFinite));
  const [lon, lat] = raw as GeoPoint;
  valid(Math.abs(lon) <= 180 && Math.abs(lat) <= 90);
  valid(bounds.every(([west, south, east, north]) => lon >= west && lon <= east && lat >= south && lat <= north));
  return [lon, lat];
}
function checkBounds(data: Record<string, unknown>, parents: Extent[]): Extent[] {
  valid(!("crs" in data));
  if (!("bbox" in data)) return parents;
  const { bbox } = data;
  valid(Array.isArray(bbox) && bbox.length === 4);
  const [west, south] = coord(bbox.slice(0, 2), parents);
  const [east, north] = coord(bbox.slice(2), parents);
  valid(west <= east && south <= north);
  return [...parents, [west, south, east, north]];
}

function readPoint(feature: Record<string, unknown>, index: number, xy: GeoPoint): PointFeature {
  const p = feature.properties;
  valid(object(p));
  // When redundant axes are present, never silently prefer one contradictory pair.
  if ("latitude" in p) valid(p.latitude === xy[1]);
  if ("longitude" in p) valid(p.longitude === xy[0]);
  const address = text(p.address);
  const name = text(p.name) || text(p.label) || address;
  valid(name);
  const city = text(p.city);
  const country = text(p.country);
  valid([address || name, city, country].filter(Boolean).join(", ").length <= 256);
  const precision = text(p.precision).toLowerCase();
  const id = typeof feature.id === "number" && Number.isFinite(feature.id) ? String(feature.id) : text(feature.id);
  return {
    name, address, city, country, origin: text(p.source),
    index, id: id || "#" + index, xy,
    precision: !precision ? "unspecified" : ["exact", "entrance", "address", "building", "point"].includes(precision)
      ? "point" : "approximate",
  };
}

/** A local vector layer. Reject the entire layer if coordinates or declared coverage disagree. */
export function readGeoJSON(raw: string, file: string, opened: number): GeoSource {
  valid(raw.length <= MAX_FILE_BYTES && file.trim().length > 0 && Number.isFinite(opened));
  const root: unknown = JSON.parse(raw.replace(/^\uFEFF/, ""));
  valid(object(root) && root.type === "FeatureCollection");
  const features = root.features;
  valid(Array.isArray(features) && features.length > 0 && features.length <= 1_024);
  const rootBounds = checkBounds(root, []);
  const points: PointFeature[] = [];
  const lines: GeoPoint[][] = [];
  let vertices = 0;
  let west = 180, east = -180;
  const checked = (v: unknown, bounds: Extent[]) => {
    valid(++vertices <= LIMIT_VERTICES);
    const xy = coord(v, bounds);
    west = Math.min(west, xy[0]); east = Math.max(east, xy[0]);
    valid(east - west <= 180); // Explicitly refuse anti-meridian layers rather than drawing across the world.
    return xy;
  };
  features.forEach((v: unknown, i: number) => {
    valid(object(v) && v.type === "Feature" && object(v.geometry));
    const geometry = v.geometry;
    const coordinates = geometry.coordinates;
    const limits = checkBounds(geometry, checkBounds(v, rootBounds));
    const line = (values: unknown, ring: boolean) => {
      valid(Array.isArray(values) && values.length >= (ring ? 4 : 2));
      const result = values.map(item => checked(item, limits));
      if (ring) valid(result[0]![0] === result.at(-1)![0] && result[0]![1] === result.at(-1)![1]);
      lines.push(result);
    };
    const many = (group: unknown, ring: boolean) => {
      valid(Array.isArray(group) && group.length > 0);
      group.forEach(row => line(row, ring));
    };
    switch (geometry.type) {
      case "Point":
        valid(points.length < LIMIT_POINTS);
        points.push(readPoint(v, i + 1, checked(coordinates, limits)));
        break;
      case "LineString": line(coordinates, false); break;
      case "MultiLineString": many(coordinates, false); break;
      case "Polygon": many(coordinates, true); break;
      case "MultiPolygon":
        valid(Array.isArray(coordinates) && coordinates.length > 0);
        coordinates.forEach(row => many(row, true));
        break;
      default: valid(false);
    }
  });
  valid(points.length > 0 && new Set(points.map(p => p.id)).size === points.length);
  return { file, opened, points, lines };
}
