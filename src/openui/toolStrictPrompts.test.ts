import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "./library";
import { buildDesktopCompareFallback } from "./toolStrictPrompts";

const formaSchema = formaLibrary.toJSONSchema();

const FORBIDDEN_TECH_CRITERIA = [
  "Performance",
  "Autonomie",
  "Battery",
  "Rapport qualité-prix",
  "Value",
] as const;

const FORBIDDEN_FAKE_SCORES = ["85", "88", "79", "82", "78", "76"] as const;

describe("buildDesktopCompareFallback (honest offline unscored fallback)", () => {
  const cases: ReadonlyArray<readonly [string, "fr" | "en", readonly [string, string]]> = [
    ["MacBook Air vs ThinkPad", "fr", ["MacBook Air", "ThinkPad"]],
    ["MacBook Air vs ThinkPad", "en", ["MacBook Air", "ThinkPad"]],
    ["Paris vs Lyon", "fr", ["Paris", "Lyon"]],
    ["Paris vs Lyon", "en", ["Paris", "Lyon"]],
  ];

  it.each(cases)(
    "emits an honest unscored WeightedMatrix with zero fabricated criteria or scores for %s (%s)",
    (prompt, lang, [optA, optB]) => {
      const code = buildDesktopCompareFallback(prompt, lang);
      expect(code).not.toBeNull();
      if (!code) return;

      const lines = code.split("\n");
      expect(lines[0]).toBe("root = Surface([head, board])");
      expect(code).toContain('$pick = ""');

      const expectedSubtitle = lang === "fr" ? "Hors-ligne · critères à préciser" : "Offline · add criteria";
      const expectedMatrixTitle = lang === "fr" ? "Options à comparer" : "Options to compare";
      expect(code).toContain(`SurfaceHeader(${JSON.stringify(`${optA} vs ${optB}`)}, ${JSON.stringify(expectedSubtitle)})`);
      expect(code).toContain(`WeightedMatrix(${JSON.stringify(expectedMatrixTitle)}, $pick, [], [o0, o1])`);
      expect(code).not.toContain("MatrixCriterion(");

      expect(code).toContain(`o0 = MatrixCandidate("opt0", ${JSON.stringify(optA)}, "", [], "", "", "", @Set($pick, "opt0"))`);
      expect(code).toContain(`o1 = MatrixCandidate("opt1", ${JSON.stringify(optB)}, "", [], "", "", "", @Set($pick, "opt1"))`);

      for (const word of FORBIDDEN_TECH_CRITERIA) expect(code).not.toContain(word);
      for (const score of FORBIDDEN_FAKE_SCORES) expect(code).not.toContain(score);
      expect(code).not.toContain("Option A");
      expect(code).not.toContain("Option B");

      const parsed = createParser(formaSchema, "Surface").parse(code);
      expect(parsed.meta.errors).toEqual([]);
      expect(parsed.meta.unresolved).toEqual([]);
      expect(parsed.meta.orphaned).toEqual([]);
      expect(parsed.root?.typeName).toBe("Surface");

      const html = renderToStaticMarkup(
        createElement(Renderer, { response: code, library: formaLibrary, isStreaming: false }),
      );
      expect(html).toContain('data-openui-source="root"');
      expect(html).toContain(optA);
      expect(html).toContain(optB);
      expect(html).toContain(expectedSubtitle);
      expect(html).not.toContain("#1");
      expect(html).not.toContain("/100");
      expect(html).not.toContain("data-matrix-criterion");
    },
  );

  it("returns null for non-comparison prompts and caps comparisons at 4 options", () => {
    expect(buildDesktopCompareFallback("Mets un minuteur 10 min", "fr")).toBeNull();

    const capped = buildDesktopCompareFallback("Paris vs Lyon vs Nantes vs Bordeaux vs Lille", "fr");
    expect(capped).not.toBeNull();
    expect(capped).toContain("[o0, o1, o2, o3]");
    expect(capped).not.toContain("o4 =");
    expect(capped).not.toContain("Lille");
  });
});
