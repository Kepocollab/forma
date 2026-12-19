import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { formaLibrary } from "../../../library";
import { FormaHostContext, type FormaHost } from "../../../hostContext";
import { setOutilClock } from "../cadre/outilKit";
import { resetOutilBudgetForTests } from "../cadre/outilBudgetStore";
import { WeeklyEnvelopes } from "./WeeklyEnvelopes";
import { detectEnvelopePeriod, monthDaysLeft } from "./argentLogic";
import { extractOutilArgs } from "@/engine/outilsArgsExtract";
import { buildOutilCall } from "@/engine/outilsCatalog";

const EagerSurface = defineComponent({
  name: "Surface",
  description: "Eager SSR test surface.",
  props: z.object({ children: z.array(WeeklyEnvelopes.ref) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const eagerLibrary = createLibrary({
  id: "envelopes-period-test",
  root: "Surface",
  components: [EagerSurface, WeeklyEnvelopes],
});

function renderWithHost(program: string, lang: "fr" | "en", prompt?: string): string {
  const host: FormaHost = {
    workspaceId: "test-envelopes",
    lang,
    currency: "EUR",
    prompt,
    readOnly: false,
    run: null,
    progress: null,
    stop: () => undefined,
    regenerate: () => undefined,
  };
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: host },
      createElement(Renderer, { response: program, library: eagerLibrary }),
    ),
  );
}

describe("WeeklyEnvelopes monthly vs weekly period (P4)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    // Saturday Dec 19, 2026: 2 days left in ISO week, 13 days left in December (inclusive).
    setOutilClock(new Date(2026, 11, 19, 12, 0, 0, 0), true);
  });

  it("computes remaining calendar days in the month accurately across edge dates", () => {
    expect(monthDaysLeft(new Date(2026, 11, 19))).toBe(13);
    expect(monthDaysLeft(new Date(2026, 11, 15))).toBe(17);
    expect(monthDaysLeft(new Date(2026, 11, 31))).toBe(1);
    expect(monthDaysLeft(new Date(2026, 1, 1))).toBe(28);
    expect(monthDaysLeft(new Date(2028, 1, 1))).toBe(29);
  });

  it("detects monthly vs weekly cadence from explicit prop or prompt", () => {
    expect(detectEnvelopePeriod("month", "Weekly budget")).toBe("month");
    expect(detectEnvelopePeriod("week", "Monthly budget")).toBe("week");
    expect(detectEnvelopePeriod(undefined, "Monthly budget envelopes: Groceries 400, Dining 300")).toBe("month");
    expect(detectEnvelopePeriod(undefined, "Enveloppes de budget mensuel")).toBe("month");
    expect(detectEnvelopePeriod(undefined, "Budget de la semaine")).toBe("week");
  });

  it("renders Month + 13 days left and divides by 13 (not 2) on Dec 19 when period is 'month'", () => {
    const monthlyProgram = [
      "root = Surface([env])",
      '$st = ""',
      'env = WeeklyEnvelopes(["Groceries:400:400", "Transport:150:150", "Dining:300:300"], $st, "en", "month")',
    ].join("\n");

    const parsed = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(monthlyProgram);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);

    const html = renderWithHost(monthlyProgram, "en", "Monthly budget envelopes: Groceries 400, Transport 150, Dining 300");
    expect(html).toContain("Month");
    expect(html).toContain("13 days left");
    expect(html).not.toContain("2 days left");
    // 850 / 13 = 65.38 -> floor = 65 (never 850 / 2 = 425)
    expect(html).not.toContain("425");
    expect(html).toContain(">6<");
    expect(html).toContain(">5<");
  });

  it("infers monthly period from host prompt even when 4th positional argument is omitted", () => {
    const omittedPeriodProgram = [
      "root = Surface([env])",
      '$st = ""',
      'env = WeeklyEnvelopes(["Courses:400:400", "Transport:150:150", "Sorties:300:300"], $st, "fr")',
    ].join("\n");
    const frHtml = renderWithHost(omittedPeriodProgram, "fr", "Budget mensuel en enveloppes : Courses 400, Transport 150, Sorties 300");
    expect(frHtml).toContain("Mois");
    expect(frHtml).toContain("13 jours restants");
    expect(frHtml).not.toContain("2 jours restants");
  });

  it("extracts monthly period and category amounts in offline outilsArgsExtract & buildOutilCall", () => {
    const args = extractOutilArgs("enveloppes", "Monthly budget envelopes: Groceries 400€, Transport 150€, Dining 300€", undefined, "en");
    expect(args.period).toBe("month");
    expect(args.envelopes).toEqual(["Groceries:400:400", "Transport:150:150", "Dining:300:300"]);
    const call = buildOutilCall("enveloppes", "en", "$stEnveloppes", args);
    expect(call).toContain(', "month")');
  });
});
