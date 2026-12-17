import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { buildCloudSystemPrompt, buildDirectSystemPrompt, formaSlimSpec } from "./systemPrompt";
import { formaPromptOptions } from "./library";
import { formaPromptExamples } from "./promptExamples";

const promptDir = path.join(process.cwd(), "engine-rs", "prompts");

function readPromptFile(name: string): string {
  return readFileSync(path.join(promptDir, name), "utf8");
}

const cloudPrompt = readPromptFile("cloud-prompt.txt");
const directPrompt = readPromptFile("direct-prompt.txt");

describe("system prompts", () => {
  it("uses one root-first contract in both streams and every included example", () => {
    for (const prompt of [buildCloudSystemPrompt(), buildDirectSystemPrompt()]) {
      expect(prompt).not.toContain("Declare state above root");
      expect(prompt).toContain("Start a new program with root = Surface([...]) as its first line.");
      expect(prompt).toContain("A discrete choice is not a slider.");
      expect(prompt).toContain("Reserve empty EvidenceGrid strictly for private user quotes/offers");
    }
    expect(formaPromptOptions.examples).toBe(formaPromptExamples);
    expect(formaPromptExamples.every(example => example.startsWith("root = Surface("))).toBe(true);
  });
  it("renders the exact cloud prompt shipped with the Rust engine", () => {
    expect(buildCloudSystemPrompt()).toBe(cloudPrompt);
  });

  it("renders the exact direct prompt shipped with the Rust engine", () => {
    expect(buildDirectSystemPrompt()).toBe(directPrompt);
  });

  it("opens the cloud prompt with the managed OpenUI config block", () => {
    expect(cloudPrompt.startsWith("]]>openui:config\n")).toBe(true);
  });

  it("keeps the direct prompt free of the cloud config block", () => {
    expect(directPrompt.includes("]]>openui:config")).toBe(false);
  });

  it("stays on a slim diet: host-composed instruments never reach either prompt", () => {
    const hostComposed = ["MonthlyLedger(", "QuoteDecision(", "StoryBoard(", "StoryShot(", "DayPlanner(", "DayMeasure(", "EnvelopeBoard(", "ReviewDeck(", "MarkupBoard(", "Disclosure("];
    for (const prompt of [cloudPrompt, directPrompt]) {
      for (const signature of hostComposed) expect(prompt).not.toContain(signature);
      expect(prompt).not.toMatch(/@(QuoteWinner|QuoteGap|SumCents|FormatCents)\(/);
    }
    expect(formaSlimSpec.components.MonthlyLedger).toBeUndefined();
    expect(formaSlimSpec.components.ProjectPlan).toBeDefined();
    expect(formaSlimSpec.schema?.$defs?.MonthlyLedger).toBeUndefined();
  });

  it("fits the TTFC byte budget measured on disk", () => {
    expect(Buffer.byteLength(cloudPrompt)).toBeLessThan(56_000);
    expect(Buffer.byteLength(directPrompt)).toBeLessThan(31_500);
  });

  it("keeps every remaining example parseable against the slim schema", () => {
    const schema = formaSlimSpec.schema;
    if (!schema) throw new Error("The slim library spec must keep its JSON schema.");
    const parser = createParser(schema, "Surface");
    for (const example of formaPromptExamples) {
      const result = parser.parse(example);
      expect(result.meta.errors).toEqual([]);
      expect(result.meta.unresolved).toEqual([]);
      expect(result.meta.orphaned).toEqual([]);
    }
  });
});
