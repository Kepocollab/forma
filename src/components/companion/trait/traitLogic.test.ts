import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveDockedCompanionSpot } from "@/desktop/desktopLayout";
import { dockBase, endCue, homeBase, sizeIntent } from "./traitCues";
import { Spring, rubberBand, stepPendulum } from "./traitPhysics";
import {
  bounceWallAxis,
  capThrowVelocity,
  clampBodyToWall,
  computeSafeTraitBox,
  computeTraitSafeMargins,
  DESKTOP_TASKBAR_H,
  MAX_THROW_SPEED,
  WALL_BOUNCE,
} from "./traitBounds";
import { runSignals, type RunSignal } from "@/hooks/runSignals";
import { RunRegistry } from "@/hooks/runRegistry";

describe("Trait cues follow real app events", () => {
  it("mimes explicit resize requests only", () => {
    expect(sizeIntent("Affiche les tâches plus grandes")).toBe("grow");
    expect(sizeIntent("make the chart bigger")).toBe("grow");
    expect(sizeIntent("rends la carte plus petite")).toBe("shrink");
    expect(sizeIntent("Shrink the header")).toBe("shrink");
    expect(sizeIntent("réduis mes dépenses")).toBeNull();
    expect(sizeIntent("grow my savings")).toBeNull();
    expect(sizeIntent("plus petit et plus grand")).toBeNull();
  });

  it("thinks before the first line, draws once lines arrive, rests when idle", () => {
    expect(dockBase({ isStreaming: true, repairing: false, received: false })).toBe("think");
    expect(dockBase({ isStreaming: true, repairing: false, received: true })).toBe("work");
    expect(dockBase({ isStreaming: true, repairing: true, received: true })).toBe("repair");
    expect(dockBase({ isStreaming: false, repairing: false, received: true })).toBe("idle");
    expect([endCue("done"), endCue("error"), endCue("stopped")]).toEqual(["done", "oops", "stopped"]);
    expect([homeBase("conjuring"), homeBase("listening"), homeBase("wink")]).toEqual(["think", "listen", "idle"]);
  });

  it("emits chunk and end signals without any prompt or code text", () => {
    const seen: RunSignal[] = [];
    const off = runSignals.subscribe((s) => seen.push(s));
    const registry = new RunRegistry();
    const run = registry.start("ws-a", "create", "secret prompt");
    registry.update(run, { code: "root = Stack([])\n" });
    registry.update(run, { activity: "repairing" });
    registry.finish(run, "done");
    off();
    expect(seen).toEqual([{ workspaceId: "ws-a", type: "chunk" }, { workspaceId: "ws-a", type: "end", phase: "done" }]);
    expect(JSON.stringify(seen)).not.toContain("secret");
  });
});

describe("Trait physics stay smooth and bounded", () => {
  it("a critically damped follow reaches its target without overshoot", () => {
    const s = new Spring(0, 1100, 66);
    s.t = 100;
    let peak = 0;
    for (let i = 0; i < 240; i++) { s.step(1 / 240); peak = Math.max(peak, s.v); }
    expect(s.v).toBeGreaterThan(99);
    expect(peak).toBeLessThanOrEqual(100.5);
  });

  it("a sideways jerk swings the pendulum, then it settles back under the hand", () => {
    const p = { theta: 0, omega: 0 };
    for (let i = 0; i < 24; i++) stepPendulum(p, 30, 6000, 0, 1 / 240);
    expect(p.theta).toBeLessThan(-0.05);
    for (let i = 0; i < 240 * 3; i++) stepPendulum(p, 30, 0, 0, 1 / 240);
    expect(Math.abs(p.theta)).toBeLessThan(0.01);
    expect(Math.abs(p.theta)).toBeLessThanOrEqual(1.15);
  });

  it("the dock leash resists more the further it is pulled", () => {
    const [near] = rubberBand(10, 0, 80);
    const [far] = rubberBand(1000, 0, 80);
    expect(near).toBeGreaterThan(9.5);
    expect(far).toBeLessThan(80);
    expect(rubberBand(0, 0, 80)).toEqual([0, 0]);
  });

  it("computes asymmetric safe margins for headwear, hand tool, 1.45x zoom and Web taskbar vs Native", () => {
    const r = (56 * 1.45) / 2;
    const bare = computeTraitSafeMargins(r, { head: null, hand: null }, 0);
    expect(bare.left).toBe(bare.right);

    const native = computeTraitSafeMargins(r, { head: "hat-wizard", hand: "tool-lamp" }, 0);
    const web = computeTraitSafeMargins(r, { head: "hat-wizard", hand: "tool-lamp" }, DESKTOP_TASKBAR_H);
    expect(native.top).toBeGreaterThan(native.left);
    expect(native.right).toBeGreaterThan(native.left);
    expect(native.right).toBeGreaterThan(native.bottom);
    expect(native.side).toBe(Math.max(native.left, native.right));
    expect(web.bottom).toBe(native.bottom + DESKTOP_TASKBAR_H);
    expect(web.top).toBe(native.top);
    expect(web.left).toBe(native.left);
    expect(web.right).toBe(native.right);
  });

  it("caps throw velocity and keeps 240 Hz wall bounces strictly inside bounds", () => {
    const capped = capThrowVelocity(5000, 0);
    expect(Math.hypot(capped.vx, capped.vy)).toBeCloseTo(MAX_THROW_SPEED, 4);
    const diag = capThrowVelocity(4000, 3000);
    expect(Math.hypot(diag.vx, diag.vy)).toBeCloseTo(MAX_THROW_SPEED, 4);

    let v = 300, vel = 5000, target = 1200, maxHit = 0;
    const min = 0, max = 600, dt = 1 / 240;
    for (let i = 0; i < 240; i++) {
      v += vel * dt;
      const res = bounceWallAxis(v, vel, target, min, max);
      v = res.v; vel = res.vel; target = res.target;
      expect(v).toBeGreaterThanOrEqual(min);
      expect(v).toBeLessThanOrEqual(max);
      expect(target).toBeGreaterThanOrEqual(min);
      expect(target).toBeLessThanOrEqual(max);
      if (res.hitSpeed > maxHit) maxHit = res.hitSpeed;
    }
    expect(maxHit).toBeCloseTo(5000, 4);
    const hit = bounceWallAxis(620, 1000, 700, min, max);
    expect(hit.v).toBe(max);
    expect(hit.vel).toBeCloseTo(-1000 * WALL_BOUNCE, 4);
    expect(hit.target).toBe(max);
  });

  it("clamps a max-swing pendulum body strictly inside the safe box and reports wall contacts", () => {
    const box = computeSafeTraitBox({ left: 0, top: 0, right: 800, bottom: 600 }, 56, 1.45, { head: "hat-wizard", hand: "tool-lamp" }, 48);
    const hang = 56 * 0.52 * 1.45;
    const dx = hang * Math.sin(1.15);
    const dy = hang * Math.cos(1.15);

    const rightHit = clampBodyToWall(box.maxX + dx, box.minY + 10 + dy, box);
    expect(rightHit.x).toBe(box.maxX);
    expect(rightHit.wallX).toBe(1);
    expect(rightHit.wallY).toBe(0);

    const leftHit = clampBodyToWall(box.minX - dx, box.maxY + dy, box);
    expect(leftHit.x).toBe(box.minX);
    expect(leftHit.y).toBe(box.maxY);
    expect(leftHit.wallX).toBe(-1);
    expect(leftHit.wallY).toBe(1);

    const topHit = clampBodyToWall((box.minX + box.maxX) / 2, box.minY - 20, box);
    expect(topHit.y).toBe(box.minY);
    expect(topHit.wallX).toBe(0);
    expect(topHit.wallY).toBe(-1);
  });

  it("converges home springs to target without infinite rAF and keeps 1.45x docked spot inside safe bounds", () => {
    const rigSrc = fs.readFileSync(path.resolve(process.cwd(), "src/components/companion/trait/traitRig.ts"), "utf8");
    expect(rigSrc).toContain("Math.hypot(s.px.v - s.px.t, s.py.v - s.py.t) < 1.5");
    expect(rigSrc).toContain('this.opts.tether !== "stay" && m === "home"');
    const menuSrc = fs.readFileSync(path.resolve(process.cwd(), "src/components/companion/trait/AvatarSizeMenu.tsx"), "utf8");
    expect(menuSrc).toContain("MutationObserver");
    expect(menuSrc).toContain("subscribeTraitOutfit");

    const r145 = 43.5;
    const safe = computeTraitSafeMargins(r145, undefined, 48);
    const docked = resolveDockedCompanionSpot({ w: 1280, h: 800 }, [{ left: 200, top: 80, right: 900, bottom: 560 }], null, r145);
    expect(docked.x).toBeLessThanOrEqual(1280 - safe.right);
    expect(docked.y).toBeLessThanOrEqual(800 - safe.bottom);
  });
});
