import { describe, expect, it } from "vitest";
import { resolveLocalScenario } from "@/engine/scenarios";
import { evidenceDetails, evidenceVerdict, parseEvidenceChange } from "./evidenceModel";

const en = resolveLocalScenario({ prompt: "Compare Nova vs Atlas for video editing" }).code;
const fr = resolveLocalScenario({ prompt: "Comparer Nova et Atlas pour le montage vidéo" }).code;
const names = ["Nova", "Atlas"];
const time = { label: "Export time", unit: "min", goal: "min", values: ["12", "8"], limit: "" };
const cost = { label: "Price", unit: "€", goal: "min", values: ["100", "120"], limit: "110" };
const prior = { $evidence: JSON.stringify({ names, rows: [time], priority: null }) };

describe("Follow-up measurements after reopening a comparison", () => {
  it.each([
    [fr, "Temps d'export : Nova 12 min, Atlas 8 min"],
    [fr, "Temps d’export : Atlas 8 minutes et Nova 12 minutes."],
    [en, "Export time: Nova 12 min, Atlas 8 min"],
    [en, "Export time\nAtlas: 8min\nNova: 12min"],
    [en, "Temps d’export : Nova 12 min, Atlas 8 min"],
  ])("previews two values in either order (%#)", (code, prompt) => {
    const proposal = parseEvidenceChange(prompt, {}, code);
    expect(proposal?.summary).toContain("Nova");
    expect(proposal?.summary).toContain("Atlas");
    expect(evidenceVerdict(code, proposal!.changes)?.pill).toBe("Atlas");
    expect(parseEvidenceChange(prompt, proposal!.changes, code)).toBeNull();
  });

  it("only patches a named measure and leaves the previous values and other rules untouched", () => {
    const old = { $evidence: JSON.stringify({ names, rows: [time, cost], priority: 0 }) };
    const proposal = parseEvidenceChange("Nova export time 7 min", old, en);
    expect(proposal?.summary).toMatch(/Nova.*12.*→.*7 min/);
    const next = JSON.parse(String(proposal!.changes.$evidence));
    expect(next).toEqual({ names, rows: [{ ...time, values: ["7", "8"] }, cost], priority: 0 });
    expect(evidenceDetails(en, old)?.get("Export time · Nova")).toBe("12 min");
    expect(evidenceDetails(en, proposal!.changes)?.get("Export time · Nova")).toBe("7 min");
  });

  it("keeps the original binding on a one-option correction and recalculates the leader", () => {
    const code = en.replaceAll("$evidence", "$timing");
    const proposal = parseEvidenceChange("Nova export time 7 min", { $timing: prior.$evidence }, code);
    expect(Object.keys(proposal!.changes)).toEqual(["$timing"]);
    expect(evidenceVerdict(code, proposal!.changes)?.pill).toBe("Nova");
    expect(evidenceDetails(code, proposal!.changes)?.get("Export time · Atlas")).toBe("8 min");
  });

  it("distinguishes overlapping labels and decimal commas without guessing units", () => {
    const code = resolveLocalScenario({ prompt: "Comparer Nova et Nova Pro pour le montage vidéo" }).code;
    const proposal = parseEvidenceChange("Temps d'export : Nova Pro 6,5 min, Nova 8,25 min", {}, code);
    expect(evidenceVerdict(code, proposal!.changes)?.pill).toBe("Nova Pro");
    expect(evidenceDetails(code, proposal!.changes)?.get("Temps d’export · Nova")).toBe("8,25 min");
  });

  it("accepts a measured price in a known currency without dropping other rows", () => {
    const old = { $evidence: JSON.stringify({ names, rows: [time, cost], priority: 0 }) };
    const proposal = parseEvidenceChange("Prix : Nova 110 €, Atlas 109,50 €", old, en);
    expect(evidenceDetails(en, proposal!.changes)?.get("Price · Atlas")).toBe("109.5 €");
    expect(evidenceVerdict(en, proposal!.changes)?.pill).toBe("Atlas");
    expect(parseEvidenceChange("Prix : Nova 110 $, Atlas 109,50 $", old, en)).toBeNull();
  });

  it("only fills a blank currency when every supplied amount agrees", () => {
    const code = resolveLocalScenario({ prompt: "Compare Nova vs Atlas" }).code;
    const proposal = parseEvidenceChange("Price: Nova $150, Atlas $120", {}, code);
    expect(evidenceDetails(code, proposal!.changes)?.get("Price · Atlas")).toBe("120 $");
    expect(parseEvidenceChange("Price: Nova $150, Atlas €120", {}, code)).toBeNull();
    const entered = { $evidence: JSON.stringify({ names, rows: [{ ...cost, unit: "" }], priority: null }) };
    expect(parseEvidenceChange("Price: Nova €140", entered, code)).toBeNull();
  });

  it("preserves case-sensitive measurement units on custom rows", () => {
    const row = { ...time, label: "Storage", goal: "max", unit: "GB" };
    const old = { $evidence: JSON.stringify({ names, rows: [row], priority: null }) };
    expect(parseEvidenceChange("Nova storage 500 Gb", old, en)).toBeNull();
    expect(parseEvidenceChange("Nova storage 500 GB", old, en)?.summary).toContain("500 GB");
  });

  it.each([
    "Nova export time 12.0 min", "Export time: Nova 12 min, Atlas 8 min", "Nova 7 min",
    "Export time: Nova 7", "Nova export time 7 min?", "Nova export time 7 to 9 min", "Nova export time -2 min",
    "Export time: Nova 5 min, Atlas 8 sec", "Export time: Nova 5 min, Atlas 8",
    "Export time: Nova 5 min, Nova 6 min", "Export time: Nova 5 min, Atria 6 min",
    "Export time: Atlas 9 min and price 25 €", "Export time: Nova about 9 min",
    "Export time: Nova 9 min or 11 min", "Export time: Nova 9 min if I upgrade",
    "New export time: Nova 9 minutes, Atlas unknown", "Export time: SuperNova 8 min",
  ])("rejects ambiguous, partial, conditional or unchanged updates (%s)", (prompt) => {
    expect(parseEvidenceChange(prompt, prior, en)).toBeNull();
  });

  it("refuses a label that targets two measurements and leaves other surfaces intact", () => {
    const duplicate = { $evidence: JSON.stringify({ names, rows: [time, { ...time, label: "Temps d’export" }], priority: 0 }) };
    expect(parseEvidenceChange("Nova export time 7 min", duplicate, en)).toBeNull();
    expect(parseEvidenceChange("Nova export time 7 min", prior, 'root = Surface([SurfaceHeader("Other")])')).toBeNull();
  });
});
