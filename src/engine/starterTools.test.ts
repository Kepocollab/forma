import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/react-lang";
import { formaLibrary } from "@/openui/library";
import { buildStarterTool, type StarterToolId } from "./starterTools";
import { searchCities, type Atlas } from "@/geography/cityAtlas";

const parser = createParser(formaLibrary.toJSONSchema());
const IDS: StarterToolId[] = ["map", "room", "review", "budget", "matrix", "projection"];

describe("starterTools", () => {
  it("generates zero-error OpenUI Lang 1.0 programs for all complete studio tools in EN and FR", () => {
    for (const lang of ["en", "fr"] as const) {
      for (const id of IDS) {
        const tpl = buildStarterTool(id, lang);
        expect(tpl.title.length).toBeGreaterThan(2);
        const parsed = parser.parse(tpl.code);
        expect(parsed.meta.errors, `${id} (${lang}) parse errors`).toEqual([]);
        expect(parsed.root).toBeTruthy();
      }
    }
  });

  it("matches bundled city aliases with prefix priority", () => {
    const mockAtlas: Atlas = {
      atlas: true,
      file: "test",
      opened: 0,
      lines: [],
      land: [],
      points: [
        { id: "1", name: "Lisbon", address: "Lisbonne", country: "Portugal", city: "Lisboa", xy: [-9.14, 38.72], index: 1, origin: "test", precision: "approximate" },
        { id: "2", name: "Paris", address: "Paris", country: "France", city: "Paris", xy: [2.35, 48.86], index: 2, origin: "test", precision: "approximate" },
        { id: "3", name: "New Lisbon", address: "New Lisbon", country: "United States", city: "Wisconsin", xy: [-90.16, 43.88], index: 3, origin: "test", precision: "approximate" },
      ],
    };
    const hits = searchCities(mockAtlas, "lisb", false, 8);
    expect(hits[0]).toContain("Lisbon");
    expect(hits.some((h) => h.includes("New Lisbon"))).toBe(true);
    expect(searchCities(mockAtlas, "x", false, 8)).toEqual([]);
  });
});
