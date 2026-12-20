import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { getOutilExitSpec } from "@/openui/components/outils/cadre/outilExitMotion";
import { ALL_OUTIL_IDS } from "./outilsCatalog";
import { ALL_GIT_OUTIL_IDS } from "./gitOutilsIntent";
import { ALL_WORKSPACE_IDS } from "./workspaceIntent";
import { ALL_MONID_IDS } from "./monidIntent";
import { ALL_SYSTEM_IDS } from "./systemOutilsIntent";
import { ALL_DRAWABLE_TOOL_IDS, TOOL_CATALOG, TOOL_CATALOG_BY_ID, formatToolCatalogForPrompt, isDrawableToolId, type ToolFamily } from "./toolCatalog";

const FORBIDDEN_FIXTURES = /lumen|nordis|annecy|solenne|alex-martin|paulette|sam-k|portfolio-site|budget-cli/i;

describe("tool catalog registry", () => {
  it("contains the exact union of 38 unique drawable tool IDs in family order", () => {
    const expected = [...ALL_OUTIL_IDS, ...ALL_GIT_OUTIL_IDS, ...ALL_WORKSPACE_IDS, ...ALL_MONID_IDS, ...ALL_SYSTEM_IDS];
    const ids = TOOL_CATALOG.map((entry) => entry.id);
    expect(expected).toHaveLength(38); expect(ids).toHaveLength(38); expect(new Set(ids).size).toBe(38);
    expect(new Set(ids)).toEqual(new Set(expected)); expect([...ALL_DRAWABLE_TOOL_IDS]).toEqual(ids);
    expect(Object.keys(TOOL_CATALOG_BY_ID).sort()).toEqual([...expected].sort());
    const order: readonly ToolFamily[] = ["temps", "argent", "maison", "vivant", "git", "github", "workspace", "monid", "system"];
    const families = TOOL_CATALOG.map((entry) => entry.family);
    expect(families).toEqual(order.flatMap((family) => families.filter((f) => f === family)));
    for (const id of ids) expect(TOOL_CATALOG_BY_ID[id].id).toBe(id);
  });
  it("maps every entry to a real component in formaLibrary", () => {
    for (const entry of TOOL_CATALOG) expect(formaLibrary.components[entry.component], `${entry.id} -> ${entry.component}`).toBeDefined();
  });
  it("has a bespoke exit animation for every drawable tool", () => {
    const fallback = getOutilExitSpec("__nonexistent__");
    for (const entry of TOOL_CATALOG) expect(getOutilExitSpec(entry.id), entry.id).not.toBe(fallback);
  });
  it("keeps whenToUse and notWhen within routing character bounds", () => {
    for (const entry of TOOL_CATALOG) {
      expect(entry.whenToUse.length, `${entry.id} whenToUse min`).toBeGreaterThanOrEqual(12);
      expect(entry.whenToUse.length, `${entry.id} whenToUse max`).toBeLessThanOrEqual(110);
      expect(entry.notWhen.length, `${entry.id} notWhen min`).toBeGreaterThanOrEqual(6);
      expect(entry.notWhen.length, `${entry.id} notWhen max`).toBeLessThanOrEqual(85);
    }
  });
  it("formats a compact prompt catalog with every ID and no demo fixture names", () => {
    const prompt = formatToolCatalogForPrompt();
    const bytes = new TextEncoder().encode(prompt).length;
    expect(bytes).toBeLessThanOrEqual(6500);
    expect(prompt).not.toMatch(FORBIDDEN_FIXTURES);
    for (const entry of TOOL_CATALOG) {
      expect(prompt).toContain(entry.id);
      expect(entry.whenToUse).not.toMatch(FORBIDDEN_FIXTURES);
      expect(entry.notWhen).not.toMatch(FORBIDDEN_FIXTURES);
    }
    for (const family of ["temps", "argent", "maison", "vivant", "git", "github", "workspace", "monid", "system"]) expect(prompt).toContain(`[${family}]`);
  });
  it("keeps the prompt catalog under 6000 bytes and covers every drawable tool entry", () => {
    const prompt = formatToolCatalogForPrompt();
    expect(new TextEncoder().encode(prompt).length).toBeLessThan(6000);
    for (const id of ALL_DRAWABLE_TOOL_IDS) expect(prompt).toContain(`- ${id}: `);
  });
  it("recognizes valid drawable IDs and rejects non-drawable strings", () => {
    for (const id of ALL_DRAWABLE_TOOL_IDS) expect(isDrawableToolId(id), id).toBe(true);
    for (const raw of ["notebook", "logs", "unknown", "", "monid"]) expect(isDrawableToolId(raw), raw).toBe(false);
  });
});
