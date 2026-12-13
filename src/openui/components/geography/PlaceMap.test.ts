import { describe, expect, it } from "vitest";
import {
  cameraErrorPx,
  cameraFromOffset,
  offsetFromCamera,
  placeLegBadge,
  revealMapPin,
  stepCamera,
  zoomAroundPoint,
} from "./mapCamera";

describe("Keyboard focus on a magnified local map", () => {
  const size = { width: 200, height: 100 }, zoom = 2;
  it("keeps a fully visible marker at the same spot", () => {
    const offset = { x: 50, y: 56 };
    expect(revealMapPin({ x: 100, y: 40 }, zoom, size, offset)).toBe(offset);
  });
  it("pans the minimum necessary for a clipped target and does not touch the other axis", () => {
    expect(revealMapPin({ x: 100, y: 40 }, zoom, size, { x: 50, y: 80 })).toEqual({ x: 50, y: 56 });
    expect(revealMapPin({ x: 135, y: 30 }, zoom, size, { x: 50, y: 15 })).toEqual({ x: 94, y: 15 });
  });
  it("stays within the actual bounds and cannot pan the fitted map", () => {
    expect(revealMapPin({ x: 1, y: 1 }, zoom, size, { x: 50, y: 60 })).toEqual({ x: 0, y: 0 });
    expect(revealMapPin({ x: 1, y: 1 }, 1, size, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("120Hz rAF camera interpolation & leg badge collision rules", () => {
  const size = { width: 400, height: 300 };

  it("keeps focal point pinned under pointer during zoomAroundPoint", () => {
    const start = cameraFromOffset({ x: 0, y: 0 }, 1, size);
    const focal = { x: 120, y: 90 };
    const zoomed = zoomAroundPoint(start, 2, focal, size);
    const off = offsetFromCamera(zoomed, size);
    const mappedX = focal.x * zoomed.zoom - off.x;
    const mappedY = focal.y * zoomed.zoom - off.y;
    expect(mappedX).toBeCloseTo(focal.x, 4);
    expect(mappedY).toBeCloseTo(focal.y, 4);
  });

  it("smoothly damps camera toward target and halts below 0.05px for 0% idle CPU", () => {
    const cur = { cx: 200, cy: 150, zoom: 1 };
    const target = { cx: 140, cy: 110, zoom: 2 };
    let ticks = 0;
    while (!stepCamera(cur, target, 16.67, size) && ticks < 200) ticks += 1;
    expect(ticks).toBeGreaterThan(5);
    expect(ticks).toBeLessThan(120);
    expect(cur).toEqual(target);
    expect(cameraErrorPx(cur, target, size)).toBe(0);
  });

  it("suppresses distance leg badge when segment < 76px or overlapping pins", () => {
    const pts = [{ x: 100, y: 100 }, { x: 150, y: 100 }];
    expect(placeLegBadge(pts[0]!, pts[1]!, "343 km", pts, size)).toBeNull();
    const wide = [{ x: 100, y: 150 }, { x: 240, y: 150 }];
    const badge = placeLegBadge(wide[0]!, wide[1]!, "343 km", wide, size);
    expect(badge).not.toBeNull();
    expect(badge?.label).toBe("343 km");
  });
});
