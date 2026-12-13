import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { SourceThumbChip } from "./SourceThumbChip";
import { SourceReaderContent } from "./SourceReaderContent";
import { isExcludedPdfPageText } from "@/context/sources/pdfReader";

const source: LocalSource = {
  id:"s", ownerWorkspaceId:"draft", kind:"pdf", availability:"ready", retention:"memory", title:"Print.pdf",
  version:1, sizeBytes:1500, fingerprint:"local", addedAt:1, pageCount:3, previewDataUrl:"data:image/png;base64,DONTUSE",
  pdfPages:[1,2,3].map(page => ({page, text:"Numéro " + page, height:400, width:300})),
};
function passages(selection: number[]): SourceExcerpt[] {
  return [1,2,3].map(page => ({
    id:"p"+page, sourceId:source.id, version:1, selected:selection.includes(page),
    label:"Page " + page, anchor:{ kind:"pdf", page, rect:[0,0,1,1], quote:"Numéro " + page },
    text:"Numéro " + page, includedPages:[page],
  }));
}
const noop = () => undefined;
function thumb(selection: number[]) {
  return renderToStaticMarkup(<SourceThumbChip source={source} excerpts={passages(selection)} lang="fr" onRemove={noop} onInspect={noop} />);
}
describe("only the current page can appear as a selected PDF preview", () => {
  it("counts all, one, and zero checked pages rather than counting the first excerpt", () => {
    expect(thumb([2,3])).toContain("2/3 p.");
    expect(thumb([2])).toContain("1/3 p.");
    expect(thumb([])).toContain("0/3 p.");
  });
  it("does not reuse the excluded cover for a thumbnail or a later restored page", () => {
    expect(thumb([2])).not.toContain("DONTUSE");
    const selected = { ...source, pageCount:1, pdfPages:source.pdfPages?.slice(1,2) };
    expect(renderToStaticMarkup(<SourceReaderContent source={selected} excerpts={passages([2])} lang="en" />)).not.toContain("DONTUSE");
  });
  it("without selected passage metadata a CSV preview cannot expose all columns", () => {
    const table: LocalSource = { ...source, kind:"csv", csvHeaders:["A","B"], columnCount:2, rowCount:3 };
    expect(renderToStaticMarkup(<SourceThumbChip source={table} excerpts={[]} lang="en" onRemove={noop} onInspect={noop} />)).toContain("3×0");
  });
  it("recognises a private appendix in either product language without hiding a negative quantity", () => {
    expect(isExcludedPdfPageText("INTERNAL APPENDIX\nCosts")).toBe(true);
    expect(isExcludedPdfPageText("Notes – do not include this page")).toBe(true);
    expect(isExcludedPdfPageText("Annexe interne – juin")).toBe(true);
    expect(isExcludedPdfPageText("Prices do not include VAT.")).toBe(false);
  });
});
