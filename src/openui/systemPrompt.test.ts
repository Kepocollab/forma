import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCloudSystemPrompt, buildDirectSystemPrompt } from "./systemPrompt";

const promptDir = path.join(process.cwd(), "engine-rs", "prompts");

function readPromptFile(name: string): string {
  return readFileSync(path.join(promptDir, name), "utf8");
}

const cloudPrompt = readPromptFile("cloud-prompt.txt");
const directPrompt = readPromptFile("direct-prompt.txt");

describe("system prompts", () => {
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
});
