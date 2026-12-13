import { describe, expect, it } from "vitest";
import { collisions, effectiveFootprint, pieceHalfExtents, readLayout, rotatePiece, type Pieces } from "./spatialModel";
import { measureClearances, snapPieceToGuides } from "./spatialGuides";
import { cornerTarget, doorSwingBox, findCollisionFreeSpot, nearAnchorCandidates, wallTarget } from "./spatialPlacement";

describe("spatialModel rotation & OBB geometry", () => {
  it("keeps absent rot omitted on backward-compatible layouts and normalizes angles into [0,360)", () => {
    const legacy = { a: { x: 2, y: 2, w: 1, h: 1, placed: true } };
    expect(readLayout(JSON.stringify({ pieces: legacy })).pieces).toEqual(legacy);

    const rotated = readLayout(JSON.stringify({ pieces: { a: { x: 2, y: 2, w: 2, h: 1, rot: -90, placed: true } } }));
    expect(rotated.pieces.a?.rot).toBe(270);
    expect(effectiveFootprint(2, 1, 90)).toEqual({ w: 1, h: 2 });
    const diag = pieceHalfExtents({ w: 2, h: 0, rot: 45 });
    expect(diag.hw).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it("clamps rotated pieces within room edges without mutating dimensions", () => {
    const pieces: Pieces = { sofa: { x: 0.45, y: 2, w: 2.0, h: 0.9, placed: true } };
    const next = rotatePiece(pieces, "sofa", 90, 5, 4);
    expect(next.sofa?.rot).toBe(90);
    expect(next.sofa?.w).toBe(2.0);
    expect(next.sofa?.h).toBe(0.9);
    // Rotated 90°, effective half-width becomes 1.0 -> wait: (w=2,h=0.9) at 90° has w_eff=0.9, hw=0.45; center stays valid!
    const horiz: Pieces = { sofa: { x: 2.5, y: 0.45, w: 2.0, h: 0.9, placed: true } };
    const vertical = rotatePiece(horiz, "sofa", 90, 5, 4);
    expect(vertical.sofa?.y).toBeCloseTo(1.0, 2);
  });

  it("detects OBB collisions accurately for angled pieces and keeps touching edges clean", () => {
    const adjacent: Pieces = {
      a: { x: 1, y: 2, w: 2, h: 1, rot: 90, placed: true },
      b: { x: 2, y: 2, w: 2, h: 1, rot: 90, placed: true },
    };
    expect(collisions(adjacent)).toEqual([]);

    const tiltedClash: Pieces = {
      a: { x: 2.0, y: 2.0, w: 2.4, h: 0.6, rot: 45, placed: true },
      b: { x: 2.4, y: 2.0, w: 2.4, h: 0.6, rot: 135, placed: true },
    };
    expect(collisions(tiltedClash)).toEqual([["a", "b"]]);
  });
});

describe("spatialGuides & spatialPlacement calibration", () => {
  it("snaps rotated pieces using effective half-extents and formats metric clearances in FR and EN", () => {
    const pieces: Pieces = {
      a: { x: 2.0, y: 2.0, w: 1.0, h: 2.0, rot: 90, placed: true },
      b: { x: 4.5, y: 2.0, w: 1.0, h: 1.0, placed: true },
    };
    const snapped = snapPieceToGuides(pieces, "a", 2.95, 3.04, 6, 6);
    expect(snapped.x).toBe(3.0);
    expect(snapped.y).toBe(3.0);
    expect(snapped.guides.some((g) => g.axis === "x" && g.kind === "center")).toBe(true);

    const ticksFr = measureClearances(pieces, "a", 6, 6, true);
    const ticksEn = measureClearances(pieces, "a", 6, 6, false);
    expect(ticksFr.find((t) => t.side === "right")?.distance).toBeCloseTo(1.0, 2);
    expect(ticksEn.find((t) => t.side === "top")?.label).toBe("1.5 m");
    expect(ticksFr.find((t) => t.side === "top")?.label).toBe("1,5 m");
  });

  it("solves wall, corner, interior anchor, rigid sibling, and door-clear spots without overlap", () => {
    const doorBox = doorSwingBox("door-north", 6, 5);
    expect(doorBox).not.toBeNull();
    expect(doorBox!.minY).toBe(0);

    const pieces: Pieces = {
      blocker: { x: 3.0, y: 0.45, w: 1.6, h: 0.9, placed: true },
      win: { x: 5.9, y: 2.5, w: 1.4, h: 0.2, rot: 90, placed: true },
      desk: { x: 2.0, y: 2.5, w: 1.4, h: 0.8, placed: true },
    };
    const wTarget = wallTarget("north", pieces.desk!, 6, 5, 0, 3.0, 2.5);
    const sol = findCollisionFreeSpot(pieces, "desk", wTarget.x, wTarget.y, 6, 5, {
      doorKind: "door-north",
      lockAxis: "y",
      lockValue: wTarget.y,
    });
    expect(sol.collisionFree).toBe(true);
    expect(sol.y).toBeCloseTo(0.4, 2);
    expect(collisions(sol.pieces)).toEqual([]);

    const corner = cornerTarget("south", "east", pieces.desk!, 6, 5, 0);
    expect(corner).toEqual({ x: 5.3, y: 4.6 });

    const nearWin = nearAnchorCandidates(pieces.win!, pieces.desk!, 6, 5, 0.25);
    expect(nearWin[0]!.x).toBeLessThan(pieces.win!.x);
  });
});
