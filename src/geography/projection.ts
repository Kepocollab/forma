import type { GeoPoint } from "./geojson";

interface XY { x: number; y: number }
/**
 * Local equirectangular view of the supplied layer. X and Y share a scale at
 * the central latitude. Screen distance is never used as a travel estimate.
 */
export function project(positions: GeoPoint[], lines: GeoPoint[][], width: number, height: number, land?: GeoPoint[][], padding = 80, borders?: GeoPoint[][]) {
  let west = 180, east = -180, south = 90, north = -90;
  function include([lon, lat]: GeoPoint) {
    west = Math.min(west, lon); east = Math.max(east, lon);
    south = Math.min(south, lat); north = Math.max(north, lat);
  }
  positions.forEach(include);
  lines.forEach(line => line.forEach(include));
  if (land?.length) { west = Math.max(-180, west - 3); east = Math.min(180, east + 3); south = Math.max(-85, south - 3); north = Math.min(85, north + 3); }
  const midX = (west + east) / 2;
  const midY = (south + north) / 2;
  const xUnit = Math.max(1e-5, Math.cos(midY * Math.PI / 180));
  const scale = Math.min(Math.max(1, width - padding) / Math.max(1e-5, xUnit * (east - west)),
    Math.max(1, height - padding) / Math.max(1e-5, north - south));
  function toScreen([lon, lat]: GeoPoint): XY {
    return { x: width / 2 + (lon - midX) * xUnit * scale, y: height / 2 + (midY - lat) * scale };
  }
  const path = lines.map(line => line.map((coord, n) => {
    const { x, y } = toScreen(coord);
    return (n ? "L" : "M") + x.toFixed(3) + " " + y.toFixed(3);
  }).join("")).join("");
  const backdrop = land?.flatMap(ring => {
    const visible = ring.some(([x,y]) => x >= west - 25 && x <= east + 25 && y >= south - 25 && y <= north + 25);
    if (!visible) return [];
    return ring.map((point,n) => {
      const p = toScreen(point);
      return (n ? "L" : "M") + p.x.toFixed(2) + " " + p.y.toFixed(2);
    }).join("") + "Z";
  }).join("");
  const references = borders?.flatMap(line=>{
    const parts:string[]=[];
    let drawing=false;
    for (let i=1; i<line.length; i++) {
      const a=toScreen(line[i-1]!), b=toScreen(line[i]!);
      if (Math.max(a.x,b.x)<0 || Math.max(a.y,b.y)<0 || Math.min(a.x,b.x)>width || Math.min(a.y,b.y)>height) {
        drawing=false;
        continue;
      }
      if (!drawing) parts.push("M"+a.x.toFixed(2)+" "+a.y.toFixed(2));
      parts.push("L"+b.x.toFixed(2)+" "+b.y.toFixed(2));
      drawing=true;
    }
    return parts;
  }).join("");
  const points = positions.map(toScreen);
  const axis = (center: number, unit: number, length: number, max: number, inverted: boolean) => {
    const separation = 120 / (scale * unit);
    const base = 10 ** Math.floor(Math.log10(separation));
    const delta = ([1, 2, 5, 10].find(d => d * base >= separation) ?? 10) * base;
    const start = center - length / (2 * scale * unit);
    const end = center + length / (2 * scale * unit);
    const ticks = [];
    for (let n = Math.ceil(start / delta); n <= Math.floor(end / delta); n++) {
      const degrees = n * delta;
      const at = length / 2 + (inverted ? -1 : 1) * (degrees - center) * scale * unit;
      if (Math.abs(degrees) <= max && at > 32 && at < length - 32) {
        ticks.push({ at, text: Number(degrees.toFixed(Math.max(0, -Math.floor(Math.log10(delta))))) + "°" });
      }
    }
    return ticks;
  };
  return { path, ...(references ? { references } : {}), ...(backdrop ? { backdrop } : {}), points, longitude: axis(midX, xUnit, width, 180, false), latitude: axis(midY, 1, height, 90, true) };
}
