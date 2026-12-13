import { createParser, createStore, evaluateRoot, type ElementNode, type EvalContext, type EvaluationContext } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import type { LocalSource, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import { encodeSharePayload } from "@/engine/shareLink";
import { formaLibrary } from "@/openui/library";
import { dayDiff } from "@/plan/planDates";
import { criticalPath, schedulePlan } from "@/plan/planSchedule";
import { formatOverlaps, type PlanTaskSpec } from "@/plan/planTypes";
import { buildActivitySurface, parseActivitiesTable } from "./activityEngine";
import { parseFollowUpMessage, parseProjectBrief } from "./briefParser";
import { buildBriefPlanSurface, buildPlanImpactProposal, recomputePlanProposalWithParallel } from "./planImpact";
import { buildApprovedRemotePayload, buildRemoteConsentRequest, checkExportSafety } from "./privacyGate";
import { buildQuotesImpactProposal, buildQuotesSurface, computeQuotesRanking, parseQuotesTable } from "./quotesEngine";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";

const schema = formaLibrary.toJSONSchema();
const functions = Object.fromEntries(
  Object.entries(schema.functions ?? {}).flatMap(([name, spec]) => {
    const fn = formaLibrary.functions?.[name]?.fn;
    return fn ? [[name, { ...spec, fn }]] : [];
  }),
);
const isEl = (v: unknown): v is ElementNode => typeof v === "object" && v !== null && (v as { type?: unknown }).type === "element";

function parseAndEval(program: string, state: Record<string, unknown> = {}): { errors: unknown[]; nodes: ElementNode[] } {
  const parsed = createParser(schema, formaLibrary.root).parse(program);
  const errors = [...parsed.meta.errors, ...parsed.meta.unresolved, ...parsed.meta.orphaned];
  const store = createStore();
  store.initialize(state, {});
  const ctx: EvaluationContext = { getState: (n) => store.get(n), resolveRef: () => undefined, functions, actions: schema.actions };
  const root = evaluateRoot(parsed, { ctx, library: formaLibrary, store } as EvalContext);
  const nodes: ElementNode[] = [];
  const walk = (n: ElementNode) => {
    nodes.push(n);
    for (const v of Object.values(n.props)) {
      if (isEl(v)) walk(v);
      else if (Array.isArray(v)) v.filter(isEl).forEach(walk);
    }
  };
  if (root) walk(root);
  return { errors, nodes };
}

const mkSource = (id: string, title: string, text: string, extra: Partial<LocalSource> = {}): LocalSource => ({
  id, ownerWorkspaceId: "ws-1", version: 1, kind: "text", title, availability: "ready", retention: "memory",
  fingerprint: `fp-${id}`, sizeBytes: text.length, addedAt: 1, rawText: text, ...extra,
});
const mkExcerpt = (id: string, sourceId: string, text: string, selected = true, extra: Partial<SourceExcerpt> = {}): SourceExcerpt => ({
  id, sourceId, version: 1, label: id, anchor: { kind: "text", start: 0, end: text.length, quote: text }, text, selected, ...extra,
});
const LAUNCH_BRIEF = [
  "Lancement produit v2",
  "Tests du 15 au 22 mai 2027 inclus.",
  "Deux jours pour préparer le lancement après les tests.",
  "La publication a lieu le lendemain de la fin de la préparation.",
  "La publication doit attendre la fin des tests et de la préparation.",
  "Objectif de sortie le 25 mai 2027.",
].join("\n");

describe("Brief parser & Plan impact engine", () => {
  const baseSurface = buildBriefPlanSurface({ briefText: LAUNCH_BRIEF, sourceId: "src-brief", sourceTitle: "Brief", sourceVersion: 1, excerptId: "ex-brief" });

  it("parses launch brief cleanly with zero OpenUI errors and exact provenance separation", () => {
    expect(parseAndEval(baseSurface.code, baseSurface.initialState).errors).toEqual([]);
    expect([baseSurface.schedule.start, baseSurface.schedule.release, baseSurface.targetDate]).toEqual(["2027-05-15", "2027-05-25", "2027-05-25"]);
    expect(baseSurface.provenance.find((p) => p.refId === "plan:task:tests")?.origin).toBe("observed");
    const relProv = baseSurface.provenance.find((p) => p.refId === "plan:release");
    expect(relProv?.origin).toBe("calculated");
    expect(relProv?.quote).toBeUndefined();
  });

  it("matches all 15 rows of the Launch matrix (addedDays 0,1,2,3,5 x overlapDays 0,1,2)", () => {
    const matrix: Array<[number, number, string, string, string, string, string, number]> = [
      [0, 0, "2027-05-15", "2027-05-22", "2027-05-23", "2027-05-24", "2027-05-25", 0],
      [0, 1, "2027-05-15", "2027-05-22", "2027-05-22", "2027-05-23", "2027-05-24", -1],
      [0, 2, "2027-05-15", "2027-05-22", "2027-05-21", "2027-05-22", "2027-05-23", -2],
      [1, 0, "2027-05-15", "2027-05-23", "2027-05-24", "2027-05-25", "2027-05-26", 1],
      [1, 1, "2027-05-15", "2027-05-23", "2027-05-23", "2027-05-24", "2027-05-25", 0],
      [1, 2, "2027-05-15", "2027-05-23", "2027-05-22", "2027-05-23", "2027-05-24", -1],
      [2, 0, "2027-05-15", "2027-05-24", "2027-05-25", "2027-05-26", "2027-05-27", 2],
      [2, 1, "2027-05-15", "2027-05-24", "2027-05-24", "2027-05-25", "2027-05-26", 1],
      [2, 2, "2027-05-15", "2027-05-24", "2027-05-23", "2027-05-24", "2027-05-25", 0],
      [3, 0, "2027-05-15", "2027-05-25", "2027-05-26", "2027-05-27", "2027-05-28", 3],
      [3, 1, "2027-05-15", "2027-05-25", "2027-05-25", "2027-05-26", "2027-05-27", 2],
      [3, 2, "2027-05-15", "2027-05-25", "2027-05-24", "2027-05-25", "2027-05-26", 1],
      [5, 0, "2027-05-15", "2027-05-27", "2027-05-28", "2027-05-29", "2027-05-30", 5],
      [5, 1, "2027-05-15", "2027-05-27", "2027-05-27", "2027-05-28", "2027-05-29", 4],
      [5, 2, "2027-05-15", "2027-05-27", "2027-05-26", "2027-05-27", "2027-05-28", 3],
    ];
    for (const [added, ov, tS, tE, pS, pE, rel, delta] of matrix) {
      const tasks: PlanTaskSpec[] = baseSurface.parsed.tasks.map((t) =>
        t.id === "tests" ? { ...t, days: 8 + added } : t.id === "preparation" ? { ...t, overlaps: ov > 0 ? { tests: ov } : {} } : t,
      );
      const res = schedulePlan("2027-05-15", tasks);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.schedule.byId.get("tests")).toMatchObject({ start: tS, end: tE });
      expect(res.schedule.byId.get("preparation")).toMatchObject({ start: pS, end: pE });
      expect(res.schedule.release).toBe(rel);
      expect(dayDiff("2027-05-25", res.schedule.release)).toBe(delta);
    }
  });

  it("simulates +2d delay, toggles parallel (27 mai <-> 25 mai), preserves pre-checked undo, and enforces idempotency", () => {
    const msg = "Il nous faut deux jours de tests en plus.";
    const src = mkSource("src-delay", "Message", msg);
    const ex = mkExcerpt("ex-delay", src.id, msg);
    const prop = buildPlanImpactProposal({
      workspaceId: "ws-1", requestId: "r1", baseRevision: 1, currentCode: baseSurface.code,
      currentState: baseSurface.initialState, source: src, excerpt: ex, targetDate: "2027-05-25", appliedFingerprints: [],
    });
    expect(prop?.planAfter?.release).toBe("2027-05-27");
    const withParallel = recomputePlanProposalWithParallel(prop!, baseSurface.code, baseSurface.initialState, true);
    expect(withParallel.planAfter?.release).toBe("2027-05-25");
    expect(withParallel.stateChanges).toMatchObject({ $dTests: 10, $oPreparation: "tests:2" });
    expect(withParallel.addedProvenance.some((p) => p.origin === "user")).toBe(true);

    const preProp = buildPlanImpactProposal({
      workspaceId: "ws-1", requestId: "r2", baseRevision: 2, currentCode: baseSurface.code,
      currentState: { ...baseSurface.initialState, $oPreparation: formatOverlaps({ tests: 2 }) },
      source: src, excerpt: ex, targetDate: "2027-05-25", appliedFingerprints: [],
    });
    expect(preProp?.planBefore?.release).toBe("2027-05-23");
    expect(preProp?.parallelOption?.previousOverlapDays).toBe(2);
    expect(preProp?.planBefore?.tasks.find((t) => t.id === "tests")?.days).toBe(8);
    const dup = buildPlanImpactProposal({ workspaceId: "ws-1", requestId: "r3", baseRevision: 3, currentCode: baseSurface.code, currentState: { ...baseSurface.initialState, $dTests: 10 }, source: src, excerpt: ex, targetDate: "2027-05-25", appliedFingerprints: [src.fingerprint] });
    expect(dup).toMatchObject({ alreadyApplied: true, stateChanges: {} });
  });

  it("handles leap year 2028-02-28 (+1d -> 2028-03-05) and English follow-up (+3d -> May 28 / May 26 parallel)", () => {
    const leapBrief = "Concert\nRépétitions du 28 février 2028 au 1er mars 2028 inclus. Le montage dure 2 jours. La diffusion a lieu le lendemain. Il faut finalement ajouter un jour de répétitions.";
    expect(parseProjectBrief(leapBrief).inlineFollowUp).toMatchObject({ kind: "delay", taskId: "repetitions", deltaDays: 1 });
    const leapSurface = buildBriefPlanSurface({ briefText: leapBrief, sourceId: "s-leap", sourceTitle: "Leap", sourceVersion: 1, excerptId: "e-leap" });
    expect(leapSurface.schedule.release).toBe("2028-03-04");
    const leapSrc = mkSource("s-lf", "Note", "Il faut finalement ajouter un jour de répétitions.");
    const leapProp = buildPlanImpactProposal({ workspaceId: "ws-leap", requestId: "r-leap", baseRevision: 1, currentCode: leapSurface.code, currentState: leapSurface.initialState, source: leapSrc, excerpt: mkExcerpt("e-lf", leapSrc.id, leapSrc.rawText!), appliedFingerprints: [] });
    expect(leapProp?.planAfter?.release).toBe("2028-03-05");

    const enMsg = "Mobile regression. Testing needs three extra days. Can we still ship on May 25?";
    const enSrc = mkSource("s-en", "Slack", enMsg);
    const enProp = buildPlanImpactProposal({ workspaceId: "ws-1", requestId: "r-en", baseRevision: 1, currentCode: baseSurface.code, currentState: baseSurface.initialState, source: enSrc, excerpt: mkExcerpt("e-en", enSrc.id, enMsg), appliedFingerprints: [] });
    expect(enProp?.planAfter).toMatchObject({ release: "2027-05-28", targetDate: "2027-05-25" });
    expect(recomputePlanProposalWithParallel(enProp!, baseSurface.code, baseSurface.initialState, true).planAfter?.release).toBe("2027-05-26");
  });

  it("handles 6-task DAG (tied critical paths, cycles, invalid overlap), ambiguity, and date contradiction", () => {
    const tasks: PlanTaskSpec[] = [
      { id: "arch", name: "Architecture", days: 3, after: [], status: "todo", icon: "scan", fixed: false },
      { id: "be", name: "Backend", days: 5, after: ["arch"], status: "todo", icon: "box", fixed: false },
      { id: "fe", name: "Frontend", days: 5, after: ["arch"], status: "todo", icon: "box", fixed: false },
      { id: "docs", name: "Docs", days: 2, after: ["arch"], status: "todo", icon: "pen-line", fixed: false },
      { id: "integ", name: "Integration", days: 2, after: ["be", "fe"], status: "todo", icon: "flask-conical", fixed: false },
      { id: "ship", name: "Ship", days: 1, after: ["integ", "docs"], status: "todo", icon: "flag", fixed: true },
    ];
    const ok = schedulePlan("2027-06-01", tasks);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const crit = criticalPath(ok.schedule);
      expect(crit.has("be") && crit.has("fe") && crit.has("integ") && !crit.has("docs")).toBe(true);
    }
    expect(schedulePlan("2027-06-01", [
      { id: "a", name: "A", days: 2, after: ["b"], status: "todo", icon: "box", fixed: false },
      { id: "b", name: "B", days: 2, after: ["a"], status: "todo", icon: "box", fixed: false },
    ]).ok).toBe(false);
    expect(schedulePlan("2027-06-01", [
      { id: "a", name: "A", days: 2, after: [], status: "todo", icon: "box", fixed: false },
      { id: "b", name: "B", days: 1, after: ["a"], status: "todo", icon: "flag", fixed: true, overlaps: { a: 1 } },
    ]).ok).toBe(false);

    const amb = parseFollowUpMessage("Il faudra probablement deux ou trois jours de plus, sur les tests ou sur la préparation. À confirmer.", baseSurface.parsed.tasks);
    expect(amb.kind).toBe("ambiguous");
    if (amb.kind === "ambiguous") {
      expect(amb.candidateDeltas).toEqual([2, 3]);
      expect(amb.candidateTasks.map((t) => t.id)).toEqual(["tests", "preparation"]);
    }
    const contra = parseFollowUpMessage("Le dernier compte rendu annonce une fin des tests le 24 mai 2027. Le tableau indique le 23 mai 2027. Lequel est à jour ?", baseSurface.parsed.tasks, { startDate: "2027-05-15", lang: "fr" });
    expect(contra.kind).toBe("contradiction");
    if (contra.kind === "contradiction") expect(contra.candidateDates.map((d) => d.iso)).toEqual(["2027-05-24", "2027-05-23"]);
  });
});

describe("Quotes engine (exact integer cents & OpenUI)", () => {
  const headers = ["Fournisseur", "Base", "Livraison", "Installation", "Délai", "Note interne"];
  const rows = [
    ["Studio", "980,50 €", "70 €", "85 €", "6", "CANARI-CSV-642"],
    ["Atelier", "1 020,50 €", "60 €", "90 €", "5", "confidentiel"],
    ["Collectif", "1 100 €", "45 €", "80 €", "3", "interne"],
  ];

  it("computes exact cent totals, filters by delay, flips winner after +80 €, handles missing cells & reordered columns", () => {
    const table = parseQuotesTable(headers, rows, [0, 1, 2, 3, 4], "src-q", "Devis.csv", 1, "fr");
    expect(table.offers.map((o) => o.totalCents)).toEqual([113550, 117050, 122500]);
    expect(computeQuotesRanking(table.offers, false, 6).winner?.name).toBe("Studio");
    expect(computeQuotesRanking(table.offers, true, 5).winner?.name).toBe("Atelier");
    expect(computeQuotesRanking(table.offers, true, 2).winner).toBeNull();

    const surface = buildQuotesSurface({ table, lang: "fr" });
    expect(parseAndEval(surface.code, surface.initialState).errors).toEqual([]);
    expect(surface.code).not.toContain("CANARI-CSV-642");

    const upd = "Le fournisseur Studio ajoute 80 € de livraison. Les frais d’installation restent inchangés.";
    const src = mkSource("src-qupd", "Mail", upd);
    const prop = buildQuotesImpactProposal({
      workspaceId: "ws-q", requestId: "rq-1", baseRevision: 1, currentCode: surface.code,
      currentState: surface.initialState, table, source: src, excerpt: mkExcerpt("ex-qupd", src.id, upd), lang: "fr", appliedFingerprints: [],
    });
    expect(prop?.quotesAfter?.winner).toBe("Atelier");
    expect(prop?.quotesAfter?.gapCents).toBe(4500);
    expect(prop?.quotesAfter?.offers.find((o) => o.name === "Studio")?.totalCents).toBe(121550);
    expect(prop?.stateChanges.$q0_1).toBe(15000);
    const liveEval = parseAndEval(surface.code, { ...surface.initialState, ...prop!.stateChanges });
    expect(liveEval.nodes.find((n) => n.typeName === "MetricTile" && n.props.label === "Meilleure offre")?.props.value).toBe("Atelier");
    expect(liveEval.nodes.find((n) => n.typeName === "MetricTile" && n.props.label === "Écart au 2e")?.props.value).toBe("45\u00a0€");

    const custom = parseQuotesTable(["Lead time", "Shipping", "Vendor", "Hardware"], [
      ["4 days", "$50.00", "Northwind", "$400.00"],
      ["2 days", "", "Contoso", "$100.00"],
    ], [0, 1, 2, 3], "s-c", "Custom.csv", 1, "en");
    expect(custom.offers[1]?.cells[0]?.cents).toBeNull();
    expect(custom.offers[1]?.totalCents).toBeNull();
    expect(computeQuotesRanking(custom.offers, false, 10).winner?.name).toBe("Northwind");
  });
});

describe("Activity engine, Privacy gate & Source dispatcher", () => {
  it("tracks activity minutes reactively without any financial chart", () => {
    const acts = parseActivitiesTable(
      ["Activité", "Durée en minutes", "Statut"],
      [["Course", "35", "Terminé"], ["Mobilité", "15", "Terminé"], ["Endurance", "50", "À faire"], ["Repos", "0", "À faire"]],
      [0, 1, 2], "src-act", "Seances.csv", 1,
    );
    const surface = buildActivitySurface({ activities: acts, lang: "fr", sourceId: "src-act", sourceTitle: "Seances.csv" });
    expect(surface.code).not.toContain("ProjectionChart");
    const before = parseAndEval(surface.code, surface.initialState);
    expect(before.errors).toEqual([]);
    const tile = (nodes: ElementNode[], label: string) => nodes.find((n) => n.typeName === "MetricTile" && n.props.label === label)?.props.value;
    expect(tile(before.nodes, "Progression")).toBe("50 / 100 min");
    expect(before.nodes.find((n) => n.typeName === "MetricTile" && n.props.label === "Progression")?.props.delta).toBe("50 min jusqu’à l’objectif · 50 min de séances à faire");

    const after = parseAndEval(surface.code, { ...surface.initialState, $a2: true });
    expect(tile(after.nodes, "Progression")).toBe("100 / 100 min");
    expect(after.nodes.find((n) => n.typeName === "MetricTile" && n.props.label === "Progression")?.props.delta).toBe("0 min jusqu’à l’objectif · 0 min de séances à faire");
    const find = (state:Record<string,unknown>) => {
      const viewed = parseAndEval(surface.code,{...surface.initialState,...state});
      expect(viewed.errors).toEqual([]);
      return viewed.nodes.find((n) => n.typeName === "MetricTile" && n.props.label === "Progression")?.props.delta;
    };
    expect(find({$a2:true,$goalMin:120})).toBe("20 min jusqu’à l’objectif · 0 min de séances à faire");
    expect(find({$goalMin:40})).toBe("0 min jusqu’à l’objectif · 50 min de séances à faire");
    expect(surface.initialState.$a3).toBe(false);
  });

  it("blocks excluded canary tokens in remote consent, plain exports & compressed #forma= share links, and dispatches domains", async () => {
    const csvSrc = mkSource("s-csv", "Devis.csv", "", { kind: "csv", csvHeaders: ["Offre", "Prix", "Secret"], csvRows: [["A", "100 €", "CANARI-CSV-642"]] });
    const txtSrc = mkSource("s-txt", "Notes.txt", "Public\nCANARI-LOCAL-781");
    const excerpts: SourceExcerpt[] = [
      mkExcerpt("e-pub", txtSrc.id, "Public brief", true),
      mkExcerpt("e-priv", txtSrc.id, "Confidentiel: CANARI-LOCAL-781", false),
      mkExcerpt("e-csv", csvSrc.id, "Offre, Prix", true, { includedColumns: [0, 1] }),
    ];
    const consent = buildRemoteConsentRequest({ workspaceId: "ws-1", destination: "OpenUI", actionLabel: "Generate", prompt: "Compare", sources: [txtSrc, csvSrc], excerpts });
    const payload = buildApprovedRemotePayload(consent);
    expect(payload).not.toContain("CANARI-LOCAL-781");
    expect(payload).not.toContain("CANARI-CSV-642");

    const record: WorkspaceContextRecord = {
      workspaceId: "ws-1", revision: 1, sources: [txtSrc, csvSrc], excerpts, facts: [], provenance: {},
      appliedFingerprints: [], hasPrivateSources: true, updatedAt: 1,
    };
    const plainLeak = checkExportSafety({ content: "Summary CANARI-LOCAL-781 and CANARI-CSV-642", record });
    expect(plainLeak.allowed).toBe(false);
    expect(plainLeak.leakedTokens).toEqual(expect.arrayContaining(["CANARI-LOCAL-781", "CANARI-CSV-642"]));

    const leakedToken = await encodeSharePayload({ title: "Leak", scenarioId: "live", code: 'root = Surface([SurfaceHeader("CANARI-LOCAL-781")])' });
    const shareCheck = checkExportSafety({ content: `https://forma.app/#forma=${leakedToken}`, record });
    expect(shareCheck.allowed).toBe(false);
    expect(shareCheck.leakedTokens).toContain("CANARI-LOCAL-781");
    expect(checkExportSafety({ content: "Clean summary", record })).toMatchObject({ allowed: true });

    const briefRes = analyzeSourcesForWorkspace({ workspaceId: "ws-1", requestId: "req-1", sources: [mkSource("b", "Brief.txt", LAUNCH_BRIEF)], excerpts: [mkExcerpt("eb", "b", LAUNCH_BRIEF)] });
    expect(briefRes).toMatchObject({ mode: "create", domain: "brief" });
    const quoteRes = analyzeSourcesForWorkspace({ workspaceId: "ws-2", requestId: "req-2", sources: [csvSrc], excerpts: [excerpts[2]!] });
    expect(quoteRes).toMatchObject({ mode: "create", domain: "quotes" });
  });
});
