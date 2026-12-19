import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { buildCloudSystemPrompt, buildDirectSystemPrompt, formaSlimSpec } from "./systemPrompt";
import { formaLibrary, formaPromptOptions } from "./library";
import { notebookLibrary } from "./notebookLibrary";
import { formaPromptExamples } from "./promptExamples";

const promptDir = path.join(process.cwd(), "engine-rs", "prompts");

function readPromptFile(name: string): string {
  return readFileSync(path.join(promptDir, name), "utf8");
}

describe("system prompts", () => {
  it("uses one root-first contract in both streams and every included example", () => {
    for (const prompt of [buildCloudSystemPrompt(), buildDirectSystemPrompt()]) {
      expect(prompt).not.toContain("Declare state above root");
      expect(prompt).toContain("Start a new program with root = Surface([...]) as its first line.");
      expect(prompt).toContain("WeightedMatrix");
    }
    const examples = formaPromptOptions.examples ?? [];
    expect(examples.length).toBeGreaterThanOrEqual(7);
    expect(examples).toEqual([...formaPromptExamples]);
    expect(examples.every((example) => example.startsWith("root = Surface("))).toBe(true);
  });

  it("renders the exact cloud and direct prompts shipped with the Rust engine", () => {
    expect(buildCloudSystemPrompt()).toBe(readPromptFile("cloud-prompt.txt"));
    expect(buildDirectSystemPrompt()).toBe(readPromptFile("direct-prompt.txt"));
  });

  it("opens the cloud prompt with the managed config block and omits it in direct mode", () => {
    expect(buildCloudSystemPrompt().startsWith("]]>openui:config\n")).toBe(true);
    expect(buildDirectSystemPrompt().includes("]]>openui:config")).toBe(false);
  });

  it("gives every group non-empty notes, isolates Status cards, and leaves zero ungrouped components", () => {
    for (const [label, lib, rootGroup] of [
      ["formaLibrary", formaLibrary, "Surface"],
      ["notebookLibrary", notebookLibrary, "Notebook"],
    ] as const) {
      const groups = lib.componentGroups ?? [];
      expect(groups.length, `${label} missing componentGroups`).toBeGreaterThan(0);
      const grouped = new Set<string>();
      for (const group of groups) {
        expect(group.notes?.length ?? 0, `${label} group ${group.name} missing notes`).toBeGreaterThan(0);
        for (const comp of group.components) grouped.add(comp);
      }
      for (const name of Object.keys(lib.components)) {
        expect(grouped.has(name), `${label} ungrouped component ${name}`).toBe(true);
      }
      const statusGroup = groups.find((g) => g.name === "Status");
      expect(statusGroup?.components).toEqual(["OutilClarify", "OutilPluginPrompt", "OutilFallback"]);
      const primaryGroup = groups.find((g) => g.name === rootGroup);
      for (const statusCard of ["OutilClarify", "OutilPluginPrompt", "OutilFallback"]) {
        expect(primaryGroup?.components).not.toContain(statusCard);
      }
    }
  });

  it("transmits group notes, full prop format instructions, custom @Actions, and all examples in both prompts", () => {
    const direct = readPromptFile("direct-prompt.txt");
    const cloud = readPromptFile("cloud-prompt.txt");
    const cloudJson = JSON.parse(cloud.slice("]]>openui:config\n".length)) as {
      chatLibrary: {
        actions?: Record<string, { signature: string; description?: string }>;
        componentGroups?: Array<{ name: string; components: string[]; notes?: string[] }>;
        schema?: {
          actions?: Record<string, unknown>;
          $defs?: Record<string, { description?: string }>;
        };
      };
      systemPromptOptions?: {
        examples?: string[];
        additionalRules?: string[];
      };
    };

    expect(formaSlimSpec.actions?.CopySummary).toBeDefined();
    expect(formaSlimSpec.actions?.PatchSurface).toBeDefined();
    expect(cloudJson.chatLibrary.actions?.CopySummary).toBeDefined();
    expect(cloudJson.chatLibrary.actions?.PatchSurface).toBeDefined();
    expect(cloudJson.chatLibrary.schema?.actions?.CopySummary).toBeDefined();
    expect(cloudJson.chatLibrary.schema?.actions?.PatchSurface).toBeDefined();

    // No component description is truncated with a trailing ellipsis.
    for (const [name, comp] of Object.entries(formaSlimSpec.components)) {
      expect(comp.description?.endsWith("…"), `${name} description was truncated`).toBe(false);
      const schemaDesc = cloudJson.chatLibrary.schema?.$defs?.[name]?.description;
      expect(schemaDesc, `cloud schema $defs.${name} missing description`).toBeTruthy();
      expect(schemaDesc?.endsWith("…"), `cloud schema $defs.${name} truncated`).toBe(false);
    }

    const cloudDecodedText = [
      ...(cloudJson.chatLibrary.componentGroups ?? []).flatMap((g) => g.notes ?? []),
      ...Object.values(cloudJson.chatLibrary.schema?.$defs ?? {}).map((d) => d.description ?? ""),
      ...(cloudJson.systemPromptOptions?.additionalRules ?? []),
      ...(cloudJson.systemPromptOptions?.examples ?? []),
    ].join("\n");

    const requiredSnippets = [
      // Status group strict error-only rule & disambiguation notes
      "OutilFallback: STRICTLY reserved for unrecoverable errors",
      "OutilClarify: clickable disambiguation ONLY for genuinely ambiguous asks.",
      "OutilPluginPrompt: ONLY when a requested connector",
      "Comparisons: use WeightedMatrix for multi-criteria weighted trade-offs",
      "Budget disambiguation: WeeklyEnvelopes for weekly or monthly spending split",
      "NEVER hijack a follow-up edit to another open tool",
      // Full prop format instructions (previously truncated by compactDescription)
      "Pass title, minutes (1-60), $state, lang.",
      'Pass envelopes (["Name:budget:left"]), $state, lang, period ("week"|"month").',
      'Pass place, people[], items (["Dish:price:1,0,1"]), tip (0|5|10), $state, lang.',
      'Pass itemA ("Name:price:qty:unit"), itemB, $state, lang.',
      "Pass repo, branch, files[], $state, lang.",
      "Pass filter, query, $state, lang.",
      'Pass day ("YYYY-MM-DD"), $state, lang.',
      // Custom @Actions
      "@CopySummary",
      "@PatchSurface",
    ];
    for (const snippet of requiredSnippets) {
      expect(direct, `direct-prompt.txt missing: ${snippet}`).toContain(snippet);
      expect(cloudDecodedText, `cloud-prompt.txt decoded payload missing: ${snippet}`).toContain(snippet);
    }

    // Also verify raw cloud-prompt.txt exposes @CopySummary and @PatchSurface directly.
    expect(cloud).toContain("@CopySummary");
    expect(cloud).toContain("@PatchSurface");

    // Representative examples present in both prompts
    for (const marker of [
      "WeeklyEnvelopes(", "BillSplit(", "GitCommitBox(", "GmailStack(",
      "root = Surface([menu, shop])", "root = Surface([routine, countdown])",
      'MorningRoutine("08:30"', 'CountdownBlock(["Lancement:2027-03-15"]',
      "OutilClarify(",
    ]) {
      expect(direct, `direct-prompt.txt missing example marker: ${marker}`).toContain(marker);
      expect(cloudDecodedText, `cloud-prompt.txt missing example marker: ${marker}`).toContain(marker);
    }
  });

  it("excludes retired standalone workspace boards", () => {
    const retired = ["MonthlyLedger", "QuoteDecision", "StoryBoard", "DayPlanner", "ProjectPlan", "EvidenceGrid", "SpatialBoard", "PlaceBoard", "AssignmentBoard", "MediaBoard"];
    for (const name of retired) {
      expect(formaSlimSpec.components[name]).toBeUndefined();
      expect(formaSlimSpec.schema?.$defs?.[name]).toBeUndefined();
    }
    expect(formaSlimSpec.components.WeightedMatrix).toBeDefined();
    expect(formaSlimSpec.components.NotebookBoard).toBeDefined();
    expect(formaSlimSpec.components.LogStream).toBeDefined();
    expect(formaSlimSpec.components.KitchenTimer).toBeDefined();
  });

  it("keeps every prompt example parseable against the slim schema and full library", () => {
    const schema = formaSlimSpec.schema;
    if (!schema) throw new Error("The slim library spec must keep its JSON schema.");
    const slimParser = createParser(schema, "Surface");
    const fullParser = createParser(formaLibrary.toJSONSchema(), "Surface");
    for (const example of formaPromptOptions.examples ?? []) {
      for (const result of [slimParser.parse(example), fullParser.parse(example)]) {
        expect(result.meta.errors).toEqual([]);
        expect(result.meta.unresolved).toEqual([]);
        expect(result.meta.orphaned).toEqual([]);
      }
    }
  });
});
