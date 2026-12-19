import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const matrixCss = readFileSync(new URL("../../../styles/matrix.css", import.meta.url), "utf8");
const explainerCss = readFileSync(new URL("./matrixExplainer.css", import.meta.url), "utf8");

/** `{...}` body of the first matching rule, so assertions target one control, not the file. */
const block = (css: string, selector: string): string => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return "";
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
};

/** Round-2 composition contract: one contour per column, compact controls, AA ink. */
describe("matrix layout contract", () => {
  it("stacks ranking before criteria on phones and top-aligns two columns above 40rem", () => {
    expect(matrixCss).toContain(".matrix-ranking-slot { order: -1; }");
    expect(matrixCss).toContain(".matrix-main:has(> .matrix-criteria):has(> .matrix-ranking-slot)");
    expect(matrixCss).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr);");
    expect(matrixCss).toContain("align-items: start;");
    // One contour for criteria, one for the ranking that also owns rows, key and add row.
    expect(block(matrixCss, ".matrix-criteria")).toContain("border: 1px solid var(--line);");
    expect(matrixCss).toMatch(/\.matrix-ranking-slot \{\n  position: relative;[^}]*border: 1px solid var\(--line\);/);
    const addRow = block(matrixCss, ".matrix-add-option-btn");
    expect(addRow).toContain("border: 0;");
    expect(addRow).toContain("text-align: left;");
    expect(addRow).toContain("min-height: 44px;");
    expect(matrixCss).toContain(".matrix-add-option-btn");
  });

  it("keeps the answer headline first, at reading size, before any card", () => {
    expect(block(matrixCss, ".matrix-headline")).toContain("font-size: clamp(15px, 1.05vw, 16px);");
    expect(block(matrixCss, ".matrix-headline")).toContain("color: var(--fg);");
    expect(matrixCss).toContain(".matrix-headline-lead { font-weight: 600; }");
    expect(matrixCss).toContain(".matrix-headline-ink { font-weight: 600; color: var(--ink-data, var(--signal)); }");
  });

  it("paints every stacked segment and its legend swatch with the same legible ink mix", () => {
    const mix = "color-mix(in srgb, var(--ink-data, var(--signal)) var(--segment-mix, 100%), var(--control-edge))";
    expect(matrixCss.split(mix)).toHaveLength(3);
    expect(block(matrixCss, ".matrix-row-stack")).toContain("height: 12px;");
    expect(block(matrixCss, ".matrix-row-score")).toContain("font-variant-numeric: tabular-nums;");
  });

  it("keeps weight presets 32px chips that wrap without truncation masks", () => {
    const chip = block(explainerCss, ".matrix-preset");
    expect(chip).toContain("height: 32px;");
    expect(chip).toContain("font-size: 13px;");
    expect(chip).toContain("white-space: nowrap;");
    const presets = block(explainerCss, ".matrix-presets");
    expect(presets).toContain("flex-wrap: wrap;");
    expect(presets).toContain("overflow-x: visible;");
    expect(explainerCss).not.toContain('.matrix-presets-wrap[data-fade="true"]::after');
  });

  it("lands every transition instantly under reduced motion", () => {
    expect(matrixCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(matrixCss).toContain(".matrix-segment,");
    expect(explainerCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(explainerCss).toContain(".matrix-why-body,");
  });

  it("keeps matrix text/number inputs flat (no focus glow) and enforces >= 12px floor across outils styles", () => {
    const customRow = readFileSync(new URL("./MatrixCustomRow.tsx", import.meta.url), "utf8");
    const critControls = readFileSync(new URL("./WeightedCriterionControls.tsx", import.meta.url), "utf8");
    const addForm = readFileSync(new URL("./WeightedAddForm.tsx", import.meta.url), "utf8");
    expect(critControls).toContain('export const MATRIX_FIELD_CLS = "forma-field-flat ');
    expect(customRow).toContain("MATRIX_FIELD_CLS");
    expect(addForm).toContain('"forma-field-flat w-full');
    expect(addForm).toContain('className="forma-field-flat min-h-11 w-[4.5rem]');
    expect(addForm).not.toMatch(/<input\b(?:(?!\/>)[\s\S])*?forma-focus-glow/);
    expect(customRow).not.toMatch(/<input\b(?:(?!\/>)[\s\S])*?forma-focus-glow/);

    const sub12Css = /(?:font-size:\s*|font:[^;\n]*?\s)(?:[0-9]|1[01])(?:\.[0-9]+)?px/;
    for (const rel of [
      "../../../styles/outils-monid.css",
      "../../../styles/outils-git.css",
      "../../../styles/outils-maison.css",
      "../../../styles/outils-controls.css",
    ]) {
      expect(readFileSync(new URL(rel, import.meta.url), "utf8")).not.toMatch(sub12Css);
    }
    const sub12Tw = /text-\[(?:[0-9]|1[01])(?:\.[0-9]+)?px\]/;
    for (const rel of ["../outils/github/GitHubRepoShelf.tsx", "../outils/github/GitHubDiffLens.tsx"]) {
      expect(readFileSync(new URL(rel, import.meta.url), "utf8")).not.toMatch(sub12Tw);
    }
  });
});
