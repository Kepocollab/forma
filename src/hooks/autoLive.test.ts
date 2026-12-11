import { describe, expect, it } from "vitest";
import { resolveBootMode, shouldBootHome } from "./autoLive";

describe("resolveBootMode (LOT 21 auto-Live)", () => {
  it("activates Live mode automatically when /api/live/status reports available: true", () => {
    expect(resolveBootMode(true, false)).toBe("live");
  });

  it("stays in Instant when no server key is configured (available: false)", () => {
    expect(resolveBootMode(false, false)).toBe("instant");
  });

  it("respects an explicit offline Instant choice made in the session", () => {
    expect(resolveBootMode(true, true)).toBe("instant");
    expect(resolveBootMode(false, true)).toBe("instant");
  });
});

describe("shouldBootHome (LOT 21 virgin boot)", () => {
  it("shows the home canvas on a virgin visit with no saved workspace and no share hash", () => {
    expect(shouldBootHome({ hasSavedWorkspace: false, hasShareHash: false })).toBe(true);
  });

  it("reopens the saved workspace directly on reload (Slow Burn continuity)", () => {
    expect(shouldBootHome({ hasSavedWorkspace: true, hasShareHash: false })).toBe(false);
  });

  it("opens the shared workspace instead of the home canvas for a #forma= link", () => {
    expect(shouldBootHome({ hasSavedWorkspace: false, hasShareHash: true })).toBe(false);
  });
});
