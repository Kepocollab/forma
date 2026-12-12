import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "./openuiParser";

const SAMPLE = [
  "$rate = 24",
  "root = Surface([head, panel])",
  'head = SurfaceHeader("Savings", "Live")',
  'panel = ControlPanel("Controls", [s1])',
  's1 = SliderControl("rate", "Savings rate", $rate, 0, 50, 1, "", "%")',
].join("\n");

describe("openuiParser LRU cache", () => {
  it("returns cached identical AST on repeat calls and stays bounded", () => {
    const first = parseFormaProgram(SAMPLE);
    const second = parseFormaProgram(SAMPLE);
    expect(second).toBe(first);
    expect(first.meta.errors).toHaveLength(0);

    // Fill past CACHE_MAX (32) and verify eviction does not break parsing.
    for (let i = 0; i < 40; i += 1) {
      const parsed = parseFormaProgram(SAMPLE.replace("24", String(10 + i)));
      expect(parsed.meta.errors).toHaveLength(0);
    }
    const reparsed = parseFormaProgram(SAMPLE);
    expect(reparsed.meta.errors).toHaveLength(0);
  });
});
