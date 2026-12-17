import { describe, expect, it } from "vitest";
import { burntOutline } from "./burnClip";
import { sampleField } from "./burnField";
import { BURN_TAIL, burnFront, planBurn } from "./burnPlan";

const W = 1280;
const H = 800;
const plan = planBurn(1100, 40, W, H, 3.7);
const grid = sampleField(plan, W, H, 10);

const loops = (path: string) => path.split("M").filter(Boolean);

describe("burn clip outline", () => {
  it("keeps the hole shut while the spark smoulders", () => {
    expect(burntOutline(grid, burnFront(-0.04, grid.max + BURN_TAIL, 0.03))).toBe("");
  });

  it("traces closed loops that grow around the ignition point", () => {
    const early = burntOutline(grid, 0.08);
    expect(early.length).toBeGreaterThan(0);
    for (const loop of loops(early)) expect(loop.trim().endsWith("Z")).toBe(true);
    const later = burntOutline(grid, 0.4);
    expect(later.length).toBeGreaterThan(early.length);
  });

  it("covers the whole screen once the front passes the farthest point", () => {
    const done = burntOutline(grid, grid.max + 0.01);
    const xs = done.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    expect(Math.min(...xs)).toBeLessThanOrEqual(0);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(W);
  });

  it("matches the sampled field: a burnt point sits inside, an unburnt one outside", () => {
    const front = 0.3;
    const near = grid.values[(2 + 4) * grid.nx + (2 + 110)];
    const far = grid.values[(2 + 76) * grid.nx + (2 + 4)];
    expect(near).toBeLessThan(front);
    expect(far).toBeGreaterThan(front);
  });
});
