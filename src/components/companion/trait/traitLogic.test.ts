import { describe, expect, it } from "vitest";
import { dockBase, endCue, homeBase, sizeIntent } from "./traitCues";
import { Spring, rubberBand, stepPendulum } from "./traitPhysics";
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
});
