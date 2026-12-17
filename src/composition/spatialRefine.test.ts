import { describe, expect, it } from "vitest";
import { mergeStatements } from "@openuidev/react-lang";
import { spatialRefine } from "./spatialRefine";
import { applyInstantRefine } from "@/engine/patchClient";
import { PATCH_MODE_ADDENDUM, guardDestructivePatch, validateOpenUiProgram } from "@/engine/liveRepair";
import { collisions, readLayout } from "@/openui/components/instruments/spatialModel";
import { doorSwingBox, boxesOverlap } from "@/openui/components/instruments/spatialPlacement";

const baseItems = [
  { id: "desk", label: "Bureau", w: 1.6, h: 0.8, kind: "object" },
  { id: "sofa", label: "Canapé", w: 2.2, h: 0.9, kind: "object" },
  { id: "bed", label: "Lit", w: 2.0, h: 1.4, kind: "object" },
  { id: "table", label: "Table", w: 1.2, h: 0.8, kind: "object" },
  { id: "chair", label: "Chaise", w: 0.5, h: 0.5, kind: "object" },
  { id: "window", label: "Fenêtre", w: 1.4, h: 0.2, kind: "fixture" },
  { id: "door", label: "Entrée", w: null, h: null, kind: "door-north" },
];

const initialState = {
  pieces: {
    desk: { x: 1.5, y: 1.5, w: 1.6, h: 0.8, placed: true },
    sofa: { x: 4.5, y: 2.5, w: 2.2, h: 0.9, placed: true },
    bed: { x: 4.5, y: 4.2, w: 2.0, h: 1.4, placed: true },
    table: { x: 2.0, y: 3.5, w: 1.2, h: 0.8, placed: true },
    chair: { x: 2.0, y: 2.4, w: 0.5, h: 0.5, placed: true },
    window: { x: 5.9, y: 2.5, w: 1.4, h: 0.2, rot: 90, placed: true },
  },
  selected: "desk",
};

const roomCode = (
  items = baseItems,
  layout: Record<string, unknown> = initialState,
  lang: "fr" | "en" = "fr",
) => [
  `$layout = ${JSON.stringify(JSON.stringify(layout))}`,
  "root = Surface([room])",
  `room = SpatialBoard("Atelier", 6, 5, ${JSON.stringify(items)}, $layout, "${lang}")`,
].join("\n");

describe("spatialRefine red-team FR/EN intent parser & geometry", () => {
  it("1. moves bureau near a placed fenêtre without overlapping window or other placed items", () => {
    const code = roomCode();
    const res = spatialRefine(code, "déplace le bureau près de la fenêtre", { $layout: JSON.stringify(initialState) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const next = readLayout(String(res.changes.$layout));
    expect(next.pieces.desk?.placed).toBe(true);
    expect(next.pieces.desk?.x).toBeGreaterThan(3.5);
    expect(collisions(next.pieces)).toEqual([]);
    expect(next.pieces.window).toEqual(initialState.pieces.window);
  });

  it("2. aligns sofa flush against north wall (y = h/2) and clears door swing & placed neighbors", () => {
    const code = roomCode();
    const res = spatialRefine(code, "mets le canapé contre le mur nord", { $layout: JSON.stringify(initialState) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const next = readLayout(String(res.changes.$layout));
    expect(next.pieces.sofa?.y).toBeCloseTo(0.45, 2);
    expect(next.pieces.sofa?.placed).toBe(true);
    expect(collisions(next.pieces)).toEqual([]);
    const doorBox = doorSwingBox("door-north", 6, 5)!;
    const sx = next.pieces.sofa!.x;
    expect(boxesOverlap({ minX: sx - 1.1, maxX: sx + 1.1, minY: 0, maxY: 0.9 }, doorBox)).toBe(false);
  });

  it("3. centers the table collision-free while preserving untouched pieces", () => {
    const clean = {
      pieces: { ...initialState.pieces, sofa: { x: 4.8, y: 1.0, w: 2.2, h: 0.9, placed: true } },
      selected: "table",
    };
    const res = spatialRefine(roomCode(baseItems, clean), "centre la table", { $layout: JSON.stringify(clean) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const next = readLayout(String(res.changes.$layout));
    expect(next.pieces.table).toMatchObject({ x: 3, y: 2.5, placed: true });
    expect(next.pieces.bed).toEqual(clean.pieces.bed);
  });

  it("4. swaps two placed objects cleanly while respecting bounds", () => {
    const res = spatialRefine(roomCode(), "échange le lit et le bureau", { $layout: JSON.stringify(initialState) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const next = readLayout(String(res.changes.$layout));
    expect(next.pieces.bed).toMatchObject({ x: 1.5, y: 1.5, placed: true });
    expect(next.pieces.desk).toMatchObject({ x: 4.5, y: 4.2, placed: true });
    expect(next.pieces.chair).toEqual(initialState.pieces.chair);
  });

  it("5. shifts by exact metric delta (m and cm) clamped inside walls", () => {
    const resM = spatialRefine(roomCode(), "décale la chaise de 1m à droite", { $layout: JSON.stringify(initialState) });
    expect(resM?.kind).toBe("state");
    if (resM?.kind === "state") {
      expect(readLayout(String(resM.changes.$layout)).pieces.chair?.x).toBeCloseTo(3.0, 2);
    }
    const resCm = spatialRefine(roomCode(), "nudge chair 50 cm left", { $layout: JSON.stringify(initialState) });
    expect(resCm?.kind).toBe("state");
    if (resCm?.kind === "state") {
      expect(readLayout(String(resCm.changes.$layout)).pieces.chair?.x).toBeCloseTo(1.5, 2);
    }
  });

  it("6. rotates by degrees modulo 360 and rejects rotations exceeding room bounds", () => {
    const res = spatialRefine(roomCode(), "pivote le lit de 90°", { $layout: JSON.stringify(initialState) });
    expect(res?.kind).toBe("state");
    if (res?.kind === "state") {
      const rotated = readLayout(String(res.changes.$layout)).pieces.bed;
      expect(rotated?.rot).toBe(90);
      expect(rotated?.w).toBe(2.0);
      expect(rotated?.h).toBe(1.4);
    }
    const narrowItems = [{ id: "long", label: "Long Bench", w: 3.5, h: 0.6, kind: "object" }];
    const narrowCode = [
      '$layout = "{}"',
      "root = Surface([room])",
      `room = SpatialBoard("Hall", 4, 2.5, ${JSON.stringify(narrowItems)}, $layout, "en")`,
    ].join("\n");
    const err = spatialRefine(narrowCode, "rotate long bench 90 deg");
    expect(err?.kind).toBe("error");
  });

  it("7. supports English walls, corners, coordinates, and door clearance", () => {
    const enItems = [
      { id: "desk", label: "Desk", w: 1.4, h: 0.8, kind: "object" },
      { id: "sofa", label: "Sofa", w: 2.0, h: 0.9, kind: "object" },
      { id: "door", label: "Entrance", w: null, h: null, kind: "door-east" },
    ];
    const code = roomCode(enItems, { pieces: {} }, "en");
    const wall = spatialRefine(code, "place sofa against the south wall");
    expect(wall?.kind).toBe("state");
    if (wall?.kind === "state") {
      const next = readLayout(String(wall.changes.$layout));
      expect(next.pieces.sofa?.y).toBeCloseTo(5 - 0.45, 2);
    }
    const corner = spatialRefine(code, "put desk in top-right corner");
    expect(corner?.kind).toBe("state");
    if (corner?.kind === "state") {
      const next = readLayout(String(corner.changes.$layout)).pieces.desk!;
      expect(next.x).toBeGreaterThan(4.5);
      expect(next.y).toBeLessThan(1.5);
    }
  });

  it("8. moves near door anchor while never invading doorSwingBox", () => {
    const res = spatialRefine(roomCode(), "place la chaise près de la porte", { $layout: JSON.stringify(initialState) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const chair = readLayout(String(res.changes.$layout)).pieces.chair!;
    const box = doorSwingBox("door-north", 6, 5)!;
    expect(boxesOverlap({ minX: chair.x - 0.25, maxX: chair.x + 0.25, minY: chair.y - 0.25, maxY: chair.y + 0.25 }, box)).toBe(false);
  });

  it("9. preserves rigid sibling group offsets and custom added items", () => {
    const groupedState = {
      pieces: {
        ...initialState.pieces,
        bed: { x: 4.0, y: 2.0, w: 2.0, h: 1.4, placed: true, group: "bed" },
        chair: { x: 2.7, y: 2.0, w: 0.5, h: 0.5, placed: true, group: "bed" },
        c1: { x: 1.0, y: 4.5, w: 0.6, h: 0.6, placed: true, name: "Plante" },
      },
    };
    const code = roomCode(baseItems, groupedState);
    const res = spatialRefine(code, "décale le lit de 0.5m vers le bas", { $layout: JSON.stringify(groupedState) });
    expect(res?.kind).toBe("state");
    if (res?.kind !== "state") return;
    const next = readLayout(String(res.changes.$layout));
    expect(next.pieces.bed?.y).toBeCloseTo(2.5, 2);
    expect(next.pieces.chair?.y).toBeCloseTo(2.5, 2);
    expect(next.pieces.c1).toMatchObject({ x: 1.0, y: 4.5, name: "Plante" });
  });

  it("10. fails loudly & safely on ambiguous targets, missing/unplaced anchors, and survives malformed JSON", () => {
    const dupItems = [
      { id: "l1", label: "Lampe 1", w: 0.4, h: 0.4, kind: "object" },
      { id: "l2", label: "Lampe 2", w: 0.4, h: 0.4, kind: "object" },
    ];
    const amb = spatialRefine(roomCode(dupItems, { pieces: {} }), "centre la lampe");
    expect(amb?.kind).toBe("error");

    const noWindow = spatialRefine(roomCode(dupItems, { pieces: {} }), "déplace la lampe 1 près de la fenêtre");
    expect(noWindow?.kind).toBe("error");

    const unplacedWindow = { pieces: { ...initialState.pieces, window: { x: 5.9, y: 2.5, w: 1.4, h: 0.2, placed: false } } };
    const unplacedRes = spatialRefine(roomCode(baseItems, unplacedWindow), "déplace le bureau près de la fenêtre", {
      $layout: JSON.stringify(unplacedWindow),
    });
    expect(unplacedRes?.kind).toBe("error");

    const badJson = spatialRefine(roomCode(dupItems, { pieces: {} }), "centre la lampe 1", { $layout: "{invalid" });
    expect(badJson?.kind).toBe("state");
  });

  it("11. ignores non-spatial prompts & integrates cleanly with applyInstantRefine + Live guard", () => {
    const code = roomCode();
    expect(spatialRefine(code, "renomme le plan en Studio")).toBeNull();
    expect(spatialRefine(code, "set budget to 400")).toBeNull();
    expect(PATCH_MODE_ADDENDUM).toContain("SpatialBoard ($layout JSON)");

    const applied = applyInstantRefine(code, "mets le canapé contre le mur nord", { $layout: JSON.stringify(initialState) });
    expect(applied).not.toBeNull();
    expect(applied?.stateChanges?.$layout).toBeTypeOf("string");
    expect(validateOpenUiProgram(applied?.mergedCode ?? "")).toEqual({ ok: true, errors: [] });

    const droppedLayout = { pieces: { sofa: { x: 3, y: 0.45, w: 2.2, h: 0.9, placed: true } } };
    const wipePatch = `$layout = ${JSON.stringify(JSON.stringify(droppedLayout))}`;
    const guarded = guardDestructivePatch({
      currentCode: code,
      patchCode: wipePatch,
      mergedCode: mergeStatements(code, wipePatch, "root"),
      instruction: "move sofa north",
      liveState: { $layout: JSON.stringify(initialState) },
    });
    expect(guarded.shouldRepair).toBe(true);
  });
});
