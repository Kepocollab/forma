import type { ElementNode } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { baseCode, expectClean, renderTree, storeFor } from "./rentTestUtils";
import { LOCAL_PATCHES, resolveLocalScenario } from "./scenarios";
import { parseRentHorizonValue, readRentBuyHorizonYears } from "./rentHorizon";

interface RentSnapshot {
  title: string | undefined;
  cash: unknown;
  renter: unknown;
  buyFinal: unknown;
  renterFinal: unknown;
  horizonLabel: unknown;
}

function rentSnapshot(nodes: ElementNode[]): RentSnapshot {
  const tile = (label: string) => nodes.find((node) => node.typeName === "MetricTile" && node.props.label === label);
  const chart = nodes.find((node) => node.typeName === "ProjectionChart");
  const panel = nodes.find(
    (node) =>
      node.typeName === "ControlPanel" &&
      typeof node.props.title === "string" &&
      (node.props.title as string).endsWith("-year wealth path"),
  );
  const points = chart?.props.points as number[] | undefined;
  const baseline = chart?.props.baseline as number[] | undefined;
  return {
    title: panel?.props.title as string | undefined,
    cash: tile("Cash at purchase")?.props.value,
    renter: tile("Renter portfolio")?.props.value,
    buyFinal: points?.at(-1),
    renterFinal: baseline?.at(-1),
    horizonLabel: chart?.props.horizonLabel,
  };
}

describe("rent-vs-buy live horizon", () => {
  it("recomputes the portfolio, both curve endpoints, panel title and chart label on $horizon change", () => {
    const code = baseCode();
    const store = storeFor(code);
    let snap = rentSnapshot(renderTree(code, store));
    expect(snap.buyFinal).toBe(182481);
    expect(snap.renter).toBe("$169,750");
    expect(snap.renterFinal).toBe(169750);
    expect(snap.title).toBe("10-year wealth path");
    expect(snap.horizonLabel).toBe("10 years");

    store.set("$horizon", "5 yr");
    snap = rentSnapshot(renderTree(code, store));
    expect(snap.buyFinal).toBe(66935);
    expect(snap.renter).toBe("$71,239");
    expect(snap.renterFinal).toBe(71239);
    expect(snap.title).toBe("5-year wealth path");
    expect(snap.horizonLabel).toBe("5 years");

    store.set("$horizon", "15 yr");
    snap = rentSnapshot(renderTree(code, store));
    expect(snap.buyFinal).toBe(329299);
    expect(snap.renter).toBe("$305,973");
    expect(snap.title).toBe("15-year wealth path");
    expect(snap.horizonLabel).toBe("15 years");

    store.set("$horizon", "20 yr");
    snap = rentSnapshot(renderTree(code, store));
    expect(snap.buyFinal).toBe(515851);
    expect(snap.renter).toBe("$494,344");
    expect(snap.title).toBe("20-year wealth path");

    store.set("$horizon", "10 yr");
    snap = rentSnapshot(renderTree(code, store));
    expect(snap.buyFinal).toBe(182481);
    expect(snap.renter).toBe("$169,750");
    expect(snap.title).toBe("10-year wealth path");
  });

  it("isolates upfront cash from the two illustrative paths and reverses the stress test", () => {
    const code = baseCode();
    const store = storeFor(code);
    const snapshot = () => rentSnapshot(renderTree(code, store));
    expect(snapshot()).toMatchObject({ cash: "$120,000", buyFinal: 182481, renterFinal: 169750 });
    store.set("$downPct", 10);
    expect(snapshot()).toMatchObject({ cash: "$72,000", buyFinal: 182481, renterFinal: 169750 });
    store.set("$rateMode", "8.0%");
    expect(snapshot()).toMatchObject({ cash: "$72,000", buyFinal: 163812, renterFinal: 169750 });
    store.set("$rateMode", "6.5%");
    expect(snapshot()).toMatchObject({ cash: "$72,000", buyFinal: 182481, renterFinal: 169750 });
    store.set("$price", 500000);
    expect(snapshot()).toMatchObject({ cash: "$75,000", buyFinal: 181481, renterFinal: 169750 });
  });

  it("keeps the merged stress patch live and idempotent across horizon changes", () => {
    const patch = LOCAL_PATCHES["rent-stress"] ?? "";
    const merged = mergeStatements(baseCode(), patch, "root");
    expectClean(merged, "rent-stress-live");
    expect(mergeStatements(merged, patch, "root")).toBe(merged);
    expect(merged).not.toContain("$years");

    const store = storeFor(merged);
    let snap = rentSnapshot(renderTree(merged, store));
    expect(snap.buyFinal).toBe(163812);
    expect(snap.renter).toBe("$169,750");

    store.set("$horizon", "5 yr");
    snap = rentSnapshot(renderTree(merged, store));
    expect(snap.buyFinal).toBe(62885);
    expect(snap.renter).toBe("$71,239");
    expect(snap.renterFinal).toBe(71239);
    expect(snap.title).toBe("5-year wealth path");
    expect(snap.horizonLabel).toBe("5 years");
  });

  it("starts a customized 12-year program at 12 and still responds to a later 5-year choice", () => {
    const resolved = resolveLocalScenario({ prompt: "Rent vs Buy for 12 years" });
    expect(resolved.id).toBe("rent-vs-buy");
    expectClean(resolved.code, "rent-12");
    expect(resolved.code).toContain('$horizon = "12 yr"');
    expect(resolved.code).not.toContain("$years");

    const store = storeFor(resolved.code);
    let snap = rentSnapshot(renderTree(resolved.code, store));
    expect(snap.buyFinal).toBe(237027);
    expect(snap.renter).toBe("$219,009");
    expect(snap.renterFinal).toBe(219009);
    expect(snap.title).toBe("12-year wealth path");
    expect(snap.horizonLabel).toBe("12 years");

    store.set("$horizon", "5 yr");
    snap = rentSnapshot(renderTree(resolved.code, store));
    expect(snap.buyFinal).toBe(66935);
    expect(snap.renter).toBe("$71,239");
    expect(snap.renterFinal).toBe(71239);
    expect(snap.title).toBe("5-year wealth path");
    expect(snap.horizonLabel).toBe("5 years");
  });
});

const STOCK_CODE = `$horizon = "10 yr"\n$years = $horizon == "5 yr" ? 5 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10))`;
const CUSTOM_12_CODE = `$horizon = "12 yr"\nyears = $horizon == "5 yr" ? 5 : ($horizon == "12 yr" ? 12 : ($horizon == "15 yr" ? 15 : ($horizon == "20 yr" ? 20 : 10)))\nhorizonPick = ChoiceBar("horizon", "Horizon", $horizon, ["5 yr", "10 yr", "12 yr", "15 yr", "20 yr"])`;
const LEGACY_NUMERIC_CODE = `$rent = 2400\n$price = 480000\n$years = 15`;
const STRESS_PATCH_TEXT = `mEquity = MetricTile("Buy net equity", @FormatCurrency(@CompoundTotal(@Round($rent * 0.56, 0), 3.0, $years * 12) - @Round($price * 0.05, 0)), "Stress-test at 8.0% mortgage", "warning")`;

describe("parseRentHorizonValue (verdict reader)", () => {
  it("accepts strict horizon labels and integer years, rejects malformed input", () => {
    const validCases: Array<[unknown, number]> = [["5 yr", 5], [" 12 yr ", 12], ["4 yr", 4], ["40 yr", 40], [12, 12], ["12", 12]];
    for (const [value, expected] of validCases) expect(parseRentHorizonValue(value), String(value)).toBe(expected);
    const invalidCases: unknown[] = ["soon", "", "5.5 yr", "5yr", "5 years", "12 months", "-5 yr", "0 yr", "41 yr", 0, -3, 5.5, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, true, { years: 5 }, [5]];
    for (const value of invalidCases) expect(parseRentHorizonValue(value), String(value)).toBeNull();
  });
});

describe("readRentBuyHorizonYears precedence (verdict reader)", () => {
  it("defaults to 10 years when the horizon is missing", () => {
    expect(readRentBuyHorizonYears({})).toBe(10);
    expect(readRentBuyHorizonYears({ code: "", state: {} })).toBe(10);
    expect(readRentBuyHorizonYears({ code: "not a program", state: {} })).toBe(10);
    expect(readRentBuyHorizonYears({ code: STOCK_CODE, state: {} })).toBe(10);
  });

  it("prefers a changed $horizon over stale $years", () => {
    expect(readRentBuyHorizonYears({ code: STOCK_CODE, state: { $horizon: "5 yr", $years: 10 } })).toBe(5);
    expect(readRentBuyHorizonYears({ code: STOCK_CODE, state: { $horizon: "12 yr", $years: 10 } })).toBe(12);
    expect(readRentBuyHorizonYears({ code: STOCK_CODE, state: { $horizon: 12, $years: 10 } })).toBe(12);
    expect(readRentBuyHorizonYears({ code: STOCK_CODE, state: { horizon: "15 yr" } })).toBe(15);
  });

  it("reads the program $horizon default when saved state is empty", () => {
    expect(readRentBuyHorizonYears({ code: CUSTOM_12_CODE, state: {} })).toBe(12);
    expect(readRentBuyHorizonYears({ code: `$horizon = "5 yr"`, state: {} })).toBe(5);
    expect(readRentBuyHorizonYears({ code: `$horizon = 12`, state: {} })).toBe(12);
    // The last valid $horizon assignment in program text wins (patch redeclaration).
    expect(readRentBuyHorizonYears({ code: `$horizon = "5 yr"\n$horizon = "15 yr"`, state: {} })).toBe(15);
  });

  it("falls back to legacy numeric $years when no $horizon exists", () => {
    expect(readRentBuyHorizonYears({ code: LEGACY_NUMERIC_CODE, state: { $years: 15 } })).toBe(15);
    expect(readRentBuyHorizonYears({ code: LEGACY_NUMERIC_CODE, state: {} })).toBe(15);
    expect(readRentBuyHorizonYears({ code: "", state: { $years: 7 } })).toBe(7);
    expect(readRentBuyHorizonYears({ code: "", state: { years: 7 } })).toBe(7);
    // A derived $years expression is not a numeric literal and must be ignored.
    expect(readRentBuyHorizonYears({ code: `$years = $horizon == "5 yr" ? 5 : 10`, state: {} })).toBe(10);
  });

  it("lets an invalid saved $horizon block the code default, then falls back to $years", () => {
    // Assumed rule: a present-but-invalid saved label mirrors the chart, whose
    // derived expression falls through on unknown labels; the program default
    // is only consulted when state carries no $horizon entry at all.
    expect(readRentBuyHorizonYears({ code: CUSTOM_12_CODE, state: { $horizon: "soon", $years: 7 } })).toBe(7);
    expect(readRentBuyHorizonYears({ code: CUSTOM_12_CODE, state: { $horizon: "soon" } })).toBe(10);
    expect(readRentBuyHorizonYears({ code: "garbage", state: { $horizon: "soon", $years: "ten" } })).toBe(10);
    expect(readRentBuyHorizonYears({ code: "", state: { $horizon: "5.5 yr", $years: 0 } })).toBe(10);
  });

  it("keeps a saved selection after a stress patch", () => {
    const patched = `${STOCK_CODE}\n${STRESS_PATCH_TEXT}`;
    expect(readRentBuyHorizonYears({ code: patched, state: { $horizon: "5 yr", $years: 10 } })).toBe(5);
    expect(readRentBuyHorizonYears({ code: patched, state: {} })).toBe(10);
    expect(readRentBuyHorizonYears({ code: `${CUSTOM_12_CODE}\n${STRESS_PATCH_TEXT}`, state: {} })).toBe(12);
  });
});
