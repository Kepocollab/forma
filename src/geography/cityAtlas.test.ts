import { describe, expect, it } from "vitest";
import { resolveCity, type Atlas } from "./cityAtlas";

describe("confidence of the reduced public atlas", () => {
  const name = { id: "p1", label: "Victoria", revision: 0 };
  const centre = {
    id: "ne-victoria", index: 1, name: "Victoria", address: "Victoria", city: "", country: "Seychelles",
    origin: "Natural Earth", precision: "approximate" as const, xy: [55.45, -4.6166] as [number, number],
  };
  const atlas: Atlas = { atlas: true, file: "Natural Earth", opened: 0, lines: [], land: [], points: [centre] };

  it("does not mistake the only candidate in a reduced atlas for an unambiguous city", () => {
    expect(resolveCity(name, atlas)).toEqual({ status: "ambiguous", choices: [centre] });
    expect(resolveCity({ ...name, label: "Victoria, Seychelles" }, atlas)).toEqual({
      status: "approximate", point: centre, choices: [],
    });
    expect(resolveCity({ ...name, label: "Victoria, Canada" }, atlas)).toEqual({ status: "unknown", choices: [] });
    expect(resolveCity(name, atlas, { source: atlas, pointId: centre.id, label: name.label, revision: 0 }).point).toBe(centre);
    expect(resolveCity({ ...name, revision: 1 }, atlas, { source: atlas, pointId: centre.id, label: name.label, revision: 0 }).point).toBeUndefined();
  });
});
