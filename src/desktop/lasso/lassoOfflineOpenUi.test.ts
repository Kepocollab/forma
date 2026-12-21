import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { formaLibrary } from "@/openui/library";
import { extractDomBlocksInRect } from "./lassoDomCapture";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import type { LassoExtractedBlock, LassoRegionCapture } from "./lassoTypes";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

function makeRegion(id: string, lines: readonly string[], title?: string): LassoRegionCapture {
  const textBlocks = lines.map((text, i) => ({ id: `b${i + 1}`, text, rect: { x: 20, y: 20 + i * 28, w: 320, h: 24 } }));
  return {
    id, rect: { x: 10, y: 10, w: 360, h: Math.max(80, lines.length * 32) }, points: [], textBlocks,
    textSummary: textBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"), maskedCount: 0, privateHit: false, sourceKind: "dom",
    windowMeta: { app: "Explorer", ...(title ? { title } : {}) },
  };
}

function assertValidOpenUi(code: string): void {
  const check = validateOpenUiProgram(code), parsed = parser.parse(code);
  expect(check.errors).toEqual([]); expect(check.ok).toBe(true);
  expect(parsed.meta.errors).toEqual([]); expect(parsed.meta.unresolved).toEqual([]); expect(parsed.meta.orphaned).toEqual([]);
  expect(parsed.root?.typeName).toBe("Surface");
}

describe("lassoOfflineOpenUi: Single Lasso structural hierarchy (A-G)", () => {
  it("A. extracts itemized money lists into BudgetSplit with exact 6th-arg amounts", () => {
    const r = makeRegion("r1", ["Design sprint: 450 €", "Cloud hosting: 49 €", "Support: 18,50 €", "Total: 517,50 €"], "Facture #41");
    const code = extractLassoLocalOpenUi([r], "fr");
    assertValidOpenUi(code);
    expect(code).toContain("BudgetSplit(");
    expect(code).toContain("BudgetSlice(");
    expect(code).toContain(", 450)");
    expect(code).toContain(", 49)");
    expect(code).toContain(", 18.5)");
    expect(code.match(/BudgetSlice\(/g)).toHaveLength(3);
    expect(code).not.toContain(', 517.5)');
  });

  it("B. extracts structured tabular rows (>= 3 cols incl. currencies) into DataTable and 2-row benchmarks into AxisCompare", () => {
    const r = makeRegion("r1", ["Service | Region | Owner", "API | EU-West | Alice", "Worker | US-East | Bob"], "Services");
    const code = extractLassoLocalOpenUi([r], "en");
    assertValidOpenUi(code);
    expect(code).toContain("DataTable(");
    expect(code).toContain('DataTable("Table"');
    expect(code).toContain("TableRow(");
    expect(code).toContain('"API"');

    // 2-row numeric benchmarks route to a live 1×2 AxisCompare diptych instead of a static table.
    const bench2 = makeRegion("r1", ["Model | Latency | Accuracy", "Alpha | 42 ms | 94%", "Beta | 61 ms | 91%"], "Benchmarks");
    const bench2Code = extractLassoLocalOpenUi([bench2], "en");
    assertValidOpenUi(bench2Code);
    expect(bench2Code).toContain("AxisCompare(");
    expect(bench2Code).toContain('"Alpha"');
    expect(bench2Code).toContain('"Beta"');

    // Multi-column CSV with currencies stays a DataTable instead of mangling labels in BudgetSplit.
    const csv = makeRegion("r1", ["Poste, Prévu, Réel", "Hébergement, 120 €, 118 €", "Support, 49 €, 45 €"], "Budget CSV");
    const csvCode = extractLassoLocalOpenUi([csv], "fr");
    assertValidOpenUi(csvCode);
    expect(csvCode).toContain("DataTable(");
    expect(csvCode).toContain('DataTable("Tableau"');
    expect(csvCode).not.toContain("BudgetSplit(");
  });

  it("C. routes multi-date schedules to TimelineBoard and never duplicates desktop tools (CountdownBlock/LeaveWhen/KitchenTimer)", () => {
    const timeline = extractLassoLocalOpenUi(
      [makeRegion("r1", ["2026-09-01 Kickoff", "2026-10-15 Beta", "2026-11-30 Release"], "Roadmap")],
      "en",
    );
    assertValidOpenUi(timeline);
    expect(timeline).toContain("TimelineBoard(");
    expect(timeline).toContain("TimelineItem(");

    const singleDate = extractLassoLocalOpenUi([makeRegion("r1", ["Lancement: 2027-03-15"], "Jalons")], "fr");
    assertValidOpenUi(singleDate);
    expect(singleDate).not.toContain("CountdownBlock(");
    expect(singleDate).toContain("2027-03-15");

    const leave = extractLassoLocalOpenUi([makeRegion("r1", ["Train gare 09:30 trajet à pied"], "Départ")], "fr");
    assertValidOpenUi(leave);
    expect(leave).not.toContain("LeaveWhen(");

    const timer = extractLassoLocalOpenUi([makeRegion("r1", ["Infusion thé vert 8 min"], "Thé")], "fr");
    assertValidOpenUi(timer);
    expect(timer).not.toContain("KitchenTimer(");
  });

  it("D. splits a single monetary amount + percentage rate into BudgetSplit", () => {
    const r = makeRegion("r1", ["Montant HT: 1 200 €", "TVA applicable: 20%"], "Devis");
    const code = extractLassoLocalOpenUi([r], "fr");
    assertValidOpenUi(code);
    expect(code).toContain("BudgetSplit(");
    expect(code).toContain(", 240)");
    expect(code).toContain(", 960)");
  });

  it("E & F & G. handles checklists, free prose notebooks, and empty visual fallback", () => {
    const checklist = extractLassoLocalOpenUi(
      [makeRegion("r1", ["- Vérifier contraste AA", "- Tester clavier Tab", "- Relire le diff"], "Revue")],
      "fr",
    );
    assertValidOpenUi(checklist);
    expect(checklist).toContain("ChecklistBoard(");
    expect(checklist).toContain("CheckItem(");

    const proseFallback = extractLassoLocalOpenUi(
      [makeRegion("r1", ["Synthèse éditoriale sur la lisibilité des surfaces rapides et sans encombrement visuel."], "Note")],
      "fr",
    );
    assertValidOpenUi(proseFallback);
    expect(proseFallback).toContain("OutilFallback(");
    expect(proseFallback).not.toContain("NotebookBoard(");

    const fallback = extractLassoLocalOpenUi([makeRegion("r1", [])], "en");
    assertValidOpenUi(fallback);
    expect(fallback).toContain("OutilFallback(");

    const singleCell = extractLassoLocalOpenUi([makeRegion("r1", ["480"], "Budget_Q4.csv")], "en");
    assertValidOpenUi(singleCell);
    expect(singleCell).toContain("SurfaceHeader(");
    expect(singleCell).toContain("MetricStrip(");
    expect(singleCell).toContain('MetricTile("Value", "480")');
    expect(singleCell).not.toContain("OutilFallback(");
  });
});

describe("lassoOfflineOpenUi: Double Lasso cross-extraction & XSS safety", () => {
  it("combines same-currency additive amounts from two regions into BudgetSplit", () => {
    const r1 = makeRegion("r1", ["Design: 450 €", "Audit: 150 €"], "Lot A");
    const r2 = makeRegion("r2", ["Hébergement: 60 €", "Support: 40 €"], "Lot B");
    const code = extractLassoLocalOpenUi([r1, r2], "fr");
    assertValidOpenUi(code);
    expect(code).toContain("BudgetSplit(");
    expect(code).toContain("700");
  });

  it("builds a fair WeightedMatrix (50/50 non-numeric, deduped criteria, exact highlights)", () => {
    const r1 = makeRegion("r1", ["Notes: Soleil", "Prix: 950 €", "Prix: 950 €", "Surface: 42 m2", "Quartier: Calme"], "Studio Nord");
    const r2 = makeRegion("r2", ["Extra: Balcon", "Prix: 820 €", "Surface: 34 m2", "Quartier: Animé"], "Studio Sud");
    const code = extractLassoLocalOpenUi([r1, r2], "fr");
    assertValidOpenUi(code);
    expect(code).toContain("WeightedMatrix(");
    expect(code).toContain('$pick = ""');
    expect(code).toContain("Studio Nord");
    expect(code).toContain("Studio Sud");
    expect(code).not.toContain("Option 1");
    // Deduplicated criteria: 3 unique criteria (Prix, Surface, Quartier), never duplicate Prix.
    expect(code.match(/MatrixCriterion\(/g)).toHaveLength(3);
    // Non-numeric shared criterion (Quartier) gets neutral 50 vs 50 (never biased 65 vs 60).
    expect(code).toContain(", 50]");
    expect(code).not.toContain(", 65]");
    expect(code).not.toContain(", 60]");
    // Highlights come from shared criteria (Prix), never unrelated non-shared first line (Notes/Extra).
    expect(code).toContain('"Prix: 950 €"');
    expect(code).toContain('"Prix: 820 €"');
    expect(code).not.toContain("Soleil");
  });

  it("falls back to clean 2-col cross DataTable (zero r1/r2 leak) and strips XSS payloads", () => {
    const r1 = makeRegion("r1", ["Point alpha <script>alert(1)</script>", "Point beta"], "Doc A");
    const r2 = makeRegion("r2", ["Point gamma", "Point delta"], "Doc B");
    const code = extractLassoLocalOpenUi([r1, r2], "en");
    assertValidOpenUi(code);
    expect(code).toContain("DataTable(");
    expect(code).toContain('["Region", "Item"]');
    expect(code).not.toContain('"r1"');
    expect(code).not.toContain('"r2"');
    expect(code).not.toContain("<script>");
  });
});

describe("lassoOfflineOpenUi + lassoDomCapture: Budget_Q4.csv <table> zero-key path", () => {
  const Q4_ROWS: readonly (readonly string[])[] = [
    ["Catégorie", "Prévu (€)", "Réel (€)", "Écart"],
    ["Hébergement", "120", "118", "-2"], ["Design", "480", "520", "+40"], ["Polices", "90", "90", "0"],
    ["Outils", "140", "135", "-5"], ["Divers", "60", "42", "-18"], ["Total", "890", "905", "+15"],
  ];
  const COL_X = [20, 160, 260, 360] as const, COL_W = [130, 90, 90, 70] as const;

  function makeTableDoc(rows: readonly (readonly string[])[]): Document {
    const body = { tagName: "BODY", parentElement: null, matches: () => false, querySelectorAll: () => [] };
    const textNodes: Array<{ nodeType: 3; textContent: string; parentElement: Element }> = [];
    rows.forEach((cells, r) => {
      const tr = { tagName: "TR", parentElement: body, matches: () => false };
      cells.forEach((text, c) => {
        const x = COL_X[c] ?? 20 + c * 100, y = 40 + r * 28, w = COL_W[c] ?? 90, h = 24;
        const cellEl = {
          tagName: r === 0 ? "TH" : "TD", parentElement: tr, getAttribute: () => null, matches: () => false,
          closest: (sel: string) => (sel.includes("tr") ? tr : null),
          getBoundingClientRect: () => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }),
        } as unknown as Element;
        textNodes.push({ nodeType: 3, textContent: text, parentElement: cellEl });
      });
    });
    return { body, createTreeWalker: () => { let i = 0; return { nextNode: () => textNodes[i++] ?? null }; } } as unknown as Document;
  }

  function assertBudgetQ4DataTable(code: string): void {
    assertValidOpenUi(code);
    expect(code).toContain("DataTable(");
    expect(code).toContain("MetricStrip(");
    expect(code).not.toContain("ChecklistBoard(");
    expect(code).toContain('MetricTile("Prévu", "890 €")');
    expect(code).toContain('MetricTile("Réel", "905 €")');
    expect(code).toContain('MetricTile("Écart", "+15 €")');
    expect(code).toContain('TableRow("row0", ["Hébergement", "120", "118", "-2"])');
    expect(code).not.toContain("1780");
  }

  it("groups DOM <table> cells into \\t rows and emits DataTable + MetricStrip with exact € totals", () => {
    const captured = extractDomBlocksInRect({ x: 10, y: 20, w: 440, h: 240 }, { root: makeTableDoc(Q4_ROWS), includeImage: false });
    expect(captured.textBlocks).toHaveLength(7);
    expect(captured.textBlocks[0]!.role).toBe("row");
    expect(captured.textBlocks[0]!.text).toBe("Catégorie\tPrévu (€)\tRéel (€)\tÉcart");
    expect(captured.textBlocks[1]!.text).toBe("Hébergement\t120\t118\t-2");
    expect(captured.textBlocks[0]!.rect).toEqual({ x: 20, y: 40, w: 410, h: 24 });
    assertBudgetQ4DataTable(extractLassoLocalOpenUi([{ ...captured, windowMeta: { app: "Explorer", title: "Budget_Q4.csv" } }], "fr"));
  });

  it("reconstructs unmerged per-cell blocks (AX/Win32) into DataTable + MetricStrip or 2-col BudgetSplit", () => {
    const cellBlocks: LassoExtractedBlock[] = Q4_ROWS.flatMap((cells, r) =>
      cells.map((text, c) => ({ id: `b${r * 4 + c + 1}`, text, role: "cell", rect: { x: COL_X[c]!, y: 40 + r * 28, w: COL_W[c]!, h: 24 } })),
    );
    const axRegion: LassoRegionCapture = {
      id: "r1", rect: { x: 10, y: 20, w: 440, h: 240 }, points: [], textBlocks: cellBlocks,
      textSummary: cellBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"),
      maskedCount: 0, privateHit: false, sourceKind: "native-ax", windowMeta: { app: "Explorer", title: "Budget_Q4.csv" },
    };
    assertBudgetQ4DataTable(extractLassoLocalOpenUi([axRegion], "fr"));

    // 2-column table with header currency propagates ($) into interactive BudgetSplit.
    const splitCode = extractLassoLocalOpenUi([makeRegion("r1", ["Category\tBudget ($)", "Hosting\t120", "Design\t480", "Total\t600"], "Q4 Split")], "en");
    assertValidOpenUi(splitCode);
    expect(splitCode).toContain("BudgetSplit(");
    expect(splitCode).not.toContain("ChecklistBoard(");
    expect(splitCode).toContain('"$600"');
    expect(splitCode).toContain(", 120)");
    expect(splitCode).toContain(", 480)");
  });
});

describe("lassoOfflineOpenUi R043 & R044 hardening", () => {
  it("routes English comma dates (May 15, 2026) to TimelineBoard/CountdownBlock without summing years", () => {
    const milestones = extractLassoLocalOpenUi([makeRegion("r1", ["Kickoff: May 15, 2026", "Beta: June 20, 2026", "Launch: July 10, 2026"], "Roadmap")], "en");
    assertValidOpenUi(milestones);
    expect(milestones).toContain("TimelineBoard("); expect(milestones).toContain('"2026-05-15"');
    expect(milestones).not.toContain("DataTable("); expect(milestones).not.toContain("6078");

    const commaDated = extractLassoLocalOpenUi([makeRegion("r1", ["Kickoff, May 15, 2026", "Beta, June 20, 2026"], "Dates")], "en");
    assertValidOpenUi(commaDated);
    expect(commaDated).toContain("TimelineBoard("); expect(commaDated).not.toContain("DataTable(");

    const singleDate = extractLassoLocalOpenUi([makeRegion("r1", ["Launch: May 15, 2026"], "Deadline")], "en");
    assertValidOpenUi(singleDate);
    expect(singleDate).not.toContain("CountdownBlock("); expect(singleDate).toContain("2026-05-15"); expect(singleDate).not.toContain("6078");
  });

  it("routes semicolon code & comma bullets to ChecklistBoard and comma prose to honest fallback (never NotebookBoard)", () => {
    const snippet = extractLassoLocalOpenUi([makeRegion("r1", ["const x = 1;", "const y = 2;", "return x + y;"], "Snippet")], "en");
    assertValidOpenUi(snippet);
    expect(snippet).toContain("ChecklistBoard("); expect(snippet).not.toContain("DataTable("); expect(snippet).not.toContain("Col 2");

    const bullets = extractLassoLocalOpenUi([makeRegion("r1", ["- Acheter pain, lait et café", "- Appeler Marie, Paul et Lucas", "- Préparer démo, slides et script"], "Actions")], "fr");
    assertValidOpenUi(bullets);
    expect(bullets).toContain("ChecklistBoard("); expect(bullets).not.toContain("DataTable(");

    const prose = extractLassoLocalOpenUi([makeRegion("r1", [
      "Forma transforme chaque capture en interface vivante, sans jamais encombrer l'écran de longs textes statiques.",
      "Chaque réglage reste directement manipulable, avec une lisibilité constante en mode clair comme sombre.",
      "Pour finir proprement, nous vérifions les contrastes et la fluidité sur chaque écran.",
    ], "Notes")], "fr");
    assertValidOpenUi(prose);
    expect(prose).toContain("OutilFallback("); expect(prose).not.toContain("NotebookBoard(");
    expect(prose).not.toContain("DataTable("); expect(prose).not.toContain("ChecklistBoard(");
  });

  it("propagates € and + on accented Écart with Q4 (€)/2026/Phase 1 headers and rejects pure-numeric headers", () => {
    const q4 = extractLassoLocalOpenUi([makeRegion("r1", ["Poste\tQ4 (€)\tÉcart", "Cloud\t120\t15", "Design\t480\t5"], "Budget_Q4.csv")], "fr");
    assertValidOpenUi(q4);
    expect(q4).toContain("DataTable("); expect(q4).toContain("MetricStrip(");
    expect(q4).toContain('MetricTile("Q4", "600 €")'); expect(q4).toContain('MetricTile("Écart", "+20 €")');

    const period = extractLassoLocalOpenUi([makeRegion("r1", ["Poste\t2026\tPhase 1", "Cloud\t120\t80", "Design\t480\t90"], "Plan")], "fr");
    assertValidOpenUi(period);
    expect(period).toContain('["Poste", "2026", "Phase 1"]');

    const pureNum = extractLassoLocalOpenUi([makeRegion("r1", ["120\t240\t360", "150\t300\t450"], "Numbers")], "en");
    assertValidOpenUi(pureNum);
    expect(pureNum).toContain('["Col 1", "Col 2", "Col 3"]');
  });
});
