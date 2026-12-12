// Run from the checkout with node --max-old-space-size=256 scripts/bench-ledger.mjs.
// Pure model timings, NOT page speed. No statement files, browser, network or persistent cache.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = fileURLToPath(new URL("../", import.meta.url));
const jiti = createJiti(path.join(root, "package.json"), {
  alias: { "@": path.join(root, "src") }, fsCache: false, tryNative: false,
});
const { ledgerView } = jiti("./src/ledger/model.ts");
const { decodeLedger } = jiti("./src/ledger/batches.ts");
const { money, monthLabel } = jiti("./src/ledger/format.ts");

function fixture(count) {
  const batches = [];
  for (let start = 0; start < count; start += 5000) {
    batches.push(JSON.stringify({
      lang: "fr", currency: "EUR", sourceId: "csv-" + start,
      entries: Array.from({ length: Math.min(count - start, 5000) }, (_, i) => [
        i, "2026-" + String(i % 12 + 1).padStart(2, "0") + "-" + String(i % 28 + 1).padStart(2, "0"),
        -(100 + i % 3000), "debit", "dining", "0123456789abcdef", "",
      ]),
    }));
  }
  return { $ledger: batches, $ledgerMonth: "2026-12", $ledgerBudget: 100000, $ledgerRules: [] };
}

const trials = 21;
const report = [];
let checksum = 0;
function measure(rows, name, run) {
  const times = [];
  for (let i = -5; i < trials; i++) {
    const start = performance.now();
    const result = run(i);
    const elapsed = performance.now() - start;
    assert.ok(Number.isFinite(result));
    checksum += result;
    if (i >= 0) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const percentile = q => Number(times[Math.ceil(trials * q) - 1].toFixed(3));
  report.push({ rows, name, p50_ms: percentile(0.5), p95_ms: percentile(0.95) });
}

for (const size of [20, 100, 500, 5000, 15000]) {
  const state = fixture(size);
  const decoded = decodeLedger(state.$ledger);
  assert.equal(decoded.rows.length, size);
  const fresh = () => ({ ...state, $ledger: [...state.$ledger] });
  const expected = ledgerView(state, decoded);
  assert.deepEqual(ledgerView(state), expected);
  // A new array each time models a freshly restored workspace, not a cold JS engine.
  measure(size, "fresh batch array", () => ledgerView(fresh()).net);
  measure(size, "two reads on fresh array", () => {
    const data = fresh();
    return ledgerView(data).net + ledgerView(data).net;
  });
  measure(size, "same batch array", () => ledgerView(state).net);
  measure(size, "budget edit, already decoded", i => ledgerView({ ...state, $ledgerBudget: 100000 + i }, decoded).left);
  assert.deepEqual(ledgerView(state), expected);
}
const unit = { lang: "fr", currency: "EUR" };
measure(60, "money formats", i => Array.from({ length: 60 }, (_, j) => money(i + j, unit)).join("").length);
measure(36, "month labels", () => Array.from({ length: 36 }, (_, i) =>
  monthLabel("2026-" + String(i % 12 + 1).padStart(2, "0"), "fr")).join("").length);
console.log({ node: process.version, warmups: 5, trials, checksum });
console.table(report);
