import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formaPromptOptions } from "./promptConfig";
import { buildDesktopCompareFallback, buildToolStrictPrompt } from "./toolStrictPrompts";

describe("OpenUI prompt anti-placeholder & inline editing rules", () => {
  it("forbids numbered placeholder labels in formaPromptOptions.additionalRules", () => {
    const rules = (formaPromptOptions.additionalRules ?? []).join("\n");
    expect(rules).toContain("Friend 1");
    expect(rules).toContain("Friend 2");
    expect(rules).toContain("Person 1");
    expect(rules).toContain("Item 1");
    expect(rules).toContain("Option 1");
    expect(rules).toContain("Task 1");
    expect(rules).toMatch(/inline edit/i);
    expect(rules).toMatch(/copy summary/i);
  });

  it("enforces natural editable names and concrete items in buildToolStrictPrompt", () => {
    for (const toolId of ["addition", "corvees", "courses", "enveloppes", "abonnements", "routine"] as const) {
      const prompt = buildToolStrictPrompt(toolId, "en");
      expect(prompt).toContain("Friend 1");
      expect(prompt).toContain("Maya");
      expect(prompt).toMatch(/inline edit/i);
    }
    const billPrompt = buildToolStrictPrompt("addition", "en");
    expect(billPrompt).toContain('"Dinner:78.10:1,1,1,1"');
    expect(billPrompt).toContain('["You", "Maya", "Sam", "Leo"]');
  });

  it("omits generic Option A / Option B subtitle noise in prompt examples and buildDesktopCompareFallback", () => {
    const enCompare = buildDesktopCompareFallback("MacBook Air vs ThinkPad", "en");
    const frCompare = buildDesktopCompareFallback("MacBook Air vs ThinkPad", "fr");
    expect(enCompare).not.toContain("Option A");
    expect(enCompare).not.toContain("Option B");
    expect(frCompare).not.toContain("Option A");
    expect(frCompare).not.toContain("Option B");
    for (const example of formaPromptOptions.examples ?? []) {
      expect(example).not.toContain("Option A");
      expect(example).not.toContain("Option B");
      expect(example).not.toContain("Friend 1");
    }
  });

  it("keeps synced Rust engine prompt files up to date and within size caps", () => {
    const promptDir = path.join(process.cwd(), "engine-rs", "prompts");
    const cloud = readFileSync(path.join(promptDir, "cloud-prompt.txt"), "utf8");
    const direct = readFileSync(path.join(promptDir, "direct-prompt.txt"), "utf8");
    expect(cloud).toContain("Friend 1");
    expect(direct).toContain("Friend 1");
    expect(Buffer.byteLength(cloud, "utf8")).toBeLessThan(60_000);
    expect(Buffer.byteLength(direct, "utf8")).toBeLessThan(35_000);
  });
});
