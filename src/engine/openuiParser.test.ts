import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "./openuiParser";

const SAMPLE = [
  "$nb = \"\"",
  "root = Surface([head, board])",
  'head = SurfaceHeader("Notes", "Live")',
  'board = NotebookBoard("Meeting notes", "lined", ["• Item 24"], $nb, "en")',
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
