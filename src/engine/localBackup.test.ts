import { describe, expect, it } from "vitest";
import { buildDayProgram } from "@/day/program";
import { buildLedgerProgram } from "@/ledger/program";
import { readCsvSource } from "@/context/sources/csvReader";
import { readBackup, writeBackup } from "./localBackup";
import type { SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

function item(id: string, program: { code: string; title: string; initialState: Record<string, unknown> }): SavedWorkspace {
  return { id, title: program.title, scenarioId: id, code: program.code, state: program.initialState,
    updatedAt: 4, localOnly: true, patchCount: 0, prompt: "NOT-FOR-EXPORT", note: "Remember the edit" };
}

describe("Personal .forma snapshots", () => {
  const day = item("day", buildDayProgram("Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?")!);
  it("restores selected values, excludes generation prompts and assigns a new ID", () => {
    const snapshot = writeBackup(day);
    expect(snapshot).not.toContain("NOT-FOR-EXPORT");
    const a = readBackup(snapshot)!;
    expect(a.id).not.toBe(day.id);
    expect(a.id).not.toBe(readBackup(snapshot)?.id);
    expect(a.state).toEqual(day.state);
    expect(a.localOnly).toBe(true);
    expect(a.note).toBe(day.note);
    expect(deriveWorkspaceVerdict(a).headline).toContain("18:05");
  });
  it("round-trips totals and corrections without copying CSV descriptions", () => {
    const rawText = "Date;Libellé;Montant EUR;Catégorie\n01/11/2026;SecretVendor;-40,50;Courses\n11/11/2026;Metro;-20;Transport";
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: "Test", rawText, sizeBytes: rawText.length });
    const data = item("ledger", buildLedgerProgram(source, excerpts, "Mon budget est de 100 € par mois")!);
    const snapshot = writeBackup(data);
    expect(snapshot).not.toContain("SecretVendor");
    const copy = readBackup(snapshot)!;
    expect(copy.state).toEqual(data.state);
    expect(deriveWorkspaceVerdict(copy).headline).toContain("60,50");
  });
  it("separates form drafts from confirmed values and only restores supported slots", () => {
    const forms = { "expense:2026-12:new": { amount: "12,34", date: "2026-12-01", category: "other" } };
    const data = writeBackup(day, forms);
    expect(readBackup(data)?.forms).toEqual(forms);
    expect(readBackup(data)?.state).toEqual(day.state);
    expect(readBackup(writeBackup(day, { random: { rawText: "unexpected" } }))).toBeNull();
  });
  it("rejects malformed, oversized, unrelated or invalid programs", () => {
    expect(readBackup("")).toBeNull();
    expect(readBackup("{}")).toBeNull();
    expect(readBackup("x".repeat(12_000_001))).toBeNull();
    expect(readBackup(writeBackup({ ...day, code: "root = NotRegistered(42)" }))).toBeNull();
    expect(readBackup(writeBackup({ ...day, code: "root = Surface([missing])" }))).toBeNull();
  });
});
