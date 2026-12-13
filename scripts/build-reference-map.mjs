// Offline, reproducible derivative of pinned Natural Earth public-domain releases.
// Usage: node scripts/build-reference-map.mjs places.geojson boundaries.geojson
// See public/geography/SOURCE.txt for exact file links. Never reads user locations.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

function original(file, sha, expected) {
  if (!file) throw Error("Pass the Natural Earth city and boundary files (see public/geography/SOURCE.txt).");
  const bytes = readFileSync(file);
  if (createHash("sha256").update(bytes).digest("hex") !== sha) throw Error("Unexpected Natural Earth source revision.");
  const { features } = JSON.parse(bytes.toString("utf8"));
  if (features.length !== expected) throw Error("Source feature count changed.");
  return features;
}
const cities = original(process.argv[2], "9b8e3de09048ef00dfc70357dbb9fa324493f214b5e0ae4daf1aa79a8d10116b", 7342);
const boundaries = original(process.argv[3], "2faac4f6b34386f3d21b6e018cf151f241f00e5c936d44dd17d7d9bfb147fa48", 390);

function coordinate([x,y]) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x)>180 || Math.abs(y)>90) throw Error("Invalid point.");
  return [Number(x.toFixed(4)), Number(y.toFixed(4))];
}
const places = cities.map(({ properties:p, geometry:g }) => {
  if (g.type !== "Point") throw Error("Expected a city centre.");
  const names = [...new Set([p.NAME, p.NAME_EN, p.NAME_FR, p.NAMEASCII].map(name=>name.trim()))];
  return [p.NE_ID, p.ISO_A2, p.ADM0NAME, p.ADM1NAME ?? "", names, ...coordinate(g.coordinates)];
});
// The lighter reference lines deliberately exclude disputed and indefinite segments.
// No line in this layer represents a journey or a route inferred between points.
const borders = boundaries.filter(feature => feature.properties.FEATURECLA === "International boundary (verify)")
  .flatMap(({ geometry }) => geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates)
  .map(line => line.map(coordinate));
const output = JSON.stringify({ places, borders }) + "\n";
writeFileSync(new URL("../public/geography/places-and-borders-v5.json", import.meta.url), output);
console.log(places.length, "centres,", borders.length, "reference lines,", Buffer.byteLength(output), "bytes.");
