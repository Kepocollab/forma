import { describe, expect, it } from "vitest";
import { quotePlot } from "./quotePlot";

const tight = { filterDelay: true, strictDays: true, maxDays: 5 };
const press = { deliveryDays: 5, name: "Presse Est", totalCents: 29500 };
const office = { deliveryDays: 3, name: "Bureau Nord", totalCents: 41000 };
const unknown = { deliveryDays: null };

describe("a quote preview carries the actual decision rule, not the suppliers", () => {
  it("shows the strict deadline and sorts known arrivals without reordering the book", () => {
    const offers = [press, office];
    expect(quotePlot(offers, office, tight, true)).toEqual({
      type: "quotes", ceiling: 5, boundary: 5, title: "Limite < 5 j", unit: "j", portion: "",
      rows: [{ days: 3, chosen: true }, { days: 5, chosen: false }],
    });
    expect(offers).toEqual([press, office]);
  });
  it("keeps a deadline after the latest receipt within view", () => {
    expect(quotePlot([office], office, { ...tight, strictDays: false }, false)).toMatchObject({
      title: "Limit ≤ 5 d", ceiling: 5, boundary: 5, unit: "d",
    });
  });
  it("does not plot missing, unavailable or stale data as an arrival", () => {
    expect(quotePlot([unknown, { ...office, unavailable: true }], null, tight, true)).toBeUndefined();
    expect(quotePlot([office, unknown], unknown, tight, false)).toMatchObject({
      portion: "1 of 2", rows: [{ days: 3, chosen: false }],
    });
  });
  it("shows same-day as zero, without a manufactured delay or a division by zero", () => {
    const now = { deliveryDays: 0 };
    expect(quotePlot([now], now, { ...tight, maxDays: 0, strictDays: false }, true)).toMatchObject({
      title: "Limite ≤ 0 j", ceiling: 1, boundary: 0, rows: [{ days: 0, chosen: true }],
    });
  });
  it("does not show a disabled limit or choose either tied offer", () => {
    expect(quotePlot([press, office], null, { ...tight, filterDelay: false }, true)).toMatchObject({
      title: "Réception", boundary: null, rows: [{ days: 3, chosen: false }, { days: 5, chosen: false }],
    });
  });
  it("keeps the actual winner beyond the first five, disclosing the sample size", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ deliveryDays: i }));
    const chart = quotePlot(many, many[7]!, tight, true);
    expect(chart?.rows).toHaveLength(5);
    expect(chart?.rows.at(-1)).toEqual({ days: 7, chosen: true });
    expect(chart?.portion).toBe("5 sur 8");
    expect(chart?.ceiling).toBe(7);
  });
});
