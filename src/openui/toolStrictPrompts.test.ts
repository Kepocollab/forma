import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { FormaHostContext, type FormaHost } from "./hostContext";
import { formaLibrary } from "./library";
import { buildDesktopCompareFallback, buildToolStrictPrompt } from "./toolStrictPrompts";
import { MatrixCandidate } from "./components/interactive/MatrixRows";
import { CustomCriterionRow, WeightedAddCriterionForm } from "./components/interactive/WeightedCriterionControls";
import {
  WeightedMatrixContext,
  parseCriterionLabels,
  parseCustomCriteria,
  parseScoreOverrides,
  resolveCandidateScores,
  spliceScoreOverrides,
  type WeightedCandidate,
  type WeightedCriterion,
  type WeightedMatrixState,
} from "./components/interactive/weightedContext";

const formaSchema = formaLibrary.toJSONSchema();

const FORBIDDEN_TECH_CRITERIA = [
  "Performance",
  "Autonomie",
  "Battery",
  "Rapport qualité-prix",
  "Value",
] as const;

const FORBIDDEN_FAKE_SCORES = ["85", "88", "79", "82", "78", "76"] as const;

const hostFor = (lang: "fr" | "en", readOnly = false): FormaHost => ({
  workspaceId: "test", lang, readOnly, run: null, progress: null,
  stop: () => undefined, regenerate: () => undefined,
});

describe("buildDesktopCompareFallback (live neutral default criteria fallback)", () => {
  const cases: ReadonlyArray<readonly [string, "fr" | "en", readonly [string, string], readonly [string, string, string]]> = [
    ["Rent vs Buy", "en", ["Rent", "Buy"], ["Monthly cost", "Flexibility", "Long-term value"]],
    ["Louer vs acheter", "fr", ["Louer", "acheter"], ["Coût mensuel", "Flexibilité", "Valeur long terme"]],
    ["Paris vs Lyon", "fr", ["Paris", "Lyon"], ["Coût de vie", "Cadre de vie", "Accès"]],
    ["Paris vs Lyon", "en", ["Paris", "Lyon"], ["Cost of living", "Lifestyle", "Access"]],
    ["MacBook Air vs ThinkPad", "fr", ["MacBook Air", "ThinkPad"], ["Coût", "Usage quotidien", "Durabilité"]],
    ["MacBook Air vs ThinkPad", "en", ["MacBook Air", "ThinkPad"], ["Cost", "Daily fit", "Longevity"]],
  ];

  it.each(cases)(
    "emits 3 editable domain criteria, reactive $w0/$w1/$w2, and differentiated trade-off scores for %s (%s)",
    (prompt, lang, [optA, optB], [crit0, crit1, crit2]) => {
      const code = buildDesktopCompareFallback(prompt, lang);
      expect(code).not.toBeNull();
      if (!code) return;

      const lines = code.split("\n");
      expect(lines[0]).toBe("root = Surface([head, board])");
      expect(code).toContain('$pick = ""');
      expect(code).toContain("$w0 = 50");
      expect(code).toContain("$w1 = 50");
      expect(code).toContain("$w2 = 50");

      const expectedMatrixTitle = lang === "fr" ? "Comparatif" : "Comparison";
      expect(code).toContain(`SurfaceHeader(${JSON.stringify(`${optA} vs ${optB}`)}, "2 options")`);
      expect(code).toContain(`WeightedMatrix(${JSON.stringify(expectedMatrixTitle)}, $pick, [c0, c1, c2], [o0, o1])`);
      expect(code).toContain(`c0 = MatrixCriterion("c0", ${JSON.stringify(crit0)}, $w0)`);
      expect(code).toContain(`c1 = MatrixCriterion("c1", ${JSON.stringify(crit1)}, $w1)`);
      expect(code).toContain(`c2 = MatrixCriterion("c2", ${JSON.stringify(crit2)}, $w2)`);

      expect(code).toContain(`o0 = MatrixCandidate("opt0", ${JSON.stringify(optA)}, "", [70, 65, 40], "", "", "", @Set($pick, "opt0"))`);
      expect(code).toContain(`o1 = MatrixCandidate("opt1", ${JSON.stringify(optB)}, "", [40, 45, 75], "", "", "", @Set($pick, "opt1"))`);
      expect(code).not.toContain("[50, 50, 50]");

      for (const word of FORBIDDEN_TECH_CRITERIA) expect(code).not.toContain(word);
      for (const score of FORBIDDEN_FAKE_SCORES) expect(code).not.toContain(score);
      expect(code).not.toContain("Option A");
      expect(code).not.toContain("Option B");
      expect(code).not.toContain("Offline · add criteria");
      expect(code).not.toContain("Hors-ligne · critères à préciser");

      const parsed = createParser(formaSchema, "Surface").parse(code);
      expect(parsed.meta.errors).toEqual([]);
      expect(parsed.meta.unresolved).toEqual([]);
      expect(parsed.meta.orphaned).toEqual([]);
      expect(parsed.root?.typeName).toBe("Surface");

      const html = renderToStaticMarkup(
        createElement(
          FormaHostContext.Provider,
          { value: hostFor(lang) },
          createElement(Renderer, { response: code, library: formaLibrary, isStreaming: false }),
        ),
      );
      expect(html).toContain('data-openui-source="root"');
      expect(html).toContain(optA);
      expect(html).toContain(optB);
      expect(html).toContain("2 options");
      expect(html).toContain(crit0);
      expect(html).toContain(crit1);
      expect(html).toContain(crit2);
      expect(html).toContain("data-matrix-criterion");
      expect(html).toContain("/100");
      expect(html).toContain(lang === "fr" ? "+ Ajouter un critère" : "+ Add criterion");
      expect(html).not.toContain("Offline · add criteria");
      expect(html).not.toContain("Hors-ligne · critères à préciser");
      expect(html).not.toContain("Needs scores");
      expect(html).not.toContain("Non notée");
    },
  );

  it("returns null for non-comparison prompts and caps comparisons at 4 options", () => {
    expect(buildDesktopCompareFallback("Mets un minuteur 10 min", "fr")).toBeNull();

    const capped = buildDesktopCompareFallback("Paris vs Lyon vs Nantes vs Bordeaux vs Lille", "fr");
    expect(capped).not.toBeNull();
    expect(capped).toContain("[o0, o1, o2, o3]");
    expect(capped).toContain('"4 options"');
    expect(capped).not.toContain("o4 =");
    expect(capped).not.toContain("Lille");
  });

  it("exposes + Add criterion in SSR even when WeightedMatrix has criteria: [] and activates persisted custom criteria & score overrides", () => {
    const emptyMatrix = [
      "root = Surface([head, board])",
      '$pick = "opt0"',
      'head = SurfaceHeader("Rent vs Buy", "2 options")',
      'board = WeightedMatrix("Comparison", $pick, [], [o0, o1])',
      'o0 = MatrixCandidate("opt0", "Rent", "", [], "", "", "", @Set($pick, "opt0"))',
      'o1 = MatrixCandidate("opt1", "Buy", "", [], "", "", "", @Set($pick, "opt1"))',
    ].join("\n");

    const enHtml = renderToStaticMarkup(
      createElement(
        FormaHostContext.Provider,
        { value: hostFor("en") },
        createElement(Renderer, { response: emptyMatrix, library: formaLibrary, isStreaming: false }),
      ),
    );
    expect(enHtml).toContain("matrix-criteria");
    expect(enHtml).toContain("+ Add criterion");

    const frHtml = renderToStaticMarkup(
      createElement(
        FormaHostContext.Provider,
        { value: hostFor("fr") },
        createElement(Renderer, { response: emptyMatrix, library: formaLibrary, isStreaming: false }),
      ),
    );
    expect(frHtml).toContain("+ Ajouter un critère");

    const readOnlyHtml = renderToStaticMarkup(
      createElement(
        FormaHostContext.Provider,
        { value: hostFor("en", true) },
        createElement(Renderer, { response: emptyMatrix, library: formaLibrary, isStreaming: false }),
      ),
    );
    expect(readOnlyHtml).not.toContain("+ Add criterion");
  });

  it("renders inline score editing, custom criterion sliders, and rename controls when editable", () => {
    const noop = () => undefined;
    const customCriteria: WeightedCriterion[] = [
      { id: "crit-1", label: "Monthly cost", weight: 60, isCustom: true },
      { id: "crit-2", label: "Flexibility", weight: 40, isCustom: true },
    ];
    const cands: WeightedCandidate[] = [
      { id: "opt0", name: "Rent", meta: "", scores: [90, 70], highlight: "", tradeoff: "" },
      { id: "opt1", name: "Buy", meta: "", scores: [50, 50], highlight: "", tradeoff: "" },
    ];
    const ctxValue: WeightedMatrixState = {
      lang: "en", criterionCount: 2, criteria: customCriteria, candidates: cands, ranked: cands,
      rankedIds: ["opt0", "opt1"], customCandidates: [], normalizedWeights: [0.6, 0.4],
      leader: { id: "opt0", name: "Rent", score: 82 }, selected: "opt0", tippingByCriterion: [[], []],
      selectedDominated: false, hoveredCriterionIndex: null, setHoveredCriterionIndex: noop,
      previewWeights: null, previewRawWeights: null, setPreviewRawWeights: noop,
      select: noop, addCandidate: noop, updateCustomCandidate: noop, removeCustomCandidate: noop,
      applyPreset: noop, registerCriterion: noop, removeCriterion: noop, registerCandidate: noop, removeCandidate: noop,
      canEdit: true, criterionLabels: {},
      resolveCandidateScores: (id, base) => resolveCandidateScores(base, id === "opt0" ? [90, 70] : undefined, 2, true),
      setCandidateScores: noop, addCustomCriterion: noop, removeCustomCriterion: noop, renameCriterion: noop,
    };
    const html = renderToStaticMarkup(
      createElement(
        WeightedMatrixContext.Provider,
        { value: ctxValue },
        createElement(CustomCriterionRow, { criterion: customCriteria[0]! }),
        createElement(WeightedAddCriterionForm),
        createElement(MatrixCandidate.component, {
          props: { id: "opt0", name: "Rent", meta: "", scores: [], highlight: "", tradeoff: "", onSelect: undefined },
          renderNode: () => null,
        }),
        createElement(MatrixCandidate.component, {
          props: { id: "opt1", name: "Buy", meta: "", scores: [], highlight: "", tradeoff: "", onSelect: undefined },
          renderNode: () => null,
        }),
      ),
    );
    expect(html).toContain("Monthly cost");
    expect(html).toContain('aria-label="Rename Monthly cost"');
    expect(html).toContain('aria-label="Remove Monthly cost"');
    expect(html).toContain("+ Add criterion");
    expect(html).toContain(">82<span");
    expect(html).toContain(">50<span");
    expect(html).toContain('aria-label="Edit Rent scores"');
    expect(html).toContain('aria-label="Edit Buy scores"');
    expect(html).toContain("matrix-score-editor");
    expect(html).toContain("forma-field-flat");
    expect(html).not.toContain("Needs scores");
  });

  it("parses persisted custom criteria, score overrides, labels, and resolves default 50 scores cleanly", () => {
    expect(parseCustomCriteria([{ id: "c1", label: " Cost ", weight: 120 }, { id: "", label: "bad" }]))
      .toEqual([{ id: "c1", label: "Cost", weight: 100 }]);
    expect(parseScoreOverrides({ opt0: [80, 60], bad: [120] })).toEqual({ opt0: [80, 60] });
    expect(parseCriterionLabels({ c0: " Monthly cost ", empty: "  " })).toEqual({ c0: "Monthly cost" });
    expect(resolveCandidateScores([], undefined, 2, true)).toEqual([50, 50]);
    expect(resolveCandidateScores([80, 60], undefined, 3, true)).toEqual([80, 60, 50]);
    expect(resolveCandidateScores([50, 50, 50], [90, 40], 3, true)).toEqual([90, 40, 50]);
    expect(resolveCandidateScores([], undefined, 2, false)).toEqual([]);
    expect(spliceScoreOverrides({ opt0: [80, 60, 40], opt1: [50] }, 1)).toEqual({ opt0: [80, 40], opt1: [50] });
  });
});

describe("buildToolStrictPrompt (SystemMonitor & DiskMap)", () => {
  it.each(["fr", "en"] as const)("documents all DiskMap focus targets and SystemMonitor metrics in %s", (lang) => {
    const diskPrompt = buildToolStrictPrompt("disk-map", lang);
    expect(diskPrompt).toContain('focus: "root" | "caches" | "downloads" | "media" | "apps"');
    expect(diskPrompt).toContain(`DiskMap("root", $stDisk, ${JSON.stringify(lang)})`);

    const sysPrompt = buildToolStrictPrompt("sys-monitor", lang);
    expect(sysPrompt).toContain('metric: "ram" | "cpu" | "gpu"');
    expect(sysPrompt).toContain(`SystemMonitor("ram", $stSystem, ${JSON.stringify(lang)})`);

    for (const focus of ["root", "caches", "downloads", "media", "apps"] as const) {
      const code = `root = Surface([sDisk])\n$stDisk = ""\nsDisk = DiskMap(${JSON.stringify(focus)}, $stDisk, ${JSON.stringify(lang)})`;
      const parsed = createParser(formaSchema, "Surface").parse(code);
      expect(parsed.meta.errors, code).toEqual([]);
      expect(parsed.meta.unresolved, code).toEqual([]);
      expect(parsed.meta.orphaned, code).toEqual([]);
    }
  });
});
