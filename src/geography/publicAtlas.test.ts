import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { getCityAtlas, resolveCity } from "./cityAtlas";

const request = vi.fn(async (input: string, init?: RequestInit) => {
  if (!/^\/?geography\/[\w.-]+\.json$/.test(input) || init?.credentials !== "omit") throw Error("Not a bundled public atlas");
  return new Response(readFileSync("public/" + input.replace(/^\//,""), "utf8"), {
    headers: { "Content-Type": "application/json" },
  });
});
vi.stubGlobal("fetch", request);
const atlas = await getCityAtlas();
vi.unstubAllGlobals();
const resolve = (label: string) => resolveCity({ id:"p9", revision:0, label }, atlas);

describe("the actual atlas shipped with Forma", () => {
  it("does not geocode people's private queries over the network", async () => {
    expect(atlas?.points.length).toBeGreaterThan(7_000);
    expect(atlas?.points.length).toBe(new Set(atlas?.points.map(p => p.id)).size);
    expect((await getCityAtlas())).toBe(atlas);
    expect(request.mock.calls.length).toBeLessThanOrEqual(2);
    expect(request.mock.calls.every(([, init]) => init?.referrerPolicy === "no-referrer")).toBe(true);
  });
  it("places Lyon at the atlas centre, not a fabricated street address", () => {
    const lyon = resolve("Lyon");
    expect(lyon.status).toBe("approximate");
    expect(lyon.point?.country).toBe("France");
    expect(lyon.point?.xy[0]).toBeCloseTo(4.828085, 3);
    expect(lyon.point?.xy[1]).toBeCloseTo(45.771954, 3);
    expect(lyon.point?.origin).toContain("5.1.2");
  });
  it("distinguishes Brest in France from Brest in Belarus and never assumes one", () => {
    const brest = resolve("Brest");
    expect(brest.status).toBe("ambiguous");
    expect(brest.point).toBeUndefined();
    expect(brest.choices.map(item=>item.country).sort()).toEqual(["Belarus","France"]);
    expect(resolve("Brest, France").point?.xy[0]).toBeCloseTo(-4.495008, 3);
    expect(resolve("Brest, Biélorussie").point?.xy[0]).toBeCloseTo(23.69999, 3);
    expect(resolve("Brest, Belarus").point?.xy[0]).toBeCloseTo(23.69999, 3);
  });
  it.each(["Rue de Lyon", "Brest, Espagne", "Lyon, Texas", "Lyon 16 h", "Verne des Sables", "Porto à vélo", "✈"])(
    "leaves %s unplaced instead of making a plausible guess", label=>{
      expect(resolve(label)).toEqual({status:"unknown",choices:[]});
    });
  it("uses multilingual names attached to the right record, not global spelling substitutions", () => {
    expect(resolve("Londres").point?.country).toBe("United Kingdom");
    expect(resolve("London").status).toBe("ambiguous");
    expect(resolve("London, Canada").point?.city).toBe("Ontario");
    expect(resolve("London, United Kingdom").point?.country).toBe("United Kingdom");
    expect(resolve("Lisbonne, Portugal").point?.country).toBe("Portugal");
    expect(resolve("Valencia").status).toBe("ambiguous");
    expect(resolve("Valencia, Espagne").point?.country).toBe("Spain");
    expect(resolve("Zürich, Suisse").point?.country).toBe("Switzerland");
  });
});
