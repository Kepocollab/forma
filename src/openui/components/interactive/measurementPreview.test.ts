import { describe, expect, it } from "vitest";
import { measurementPreview } from "./measurementPreview";
import { readNumericReceipt } from "./numericReceipt";

const program = [
  '$dose = 12', '$batches = 3', 'root = Surface([panel, metrics])',
  'panel = ControlPanel("Réglages", [dose, batches])',
  'dose = SliderControl("volume-input", "Volume", $dose, 0, 100, 1, null, "mL")',
  'batches = SliderControl("batch-input", "Volume", $batches, 1, 9, 1)',
  'metrics = MetricStrip([total, next])',
  'total = MetricTile("Total", @Round($dose * $batches, 0) + " mL")',
  'next = MetricTile("Avec réserve", @Round($dose * $batches + 5, 0) + " mL")',
].join("\n");
function preview(code = program, state: Record<string, unknown> = {}, next = 25) {
  const receipt = readNumericReceipt(code, state, "dose");
  return receipt ? measurementPreview(code, state, receipt, next) : [];
}
const total = { id:"total", label:"Total", before:"36 mL", after:"75 mL" };
const extra = { id:"next", label:"Avec réserve", before:"41 mL", after:"80 mL" };

describe("preview exactly when the visible result is proven", () => {
  it("matches the real two calculator results from literal defaults without writing state", () => {
    const state = Object.freeze({});
    expect(preview(program, state)).toEqual([total, extra]);
    expect(state).toEqual({});
  });

  it("takes actual visible settings instead of their defaults", () => {
    const state = Object.freeze({ $dose: 20, $batches: 4, $hiddenText: "SYNTHETIC-HIDDEN-872" });
    expect(preview(program,state)).toEqual([
      { ...total, before:"80 mL", after:"100 mL" }, { ...extra, before:"85 mL", after:"105 mL" },
    ]);
    expect(state).toEqual({ $dose:20, $batches:4, $hiddenText:"SYNTHETIC-HIDDEN-872" });
  });

  it("keeps the exact display from the real library formatter and follows a scalar formula alias", () => {
    const currency = program.replace('@Round($dose * $batches, 0) + " mL"', '@FormatCurrency(subtotal, "€")') +
      "\n" + "subtotal = $dose * $batches * 100";
    expect(preview(currency)).toEqual([{ ...total, before:"€3,600", after:"€7,500" },extra]);
  });

  it("scans only mounted metric strips in display order, not orphans, closed details, or unchanged readouts", () => {
    const code = program.replace("Surface([panel, metrics])", "Surface([panel, grid, details])")
      .replace("MetricStrip([total, next])", "MetricStrip([next, steady, total])") + [
        'grid = SectionGrid("2", [metrics])',
        'steady = MetricTile("Stable", @Round($dose - $dose + 2, 0) + " mL")',
        'details = Disclosure("Détails", [closed])', 'closed = MetricStrip([secret])',
        'secret = MetricTile("Ne pas révéler", $dose + " mL")',
        'unused = MetricTile("Pas monté", $dose + " mL")',
      ].map(line => "\n"+line).join("");
    expect(preview(code)).toEqual([extra,total]);
  });

  it("never takes numeric or textual state from hidden, unresolved or closed inputs", () => {
    const hidden = program.replace("$batches = 3", "$batches = 3\n$baseline = 5")
      .replace("@Round($dose * $batches + 5, 0)", "@Round($dose * $batches + $baseline, 0)");
    expect(preview(hidden, { $baseline: 88 })).toEqual([total]);
    const closed = program.replace("Surface([panel, metrics])", "Surface([panel, metrics, details])")
      .replace("[dose, batches]", "[dose]") + '\ndetails = Disclosure("Détails", [batches])';
    expect(preview(closed)).toEqual([]);
  });

  it("omits any metric whose renderer could turn non-finite arithmetic or division by zero into a false number", () => {
    expect(preview(program, { $batches: Infinity })).toEqual([]);
    const divided = program.replace("@Round($dose * $batches + 5, 0)", "@Round($dose / ($dose - 25), 0)");
    expect(preview(divided)).toEqual([total]);
    const oversized = program.replace("@Round($dose * $batches + 5, 0)", "@Round($dose * 9007199254740991, 0)");
    expect(preview(oversized)).toEqual([total]);
  });

  it("omits misleading formatted quotients even if their individual arguments are finite", () => {
    for (const expression of ["@Percent($dose, 0.0000000000002)", "@HoursPerDay($dose, 0.000000000000002)"]) {
      const code=program.replace('@Round($dose * $batches + 5, 0) + " mL"',expression);
      expect(preview(code)).toEqual([total]);
    }
    const valid=program.replace('@Round($dose * $batches, 0) + " mL"',"@Percent($dose, 50)")
      .replace('@Round($dose * $batches + 5, 0) + " mL"',"@HoursPerDay($dose, 5)");
    expect(preview(valid)).toEqual([
      {...total,before:"24%",after:"50%"}, {...extra,before:"2.4 h/day",after:"5.0 h/day"},
    ]);
  });

  it("does not run a query or use a tile that opens a provenance action", () => {
    const sourced = program.replace(' + " mL")\nnext', ' + " mL", null, null, "private:sample")\nnext');
    expect(preview(sourced)).toEqual([extra]);
    const query = program + '\nlookup = Query("synthetic_preview_never_calls", {}, {}, 0)';
    expect(preview(query)).toEqual([]);
  });

  it("refuses duplicate or stale readings and candidates the editor cannot apply", () => {
    const twice = program.replace("MetricStrip([total, next])", "MetricStrip([total, total, next])");
    expect(preview(twice).some(metric=>metric.id==="total")).toBe(false);
    const receipt = readNumericReceipt(program, {}, "dose")!;
    expect(measurementPreview(program, { $dose:14 }, receipt, 25)).toEqual([]);
    expect(measurementPreview(program.replace("+ 5", "+ 6"), {}, receipt, 25)).toEqual([]);
    expect(measurementPreview(program, {}, { ...receipt }, 25)).toEqual([]);
    for (const invalid of [12,25.5,101,Infinity,NaN]) expect(measurementPreview(program, {}, receipt, invalid)).toEqual([]);
  });
});
