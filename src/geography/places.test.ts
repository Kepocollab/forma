import { describe, expect, it } from "vitest";
import { placeProgramFromPrompt } from "./program";
import { addPlace, deletePlace, editPlace, movePlace, readPlaces, resolvePlace } from "./places";
import { readGeoJSON } from "./geojson";
import { project } from "./projection";

const point = (name: string, coordinates: number[], precision = "exact", city = "") => ({
  type: "Feature", properties: { name, precision, city }, geometry: { type: "Point", coordinates },
});
function source(features: unknown[], extra = {}) {
  return readGeoJSON(JSON.stringify({ type: "FeatureCollection", features, ...extra }), "test.geojson", 1000);
}
const alpha = point("Alpha", [1, 44]);
const beta = point("Beta", [2, 45]);
const location = { id: "p1", label: "Alpha", revision: 0 };

describe("local place routing", () => {
  it.each([
    ["Situe Alpha et Beta sur une carte", "fr", ["Alpha", "Beta"]],
    ["Show Lyon and Grenoble on a map.", "en", ["Lyon", "Grenoble"]],
    ["Map Lisbon, Porto and Valencia", "en", ["Lisbon", "Porto", "Valencia"]],
    ["Create a map of London", "en", ["London"]],
    ["Affiche une carte des Pyrénées", "fr", ["Pyrénées"]],
    ["Où se trouvent Paris et Marseille ?", "fr", ["Paris", "Marseille"]],
    ["Place 14 rue des Lilas, Lyon sur une carte", "fr", ["14 rue des Lilas, Lyon"]],
    ["Situe Victoria, Seychelles sur une carte", "fr", ["Victoria, Seychelles"]],
    ["Map Paris, France and London, United Kingdom", "en", ["Paris, France", "London, United Kingdom"]],
    ["Map Paris, France; London, United Kingdom", "en", ["Paris, France", "London, United Kingdom"]],
    ['Place "12 With a View Lane, Bristol" and "12 Blue Lane, London" on a map.', "en",
      ["12 With a View Lane, Bristol", "12 Blue Lane, London"]],
  ] as const)("extracts labels only: %s", (text, lang, names) => {
    const program = placeProgramFromPrompt(text);
    expect(program?.code).toContain('PlaceBoard(' + JSON.stringify(names) + ', "' + lang + '", $locations)');
  });

  it.each(["Compare Lisbon vs Tokyo", "Une carte mentale", "Carte bancaire", "Build a roadmap", "map my spending", "Map out my week"])(
    "does not repurpose %s", prompt => expect(placeProgramFromPrompt(prompt)).toBeNull(),
  );
  it("leaves questions about the interface outside geography", () => {
    expect(placeProgramFromPrompt("Où est le bouton Modifier ?")).toBeNull();
    expect(placeProgramFromPrompt("Where is the settings menu?")).toBeNull();
    expect(placeProgramFromPrompt("Where is Bristol?")?.id).toBe("place-board");
  });
  it("preserves a reported time and incomplete address as unresolved text", () => {
    const code = placeProgramFromPrompt("Situe mes visites à Lyon. Celle de 16 h est rue Victor-Hugo.")?.code;
    expect(code).toContain("16 h");
    expect(code).toContain("rue Victor-Hugo");
    expect(code).toContain("Lyon");
    expect(code).not.toContain("Point(");
  });
});

describe("file-only geography", () => {
  it("keeps coordinates out of the OpenUI form model even for forged state", () => {
    const injected = { ...location, coordinates: [44, 1], verified: true, source: "AI" };
    const state = readPlaces(["Alpha"], JSON.stringify({ rows: [injected], selected: "p1", next: 2 }));
    expect(state.rows).toEqual([location]);
    expect(resolvePlace(location, null).status).toBe("unknown");
    expect(resolvePlace(location, source([alpha])).status).toBe("exact");
  });

  it("invalidates previous results on an address correction and preserves the stable ID", () => {
    const state = editPlace(readPlaces(["Alpha"], ""), "p1", "Gamma");
    expect(state.rows[0]).toEqual({ id: "p1", label: "Gamma", revision: 1 });
    expect(resolvePlace(state.rows[0]!, source([alpha])).status).toBe("unknown");
    expect(readPlaces(["Alpha"], JSON.stringify(state))).toEqual(state);
  });

  it("retains identities and revisions when a visit moves and does not reuse removed IDs", () => {
    const start = readPlaces(["Alpha", "Beta"], "");
    const moved = movePlace(start, "p1", 1);
    expect(moved.rows).toEqual([start.rows[1], start.rows[0]]);
    expect(moved.selected).toBe("p1");
    expect(readPlaces([], JSON.stringify(moved))).toEqual(moved);
    expect(addPlace(deletePlace(moved, "p1"), "Gamma").selected).toBe("p3");
    expect(movePlace(start, "p1", 8)).toBe(start);
  });

  it("binds a manually chosen homonym to that file and that revision only", () => {
    const other = point("Alpha", [2, 45], "exact", "A");
    const layer = source([alpha, other]);
    const choice = { source: layer, pointId: "#1", label: location.label, revision: 0 };
    expect(resolvePlace(location, layer, choice).point?.xy).toEqual([1, 44]);
    expect(resolvePlace({ ...location, revision: 1 }, layer, choice).status).toBe("ambiguous");
    expect(resolvePlace(location, source([alpha, other]), choice).status).toBe("ambiguous");
  });

  it("never turns a coarse, homonymous or street-level result into a pin", () => {
    expect(resolvePlace(location, source([point("Alpha", [1, 2], "city")])).status).toBe("approximate");
    const ambiguous = source([point("Alpha", [1, 2], "exact", "A"), point("Alpha", [2, 3], "exact", "B")]);
    expect(resolvePlace(location, ambiguous).status).toBe("ambiguous");
    expect(resolvePlace({ ...location, label: "Alpha, A" }, ambiguous).status).toBe("exact");
    expect(resolvePlace({ ...location, label: "Alpha, C" }, ambiguous).status).toBe("unknown");
    const street = { ...location, label: "Rue des Tests" };
    expect(resolvePlace(street, source([point(street.label, [1, 2])])).status).not.toBe("exact");
    const atFour = { ...location, label: "16 h · rue des Tests, Lyon" };
    expect(resolvePlace(atFour, source([point(atFour.label, [1, 2])])).status).toBe("approximate");
    const numbered = { ...location, label: "12 rue des Tests, Lyon" };
    expect(resolvePlace(numbered, source([point(numbered.label, [1, 2])])).status).toBe("exact");
  });

  it("rejects malformed or out-of-coverage geometry, even when both axes are numerically valid", () => {
    expect(() => source([point("A", [1, 112])])).toThrow();
    expect(() => source([{ ...alpha, properties: { ...alpha.properties, latitude: 1, longitude: 44 } }])).toThrow();
    expect(() => source([point("A", [44, 1])], { bbox: [0, 40, 4, 49] })).toThrow();
    expect(() => source([alpha], { crs: { properties: { name: "EPSG:3005" } } })).toThrow();
    expect(() => source([alpha], { bbox: [4, 40, 3, 43] })).toThrow();
    expect(() => source([alpha, { ...beta, geometry: null }])).toThrow();
    expect(() => readGeoJSON("{}", "empty.geojson", 0)).toThrow();
  });

  it("preserves original vector geometry; selection does not imply a route", () => {
    const s = source([alpha, beta, { type: "Feature", properties: {}, geometry: {
      type: "LineString", coordinates: [[1, 44], [1.5, 44.5], [2, 45]],
    } }]);
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toHaveLength(3);
    const map = project(s.points.map(p => p.xy), s.lines, 500, 300);
    expect(map.points[0]!.x).toBeLessThan(map.points[1]!.x);
    expect(map.points[0]!.y).toBeGreaterThan(map.points[1]!.y);
    expect(map.path.match(/M/g)).toHaveLength(1);
    expect(project([[0, 0]], [], 300, 240).path).toBe("");
  });
});
