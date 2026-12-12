import type { GeoPoint } from "./geojson";

interface XY { x: number; y: number }
/**
 * Local equirectangular view of the supplied layer. X and Y share a scale at
 * the central latitude. Screen distance is never used as a travel estimate.
 */
export function project(positions: GeoPoint[], lines: GeoPoint[][], width: number, height: number) {
  let west = 180, east = -180, south = 90, north = -90;
  function include([lon, lat]: GeoPoint) {
    west = Math.min(west, lon); east = Math.max(east, lon);
    south = Math.min(south, lat); north = Math.max(north, lat);
  }
  positions.forEach(include);
  lines.forEach(line => line.forEach(include));
  const midX = (west + east) / 2;
  const midY = (south + north) / 2;
  const xUnit = Math.max(1e-5, Math.cos(midY * Math.PI / 180));
  const scale = Math.min(Math.max(1, width - 80) / Math.max(1e-5, xUnit * (east - west)),
    Math.max(1, height - 80) / Math.max(1e-5, north - south));
  function toScreen([lon, lat]: GeoPoint): XY {
    return { x: width / 2 + (lon - midX) * xUnit * scale, y: height / 2 + (midY - lat) * scale };
  }
  const path = lines.map(line => line.map((coord, n) => {
    const { x, y } = toScreen(coord);
    return (n ? "L" : "M") + x.toFixed(3) + " " + y.toFixed(3);
  }).join("")).join("");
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
  return { path, points, longitude: axis(midX, xUnit, width, 180, false), latitude: axis(midY, 1, height, 90, true) };
}
