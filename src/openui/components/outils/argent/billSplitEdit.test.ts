import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { BillSplit } from "./BillSplit";
import { pickNextPersonName } from "./BillSplitControls";
import { formatBillSummary, parseBillData, splitBill } from "./argentLogic";
import { validateBillState } from "./argentState";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface for BillSplit inline editing.",
  props: z.object({ children: z.array(BillSplit.ref) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const billLibrary = createLibrary({
  id: "bill-edit-test",
  root: "Surface",
  components: [TestSurface, BillSplit],
});

describe("BillSplit inline editing & state persistence", () => {
  it("preserves custom people & place in validateBillState and normalizes who masks", () => {
    const validated = validateBillState(
      {
        place: "Bistro Luna",
        people: ["You", "Maya", "Sam", "Leo"],
        items: [{ id: "i1", name: "Dinner", price: 120, who: [true, true] }],
        tip: 10,
        payer: 5,
      },
      2,
    );
    expect(validated).not.toBeNull();
    expect(validated?.place).toBe("Bistro Luna");
    expect(validated?.people).toEqual(["You", "Maya", "Sam", "Leo"]);
    expect(validated?.items[0]?.who).toEqual([true, true, false, false]);
    expect(validated?.payer).toBe(3);

    const legacy = validateBillState(
      { items: [{ id: "i1", name: "Salad", price: 12, who: [false, false] }], tip: 0, payer: 0 },
      3,
    );
    expect(legacy?.people).toBeUndefined();
    expect(legacy?.place).toBeUndefined();
    expect(legacy?.items[0]?.who).toEqual([true, false, false]);
  });

  it("supports adding/removing participants & items cleanly and picks natural names", () => {
    const base = parseBillData(["You", "Maya", "Sam"], ["Pasta:30:1,1,1", "Wine:24:1,1,1"], "en");
    const nextName = pickNextPersonName(base.people, false);
    expect(nextName).not.toMatch(/Friend\s*\d|Person\s*\d/i);
    const withFour = [...base.people, nextName];
    const itemsWithFour = base.items.map((it) => ({ ...it, who: [...it.who, true] }));
    const res4 = splitBill(itemsWithFour, 0, 0, withFour.length);
    expect(res4.total).toBe(54);
    expect(res4.share).toHaveLength(4);

    // Removing index 1 ("Maya") safely re-indexes who masks & payer
    const removeIdx = 1;
    const afterRemovePeople = withFour.filter((_, idx) => idx !== removeIdx);
    const afterRemoveItems = itemsWithFour.map((it) => {
      const who = it.who.filter((_, idx) => idx !== removeIdx);
      if (!who.some(Boolean)) who[0] = true;
      return { ...it, who };
    });
    const afterRemoveValidated = validateBillState(
      { place: "Cafe", people: afterRemovePeople, items: afterRemoveItems, tip: 5, payer: 2 },
      4,
    );
    expect(afterRemoveValidated?.people).toHaveLength(3);
    expect(afterRemoveValidated?.items[0]?.who).toHaveLength(3);
  });

  it("formats a clean receipt summary for clipboard copy", () => {
    const people = ["You", "Maya", "Sam"];
    const items = [{ id: "1", name: "Dinner", price: 90, who: [true, true, true] }];
    const { share, total } = splitBill(items, 10, 0, people.length);
    const summary = formatBillSummary({ place: "Bistro Luna", people, items, tip: 10, payer: 0, share, total, lang: "en" });
    expect(summary).toContain("Bistro Luna");
    expect(summary).toContain("Dinner");
    expect(summary).toContain("tip 10%");
    expect(summary).toContain("Maya");
    expect(summary).toContain("(paid)");
  });

  it("renders inline editable inputs, add composer, add person, copy summary, and reset controls", () => {
    const program = [
      '$s = ""',
      "root = Surface([b])",
      'b = BillSplit("Bistro Luna", ["You", "Maya", "Sam", "Leo"], ["Dinner:120:1,1,1,1"], 10, $s, "en")',
    ].join("\n");
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: billLibrary, isStreaming: false }));
    expect(html).toContain('data-testid="bill-add-item"');
    expect(html).toContain('data-testid="bill-add-person"');
    expect(html).toContain('data-testid="bill-copy-summary"');
    expect(html).toContain('data-testid="bill-reset"');
    expect(html).toContain('class="ttl rc-title rc-title-in"');
    expect(html).toContain('class="rc-person-in"');
    expect(html).toContain("Maya");
    expect(html).toContain("Leo");
    expect(html).not.toMatch(/Friend\s*[1-4]/i);
    expect(html).not.toContain("<select");
  });
});
