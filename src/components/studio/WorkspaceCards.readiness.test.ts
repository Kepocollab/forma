import { describe, expect, it } from "vitest";
import { canAnnounceArrival } from "./WorkspaceCards";

describe("return-index readiness is serialized as a boolean", () => {
  it("announces a working direct adjustment without leaking its callback into the data attribute", () => {
    const adjust = () => true;
    expect(canAnnounceArrival("done", true, adjust, false)).toBe(true);
  });

  it("does not announce old, interrupted, unsaved or unverified work", () => {
    expect(canAnnounceArrival("done", false, true, false)).toBe(false);
    expect(canAnnounceArrival("streaming", true, true, false)).toBe(false);
    expect(canAnnounceArrival("interrupted", true, true, false)).toBe(false);
    expect(canAnnounceArrival("done", true, true, true)).toBe(false);
    expect(canAnnounceArrival("done", true, undefined, false)).toBe(false);
  });
});
