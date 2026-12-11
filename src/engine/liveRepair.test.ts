import { createParser } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { extractOpenUiProgram } from "./liveShared";
import { DESTRUCTIVE_PATCH_MESSAGE, PATCH_MODE_ADDENDUM, countStatements, extractRootChildren, guardDestructivePatch, normalizeOpenUiSyntax, sanitizeOpenUiOutput, validateOpenUiProgram } from "./liveRepair";
import { hasRenderableSurface, hasUsableProgram } from "./transport";

const BASE_SURFACE = `$pick = "lisbon"
root = Surface([head, matrix])
head = SurfaceHeader("Cities", "3 cities")
matrix = WeightedMatrix("Score by priority", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin])
cCost = MatrixCriterion("cost", "Monthly cost", 50)
cTz = MatrixCriterion("tz", "Timezone", 50)
mLisbon = MatrixCandidate("lisbon", "Lisbon", "UTC+0", [80, 85], "Sun and walkability", "Summer crowds", "Balanced")
mTokyo = MatrixCandidate("tokyo", "Tokyo", "UTC+9", [70, 60], "Transit and safety", "Timezone distance", "Fastest")
mBerlin = MatrixCandidate("berlin", "Berlin", "UTC+1", [75, 90], "Rail and tech scene", "Grey winters", "Hub")`;

// Faithful replay of the real OpenUI Gateway Refine payload captured live:
// envelope marker first, markers glued after a statement and before the next.
const RECORDED_REFINE_PATCH = `]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
head = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")
matrix = WeightedMatrix("Score by priority", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin, mAmsterdam])
mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam", "UTC+1", [56, 92], "Bikeable canals, fluent English", "High housing costs", "Best transit")]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
]]>openui:endhead = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")`;

// Faithful replay of a real Gateway New payload: envelope + fence + end marker.
const RECORDED_NEW_PAYLOAD = `]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
\`\`\`openui-lang
${BASE_SURFACE}
\`\`\`
]]>openui:end`;

describe("sanitizeOpenUiOutput (Gateway envelope)", () => {
  it("strips envelope markers glued to statements without losing any statement", () => {
    const clean = sanitizeOpenUiOutput(RECORDED_REFINE_PATCH);
    expect(clean).not.toContain("]]>");
    expect(clean).not.toContain("openui:");
    expect(clean).not.toContain("<![CDATA[");
    expect(clean).toContain('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam", "UTC+1", [56, 92], "Bikeable canals, fluent English", "High housing costs", "Best transit")');
    expect(clean).toContain('head = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")');
    expect(clean).toContain("mAmsterdam]");
  });

  it("removes markers split across the stream and CDATA wrappers", () => {
    const wrapped = `<![CDATA[head = SurfaceHeader("Cities", "3 cities")\n]]>openui:end`;
    const clean = sanitizeOpenUiOutput(wrapped);
    expect(clean).not.toContain("]]>");
    expect(clean).not.toContain("CDATA");
    expect(clean).toContain('head = SurfaceHeader("Cities", "3 cities")');
  });

  it("treats an envelope-only streaming chunk as no program yet", () => {
    const envelopeOnly = "]]>openui:content?thesys=true&libraryVersion=forma-slow-burn";
    expect(extractOpenUiProgram(envelopeOnly)).toBe("");
    expect(hasUsableProgram(sanitizeOpenUiOutput(envelopeOnly))).toBe(false);
    expect(hasUsableProgram(envelopeOnly)).toBe(false);
  });
});

describe("hasRenderableSurface (LOT 26 empty-box gate)", () => {
  it("rejects a lone $var line (the 420px empty box) and partial programs", () => {
    expect(hasRenderableSurface("$monthly = 9800")).toBe(false);
    expect(hasRenderableSurface('root = Surface([head])')).toBe(false);
    expect(hasRenderableSurface('head = SurfaceHeader("Runway", "Plan")')).toBe(false);
    expect(hasRenderableSurface("")).toBe(false);
  });

  it("accepts root Surface with a header or metric child, spacing tolerant", () => {
    expect(hasRenderableSurface(BASE_SURFACE)).toBe(true);
    expect(hasRenderableSurface('root=Surface([m])\nm = MetricStrip([t])')).toBe(true);
  });

  it("keeps hasUsableProgram semantics for transport callers", () => {
    expect(hasUsableProgram("$monthly = 9800")).toBe(true);
    expect(hasUsableProgram(BASE_SURFACE)).toBe(true);
  });
});

describe("recorded Gateway Refine payload (first pass, no retry)", () => {
  it("mergeStatements + createParser reach zero errors after sanitizing", () => {
    const merged = mergeStatements(BASE_SURFACE, sanitizeOpenUiOutput(RECORDED_REFINE_PATCH), "root");
    expect(merged).toContain('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam"');
    expect(merged).toContain("Amsterdam");
    expect(validateOpenUiProgram(merged)).toEqual({ ok: true, errors: [] });
    const parsed = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(merged);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
  });

  it("normalizeOpenUiSyntax cleans the glued-marker patch the same way", () => {
    const cleaned = normalizeOpenUiSyntax(RECORDED_REFINE_PATCH);
    const merged = mergeStatements(BASE_SURFACE, cleaned, "root");
    expect(validateOpenUiProgram(merged).ok).toBe(true);
  });
});

describe("recorded Gateway New payload", () => {
  it("normalize + validate reach zero errors despite fence and markers", () => {
    const cleaned = normalizeOpenUiSyntax(RECORDED_NEW_PAYLOAD);
    expect(cleaned).not.toContain("]]>");
    expect(cleaned).not.toContain("```");
    expect(validateOpenUiProgram(cleaned)).toEqual({ ok: true, errors: [] });
  });
});

// Prod replay (LOT 24A): a Live Refine patch redefined root = Surface([head, actions]),
// collapsing the surface to header + one button and GC-ing every section below.
const RECURRING_SURFACE = `$monthly = 2450
$subsAmt = 620
$pSubs = 25
$pFood = 35
$pOther = 40
$doneStream = false
$doneGym = true
root = Surface([head, grid, panel, board, actions])
head = SurfaceHeader("Recurring Burn & Subscription Audit", "Subscriptions and fixed costs")
grid = SectionGrid("2", [metrics, split])
metrics = MetricStrip([mBurn, mSubs])
mBurn = MetricTile("Monthly burn", @FormatCurrency($monthly), "Drag to test", "neutral")
mSubs = MetricTile("Subscriptions", @FormatCurrency($subsAmt), "6 active", "signal")
split = BudgetSplit("Where the money goes", 2450, " / mo", [sliceSubs, sliceFood, sliceOther], "$")
sliceSubs = BudgetSlice("subs", "Subscriptions", $pSubs, 25, "signal")
sliceFood = BudgetSlice("food", "Food and essentials", $pFood, 35, "warning")
sliceOther = BudgetSlice("other", "Everything else", $pOther, 40, "positive")
panel = ControlPanel("Tune the burn", [slBurn, slSubs])
slBurn = SliderControl("monthly", "Monthly burn", $monthly, 1200, 3600, 10, "$", "/ mo")
slSubs = SliderControl("subsAmt", "Subscription spend", $subsAmt, 200, 1200, 5, "$", "/ mo")
board = ChecklistBoard("Cancel-anytime list", [cStream, cGym])
cStream = CheckItem("stream", "Cancel the streaming trial", $doneStream, "due Fri")
cGym = CheckItem("gym", "Pause the gym membership", $doneGym, "due Sat")
actions = ActionStrip([aCopy])
aCopy = ActionButton("Copy audit", "primary", @CopySummary("Recurring Burn audit", "Burn at $2,450 per month."))`;

const DESTRUCTIVE_REFINE_PATCH = `root = Surface([head, actions])
head = SurfaceHeader("Recurring Burn & Subscription Audit", "Trimmed 30%")
actions = ActionStrip([aTrim])
aTrim = ActionButton("Apply 30% trim", "primary", @PatchSurface("trim-30", "Trim the burn by 30%"))`;

describe("guardDestructivePatch (anti-effacement Live Refine)", () => {
  it("fixture surface is itself valid and exposes every root child", () => {
    expect(validateOpenUiProgram(RECURRING_SURFACE)).toEqual({ ok: true, errors: [] });
    expect(extractRootChildren(RECURRING_SURFACE)).toEqual(["head", "grid", "panel", "board", "actions"]);
    expect(countStatements(`\n${RECURRING_SURFACE}\n\n`)).toBe(countStatements(RECURRING_SURFACE));
  });

  it("extracts root children despite brackets/commas inside quoted strings", () => {
    const code = 'head = SurfaceHeader("Costs [rent, food], utilities", "Plan")\nroot = Surface([head, grid])\ngrid = SectionGrid("2", [metrics, split])';
    expect(extractRootChildren(code)).toEqual(["head", "grid"]);
  });

  it("replays the prod collapse: unguarded merge drops sections, guard fuses and repairs", () => {
    const unguarded = mergeStatements(RECURRING_SURFACE, DESTRUCTIVE_REFINE_PATCH, "root");
    expect(extractRootChildren(unguarded)).toEqual(["head", "actions"]);
    expect(unguarded).not.toContain("grid = SectionGrid");
    const guard = guardDestructivePatch({ currentCode: RECURRING_SURFACE, patchCode: DESTRUCTIVE_REFINE_PATCH, instruction: "Trim my recurring burn by 30%" });
    expect(guard.destructive).toBe(true);
    expect(guard.repaired).toBe(true);
    expect(guard.shouldRepair).toBe(false);
    expect(guard.droppedChildren).toEqual(["grid", "panel", "board"]);
    expect(guard.patchCode).toContain("root = Surface([head, grid, panel, board, actions])");
    expect(extractRootChildren(guard.mergedCode)).toEqual(["head", "grid", "panel", "board", "actions"]);
    expect(guard.mergedCode).toContain("Trimmed 30%");
    expect(guard.mergedCode).toContain('aTrim = ActionButton("Apply 30% trim"');
    const preserved = RECURRING_SURFACE.split("\n").filter((line) => !line.startsWith("root =") && !line.startsWith("head =") && !line.startsWith("actions =") && !line.startsWith("aCopy ="));
    for (const line of preserved) expect(guard.mergedCode).toContain(line);
    expect(validateOpenUiProgram(guard.mergedCode)).toEqual({ ok: true, errors: [] });
  });

  it("does not block an explicit removal instruction", () => {
    const patch = "root = Surface([head, grid, panel, actions])";
    const guard = guardDestructivePatch({ currentCode: RECURRING_SURFACE, patchCode: patch, instruction: "remove the checklist" });
    expect(guard.explicitRemoval).toBe(true);
    expect(guard.destructive).toBe(false);
    expect(guard.repaired).toBe(false);
    expect(guard.shouldRepair).toBe(false);
    expect(guard.patchCode).toBe(patch);
    expect(guard.mergedCode).not.toContain("board = ChecklistBoard");
    expect(validateOpenUiProgram(guard.mergedCode)).toEqual({ ok: true, errors: [] });
  });

  it("passes a non-destructive normal patch through unchanged", () => {
    const patch = 'head = SurfaceHeader("Recurring Burn & Subscription Audit", "Trimmed 30%")';
    const guard = guardDestructivePatch({ currentCode: RECURRING_SURFACE, patchCode: patch, instruction: "Trim my recurring burn by 30%" });
    expect(guard.destructive).toBe(false);
    expect(guard.repaired).toBe(false);
    expect(guard.shouldRepair).toBe(false);
    expect(guard.patchCode).toBe(patch);
    expect(guard.mergedCode).toContain("Trimmed 30%");
    expect(guard.mergedCode).toContain("grid = SectionGrid");
    expect(validateOpenUiProgram(guard.mergedCode)).toEqual({ ok: true, errors: [] });
  });

  it("flags shouldRepair with the CRITICAL message when fusion cannot validate", () => {
    const broken = `${DESTRUCTIVE_REFINE_PATCH}\nslBurn = SliderControl("monthly", "Monthly burn")`;
    const guard = guardDestructivePatch({ currentCode: RECURRING_SURFACE, patchCode: broken, instruction: "Trim my recurring burn by 30%" });
    expect(guard.destructive).toBe(true);
    expect(guard.repaired).toBe(false);
    expect(guard.shouldRepair).toBe(true);
    expect(guard.message).toBe("CRITICAL: Your patch dropped existing sections from root. Keep ALL existing root children intact and only update/add the requested blocks.");
    expect(guard.message).toBe(DESTRUCTIVE_PATCH_MESSAGE);
    expect(guard.errors[0]).toBe(DESTRUCTIVE_PATCH_MESSAGE);
    expect(guard.errors.length).toBeGreaterThan(1);
    expect(guard.patchCode).toBe(broken);
  });

  it("flags >40% statement loss from the merged candidate even without a root patch line", () => {
    const tinyMerged = 'root = Surface([head])\nhead = SurfaceHeader("Recurring Burn & Subscription Audit", "Trimmed")';
    const guard = guardDestructivePatch({ currentCode: RECURRING_SURFACE, patchCode: 'head = SurfaceHeader("Recurring Burn & Subscription Audit", "Trimmed")', mergedCode: tinyMerged, instruction: "Update the subtitle" });
    expect(guard.lossRatio).toBeGreaterThan(0.4);
    expect(guard.destructive).toBe(true);
    expect(guard.repaired).toBe(false);
    expect(guard.shouldRepair).toBe(true);
    expect(guard.message).toBe(DESTRUCTIVE_PATCH_MESSAGE);
  });

  it("hardens PATCH_MODE_ADDENDUM against dropping root/SectionGrid children", () => {
    expect(PATCH_MODE_ADDENDUM).toContain("NEVER drop existing children from `root` or `SectionGrid`");
    expect(PATCH_MODE_ADDENDUM).toContain("patch the existing variable names in place and keep every untouched panel, slider, KPI, chart, and list intact");
  });
});
