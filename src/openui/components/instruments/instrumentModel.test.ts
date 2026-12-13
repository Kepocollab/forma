import { describe, expect, it } from "vitest";
import { budgetStatus, dayStatus, parseMoney, readBudget } from "./instrumentModel";
import { collisions, movePiece, readLayout, type Piece } from "./spatialModel";

const piece = (x: number, y: number, group?: string): Piece => ({ x, y, w: 1, h: 1, placed: true, group });
describe("space is not a photo with notes", () => {
  it("only flags physical overlap of measured footprints, not adjoining edges", () => {
    const pieces = { a: piece(1, 2), b: piece(2, 2), c: { ...piece(1, 2), w: null }, d: { ...piece(1, 2), placed: false } };
    expect(collisions(pieces)).toEqual([]);
    expect(collisions({ ...pieces, b: piece(1.9, 2) })).toEqual([["a", "b"]]);
  });
  it("preserves pair spacing at the edge, including the second item's width", () => {
    const pieces = { a: piece(1, 2, "ab"), b: piece(2, 2, "ab"), c: piece(3, 5) };
    const next = movePiece(pieces, "a", 9, 0, 8, 6);
    expect(next.a).toMatchObject({ x: 6.5, y: 0.5 });
    expect(next.b).toMatchObject({ x: 7.5, y: 0.5 });
    expect(next.c).toEqual(pieces.c);
    expect(readLayout(JSON.stringify({ pieces: next })).pieces).toEqual(next);
    expect(readLayout("no").pieces).toEqual({});
  });
});
describe("amounts are not column labels", () => {
  const rows = [280, 180, 140, 70, 90].map((amount, index) => ({ id: "n"+index, amount }));
  it("holds the available margin on transfer, changes it on edit, never invents missing prices", () => {
    expect(budgetStatus(rows, 900, readBudget('{"n1":"Paid"}')).remaining).toBe(14000);
    expect(budgetStatus(rows, 900, readBudget('{"amounts":{"n1":200},"moves":{"n1":"Paid"}}')).remaining).toBe(12000);
    expect(budgetStatus(rows, 900, readBudget('{"amounts":{"n1":null}}')).remaining).toBeNull();
    expect(budgetStatus(rows, undefined, readBudget(""))).toMatchObject({ remaining:null,total:76000 });
    expect(budgetStatus([{id:"a",amount:0.1},{id:"b",amount:0.2}],0.3,readBudget("")).remaining).toBe(0);
    expect(parseMoney("1 249,20")).toBe(1249.2);
    expect(parseMoney("1,2.4")).toBeUndefined();
  });
  it("does not claim finished work is late", () => {
    const steps = [{id:"x",label:"Delivery",daysBefore:4}];
    expect(dayStatus(steps, 3, "{}")[0]?.late).toBe(1);
    expect(dayStatus(steps, 3, '{"x":true}')[0]?.late).toBe(0);
    expect(dayStatus(steps, 4, '{"x":"true"}')[0]?.done).toBe(false);
  });
});
