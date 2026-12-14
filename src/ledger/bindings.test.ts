import { describe, expect, it } from "vitest";
import { createParser, createStore, evaluateRoot, isElementNode, resolveStateField } from "@openuidev/lang-core";
import { readCsvSource } from "@/context/sources/csvReader";
import { formaLibrary } from "@/openui/library";
import { ledgerView } from "./model";
import { buildLedgerProgram } from "./program";

describe("statement OpenUI contract", () => {
  it("binds the private batches, rules, month and budget to the form store across a reload", () => {
    const rawText = "Date;Libellé;Montant EUR\n2026-11-12;Train;-15\n2026-12-05;Train;-20";
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", rawText, sizeBytes: rawText.length, title: "test.csv" });
    const data = buildLedgerProgram(source, excerpts)!;
    const parsed = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(data.code);
    expect(parsed.meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    const store = createStore();
    store.initialize(parsed.stateDeclarations, data.initialState);
    const ctx = { getState: (name: string) => store.get(name), resolveRef: () => undefined };
    const root = evaluateRoot(parsed, { store, ctx, library: formaLibrary });
    const child = Array.isArray(root?.props.children) ? root.props.children[0] : null;
    if (!isElementNode(child)) throw new Error("Missing ledger in the generated Surface");
    const bind = (key: string) => resolveStateField(key, child.props[key], store, ctx, () => undefined, () => undefined);
    expect(bind("batches").value).toEqual(data.initialState.$ledger);
    bind("budget").setValue(5000);
    bind("month").setValue("2026-11");
    bind("rules").setValue(["test"]);
    bind("plans").setValue(['{"id":"p1","label":"Gift","cents":4000,"month":"2026-12"}']);
    const stored = JSON.parse(JSON.stringify(store.getSnapshot())) as Record<string, unknown>;
    expect(stored.$ledgerRules).toEqual(["test"]);
    expect(stored.$ledgerPlans).toHaveLength(1);
    expect(ledgerView(stored)).toMatchObject({ month: "2026-11", net: 1500, budget: 5000, left: 3500 });
  });
});
