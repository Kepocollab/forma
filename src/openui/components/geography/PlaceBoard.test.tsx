import { createStore } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { placeProgramFromPrompt } from "@/geography/program";
import { readGeoJSON } from "@/geography/geojson";
import { readPlaces } from "@/geography/places";
import { formaLibrary } from "@/openui/library";
import { FormaHostContext } from "@/openui/hostContext";
import { PlaceMap } from "./PlaceMap";

const code = placeProgramFromPrompt("Situe Alpha et Beta sur une carte")!.code;

describe("PlaceBoard in the real renderer", () => {
  it("parses standalone, supplies no unverified pins and keeps the file picker inside the tool", () => {
    const { meta, stateDeclarations } = parseFormaProgram(code);
    expect(meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(stateDeclarations.$locations).toBe("");
    const html = renderToStaticMarkup(<Renderer response={code} library={formaLibrary} />);
    expect(html).toContain('data-testid="place-board"');
    expect(html).toContain('data-testid="place-source"');
    expect(html).toContain("Temps de trajet inconnu");
    expect(html).toContain("Beta");
    expect(html).not.toContain('data-testid="place-map"');
  });
  it("distinguishes a time from the missing street number", () => {
    const visit = placeProgramFromPrompt("Situe mes visites à Lyon. Celle de 16 h est rue Victor-Hugo.")!;
    const html = renderToStaticMarkup(<Renderer response={visit.code} library={formaLibrary} />);
    expect(html).toContain("16 h");
    expect(html).toContain("Quel numéro dans cette rue");
    expect(html).not.toContain('data-testid="place-pin"');
  });
  it("hydrates edited searches without pins or source claims from the OpenUI store", () => {
    const state = readPlaces(["Gamma"], "");
    const initialState = { $locations: JSON.stringify({ ...state, source: "made-up", coordinates: [23, 18] }) };
    // Renderer populates the store in useEffect; static rendering cannot execute that step.
    const store = createStore();
    store.initialize(parseFormaProgram(code).stateDeclarations, initialState);
    const recovered = readPlaces(["Alpha", "Beta"], store.get("$locations"));
    expect(recovered).toEqual(state);
    expect(recovered.rows[0]?.label).toBe("Gamma");
    expect(JSON.stringify(recovered)).not.toContain("made-up");
  });
  it("does not offer an edit or upload in a locked surface", () => {
    const host = { workspaceId: "locked", run: null, progress: null, stop() {}, regenerate() {}, readOnly: true };
    const html = renderToStaticMarkup(<FormaHostContext.Provider value={host}>
      <Renderer response={code} library={formaLibrary} />
    </FormaHostContext.Provider>);
    expect(html).toContain("Alpha");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("Retirer ce lieu");
  });
  it("draws only local geometry with controls and named buttons and no network resources", () => {
    const geo = readGeoJSON(JSON.stringify({ type: "FeatureCollection", features: [
      { type: "Feature", properties: { name: "Alpha", precision: "exact" }, geometry: { type: "Point", coordinates: [1, 45] } },
      { type: "Feature", properties: { name: "Beta", precision: "exact" }, geometry: { type: "Point", coordinates: [2, 46] } },
    ] }), "sample.geojson", 0);
    const pins = geo.points.map((point, i) => ({ index: i + 1, id: "p" + i, label: point.name, point }));
    const html = renderToStaticMarkup(<PlaceMap source={geo} pins={pins} selected="p1" select={() => {}} fr={false} />);
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain("File layer");
    const atlas = { ...geo, atlas: true, land: [] };
    const city = renderToStaticMarkup(<PlaceMap source={atlas} pins={pins} selected="p1" select={() => {}} fr={true} />);
    expect(city).toContain("Carte des villes");
    expect(city).toContain("Natural Earth");
    expect(city).not.toContain("Couche du fichier");
    expect(html.match(/data-testid="place-pin"/g)).toHaveLength(2);
    expect(html.match(/data-testid="place-label"/g)).toHaveLength(2);
    expect(html).toMatch(/data-testid="place-label"[^>]*>Alpha<\/span>/);
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toMatch(/<(?:image|img|iframe|a)\b/);
  });
});
