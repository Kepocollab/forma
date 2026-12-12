import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { clearTabDrafts, hasTabDraft, readTabDraft, setTabDraft } from "./tabDraft";

const shape = z.object({ amount: z.string() });
afterEach(() => {
  for (const id of ["one", "two"]) clearTabDrafts(id);
  vi.unstubAllGlobals();
});

describe("unsubmitted forms", () => {
  it("isolates pending cash entries by month and owner, including if storage is denied", () => {
    vi.stubGlobal("sessionStorage", { setItem() { throw new Error("blocked"); } });
    setTabDraft("one", "2026-11", { amount: "12,34" });
    setTabDraft("one", "2026-12", { amount: "45" });
    setTabDraft("two", "2026-12", { amount: "010" });
    setTabDraft("one", "2026-12", null);
    expect(hasTabDraft("one")).toBe(true);
    expect(readTabDraft("one", "2026-11", shape)).toEqual({ amount: "12,34" });
    expect(readTabDraft("two", "2026-12", shape)?.amount).toBe("010");
    clearTabDrafts("one");
    expect(hasTabDraft("one")).toBe(false);
    expect(hasTabDraft("two")).toBe(true);
  });
  it("discards values that fail current form validation", () => {
    setTabDraft("one", "month", { amount: { n: 1 } });
    expect(readTabDraft("one", "month", shape)).toBeUndefined();
  });
});
