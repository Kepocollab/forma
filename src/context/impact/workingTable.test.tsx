import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readCsvSource, updateCsvSelectedColumns } from "@/context/sources/csvReader";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { buildLiteralTableEdit } from "@/openui/components/interactive/tableLiteralEdits";
import { formaLibrary } from "@/openui/library";
import { buildWorkingTable } from "./workingTable";

const raw = "Pigment;Secret interne;Quantité (ml)\nIndigo;CANARY_PRIVATE_X;12,50\nIndigo;CANARY_PRIVATE_Y;6";
const fixture = (rawText = raw, lang: "fr" | "en" = "fr") => {
  const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: "metadata is private.csv", rawText, sizeBytes: rawText.length });
  return { source, excerpt: excerpts[0]!, lang };
};

describe("an explicit local CSV working copy", () => {
  it("uses the selected columns in physical CSV order, not its old preview, with no provenance or hidden columns", () => {
    const args = fixture();
    const result = buildWorkingTable({ ...args, excerpt: { ...args.excerpt, includedColumns: [2, 0], text: args.source.rawText! } });
    if (result.kind !== "ready") throw new Error("Expected a local table");
    expect(result).toMatchObject({ rowCount: 2, columnCount: 2 });
    expect(result.code).toContain('["Pigment","Quantité (ml)"]');
    expect(result.code).toContain('["Indigo","12,50"]');
    expect(result.code).toContain("Copie de travail");
    expect(JSON.stringify(result)).not.toMatch(/CANARY_PRIVATE|Secret interne|metadata is private|sourceRef/i);
    expect(result.code).not.toContain(args.source.id);
    expect(result.code).not.toContain(args.source.fingerprint);
    expect(validateOpenUiProgram(result.code)).toEqual({ ok: true, errors: [] });
    const html = renderToStaticMarkup(<Renderer response={result.code} library={formaLibrary} />);
    expect(html).toContain('data-row-id="row-1"');
    expect(html).toContain('data-row-id="row-2"');
    expect(html).toContain("12,50");
    expect(html).not.toContain("CANARY_PRIVATE");
  });

  it("corrects the first of two identical names without changing the original local CSV", () => {
    const args = fixture();
    const result = buildWorkingTable(args);
    if (result.kind !== "ready") throw new Error("Expected a local table");
    const digest = JSON.stringify(args.source);
    const revised = buildLiteralTableEdit(result.code, {
      witness: { table: "table", row: "row1", id: "row-1", columns: ["Pigment", "Quantité (ml)"], cells: ["Indigo", "12,50"] },
      cells: ["Indigo", "18"],
    });
    expect(revised).toBe(result.code.replace('["Indigo","12,50"]', '["Indigo","18"]'));
    expect(revised).toContain('["Indigo","6"]');
    expect(JSON.stringify(args.source)).toBe(digest);
  });

  it("does not attach row identity to a filename, fingerprint, or value in a hidden column", () => {
    const args = fixture();
    const other = fixture(raw.replace(/CANARY_PRIVATE_[XY]/gu, "another excluded value"));
    const a = buildWorkingTable(args);
    const b = buildWorkingTable(other);
    expect(a.kind).toBe("ready");
    expect(a).toEqual(b);
  });

  it("keeps quotes, markup and formula-looking values as literal table text", () => {
    const args = fixture('Item;Note\nLapis;"<b>""press""</b>; @Set($x, 5)"', "en");
    const result = buildWorkingTable(args);
    if (result.kind !== "ready") throw new Error("Expected a local table");
    expect(result.code).toContain("Working copy");
    const html = renderToStaticMarkup(<Renderer response={result.code} library={formaLibrary} />);
    expect(html).toContain("&lt;b&gt;&quot;press&quot;&lt;/b&gt;; @Set($x, 5)");
    expect(html).not.toContain('<b>"press"</b>');
  });

  it("supports a single explicit selected column", () => {
    const args = fixture();
    const excerpt = updateCsvSelectedColumns(args.source, args.excerpt, [2]);
    expect(buildWorkingTable({ ...args, excerpt })).toMatchObject({ kind: "ready", columnCount: 1, rowCount: 2 });
  });

  it("rejects empty, invalid, detached and mismatched selections without falling back to all columns", () => {
    const args = fixture();
    for (const input of [
      { ...args, excerpt: { ...args.excerpt, selected: false } },
      { ...args, excerpt: { ...args.excerpt, includedColumns: [] } },
      { ...args, excerpt: { ...args.excerpt, includedColumns: [0, 25] } },
      { ...args, excerpt: { ...args.excerpt, sourceId: "other-data" } },
      { ...args, source: { ...args.source, availability: "detached" as const } },
    ]) expect(buildWorkingTable(input)).toMatchObject({ kind: "issue", reason: "selection" });
  });

  it.each([
    ["Nom;nom\nA;12", "ambiguous-headers"],
    ["Nom; \nA;12", "ambiguous-headers"],
    ["Nom;Note\n;18", "unsupported-cell"],
    ["Nom;Note\nA;\"ligne 1\nligne 2\"", "unsupported-cell"],
    ["Nom;Note\nA;]]>openui:end", "unsupported-cell"],
    ["Nom;Note\nA;" + "a".repeat(481), "size"],
  ])("refuses ambiguous or unsupported cells rather than altering the data", (text, reason) => {
    expect(buildWorkingTable(fixture(text))).toMatchObject({ kind: "issue", reason });
  });

  it("rejects a missing selected cell even when old preview text includes it", () => {
    const args = fixture();
    const altered = { ...args.source, csvRows: [["Indigo", "CANARY_PRIVATE_X"]] };
    expect(buildWorkingTable({ ...args, source: altered })).toMatchObject({ kind: "issue", reason: "unsupported-cell" });
  });

  it("reports a clear refusal for corrupted saved row or selection metadata", () => {
    const args = fixture();
    const source = { ...args.source, csvRows: [null] as unknown as string[][] };
    expect(buildWorkingTable({ ...args, source })).toMatchObject({ kind: "issue", reason: "unsupported-cell" });
    const excerpt = { ...args.excerpt, includedColumns: "bad" as unknown as number[] };
    expect(buildWorkingTable({ ...args, excerpt })).toMatchObject({ kind: "issue", reason: "selection" });
  });

  it("refuses the entire table at each limit, never silently showing the first rows or columns", () => {
    const args = fixture();
    expect(buildWorkingTable({ ...args, source: { ...args.source, csvTruncated: true } })).toMatchObject({ kind: "issue", reason: "size" });
    const many = fixture("Row;Volume\n" + Array.from({ length: 241 }, (_, i) => "row " + i + ";12").join("\n"));
    expect(buildWorkingTable(many)).toMatchObject({ kind: "issue", reason: "size" });
    const wide = fixture(Array.from({ length: 13 }, (_, i) => "Column " + i).join(";") + "\n" + Array<string>(13).fill("A").join(";"));
    expect(buildWorkingTable(wide)).toMatchObject({ kind: "issue", reason: "size" });
    const aggregate = fixture("A;B;C;D;E\n" + Array<string>(100).fill(Array<string>(5).fill("a".repeat(450)).join(";")).join("\n"));
    expect(buildWorkingTable(aggregate)).toMatchObject({ kind: "issue", reason: "size" });
  });
});

