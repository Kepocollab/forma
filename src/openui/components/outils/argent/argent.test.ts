import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { createParser, createStore } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { num, setOutilClock } from "../cadre/outilKit";
import { resetOutilBudgetForTests, saveLastToolState } from "../cadre/outilBudgetStore";
import { applyOutilSelection } from "../cadre/outilSelection";
import {
  ARGENT_COMPONENTS,
  BillSplit,
  SavingsJar,
  SubDial,
  UnitPriceScale,
  WeeklyEnvelopes,
  computeScaleVerdict,
  daysLeft,
  monthlyTotal,
  nextDebit,
  parseBillData,
  parseBillPaste,
  parseEnvelopePaste,
  parseEnvelopes,
  parseSavingsPaste,
  parseScaleItem,
  parseScalePaste,
  parseSubPaste,
  parseSubs,
  perDay,
  perUnit,
  resolveArgentState,
  savingsEta,
  splitBill,
  unitInfo,
} from "./index";
import {
  validateBillState,
  validateEnvelopesState,
  validateSavingsState,
  validateScaleState,
  validateSubState,
} from "./argentState";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface container for Argent tools.",
  props: z.object({
    children: z.array(
      z.union([
        WeeklyEnvelopes.ref,
        BillSplit.ref,
        SubDial.ref,
        SavingsJar.ref,
        UnitPriceScale.ref,
      ]),
    ),
  }),
  component: ({ props, renderNode }) => createElement("div", { className: "test-surface" }, renderNode(props.children)),
});

const testLibrary = createLibrary({
  id: "argent-test",
  root: "Surface",
  components: [TestSurface, ...ARGENT_COMPONENTS],
});

const schema = testLibrary.toJSONSchema();

function expectCleanParse(program: string): void {
  const result = createParser(schema, "Surface").parse(program);
  expect(result.meta.errors).toEqual([]);
  expect(result.meta.unresolved).toEqual([]);
  expect(result.meta.orphaned).toEqual([]);
  expect(result.root?.typeName).toBe("Surface");
}

describe("Argent domain logic (parity with t-argent.js)", () => {
  beforeEach(() => {
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("06 · Enveloppes: daysLeft and perDay calculations", () => {
    expect(daysLeft(1)).toBe(6);
    expect(num(perDay(46, 6))).toBe("7,67");
    expect(perDay(-4, 6)).toBe(0);
  });

  it("07 · Addition: splitBill shares, rounding cent to payer, and tip 10%", () => {
    const items = [
      { price: 13, who: [true, false, false] },
      { price: 16, who: [false, true, false] },
      { price: 11, who: [true, false, true] },
      { price: 24, who: [true, true, true] },
      { price: 7, who: [false, false, true] },
    ];
    const r = splitBill(items, 0, 0);
    const r10 = splitBill(items, 10, 0);
    expect(num(r.share[0] ?? 0)).toBe("26,50");
    expect(num(r.share[1] ?? 0)).toBe("24");
    expect(num(r.share.reduce((a, b) => a + b, 0))).toBe(num(r.total));
    expect(num(r10.share.reduce((a, b) => a + b, 0))).toBe(num(r10.total));
  });

  it("08 · Abonnements: monthlyTotal, annual savings, and nextDebit", () => {
    const subs = parseSubs(["Salle de sport:1:29.90", "Streaming vidéo:4:13.49", "Journal en ligne:9:9.99", "Musique:18:11.99", "Stockage en ligne:22:2.99"], "fr");
    expect(num(monthlyTotal(subs))).toBe("68,36");
    const cutStreaming = subs.map((s, i) => (i === 1 ? { ...s, on: false } : s));
    expect(num(Math.round(monthlyTotal(cutStreaming) * 12 * 100) / 100)).toBe("658,44");
    expect(nextDebit(subs, 15)?.name).toBe("Musique");
  });

  it("09 · Tirelire: savingsEta calculations", () => {
    expect(savingsEta(240, 600, 25)).toBe(15);
    expect(savingsEta(240, 600, 100)).toBe(4);
    expect(savingsEta(600, 600, 25)).toBe(0);
  });

  it("10 · Prix au kilo: perUnit and unitInfo compatibility", () => {
    expect(num(perUnit(2.49, 500, "g").v)).toBe("4,98");
    expect(num(perUnit(4.29, 1, "kg").v)).toBe("4,29");
    expect(num(perUnit(1.5, 75, "cl").v)).toBe("2");
    expect(unitInfo("g")[0] === unitInfo("kg")[0]).toBe(true);
    const cmp = computeScaleVerdict(
      parseScaleItem("Pâtes, petit paquet:2.49:500:g", { name: "A", price: 1, qty: 1, unit: "kg" }),
      parseScaleItem("Pâtes, grand paquet:4.29:1:kg", { name: "B", price: 1, qty: 1, unit: "kg" }),
      "fr",
    );
    expect(cmp.verdict.winner).toBe("b");
    expect(cmp.verdict.diffPct).toBe(14);
  });
});

describe("Argent selection & paste parsers", () => {
  it("parses paste payloads for all 5 Argent tools and rejects junk", () => {
    expect(parseEnvelopePaste("12,50")).toEqual({ kind: "spend", amount: 12.5 });
    expect(parseEnvelopePaste("Loisirs:50:50")).toEqual({ kind: "upsert", name: "Loisirs", budget: 50, left: 50 });
    expect(parseEnvelopePaste("bonjour")).toBeNull();
    const billAdded = parseBillPaste("Salade 12\nCafé:3.50", 3);
    expect(billAdded).toHaveLength(2);
    expect(billAdded[0]).toMatchObject({ name: "Salade", price: 12, who: [true, true, true] });
    expect(billAdded[1]).toMatchObject({ name: "Café", price: 3.5, who: [true, true, true] });
    const subsAdded = parseSubPaste("Cloud;15;4,99\nNetflix 13,49", 10);
    expect(subsAdded).toHaveLength(2);
    expect(subsAdded[0]).toMatchObject({ name: "Cloud", day: 15, price: 4.99, on: true });
    expect(subsAdded[1]).toMatchObject({ name: "Netflix", day: 10, price: 13.49, on: true });
    expect(parseSavingsPaste("50")).toBe(50);
    expect(parseSavingsPaste("-10")).toBeNull();
    expect(parseScalePaste("3,20 750 g")).toEqual({ price: 3.2, qty: 750, unit: "g" });
    expect(parseScalePaste("inconnu")).toBeNull();
  });
  it("formats selected envelope and bill data consistently with multi-select", () => {
    const envs = parseEnvelopes(["Courses:80:46", "Sorties:40:28", "Transport:25:4"], "fr");
    const sel = applyOutilSelection({ selectedIds: [], anchorId: null }, envs[0]!.id, envs.map((e) => e.id));
    expect(sel.selectedIds).toEqual(["env-0"]);
    const d = daysLeft(1);
    const copied = `${envs[0]!.name} : reste ${num(envs[0]!.left)} € (${num(perDay(envs[0]!.left, d))} €/j)`;
    expect(copied).toBe("Courses : reste 46 € (7,67 €/j)");
    const bill = parseBillData([], [], "fr");
    expect(bill.people).toEqual(["Toi", "Léa", "Sam"]);
    expect(bill.items).toHaveLength(0);
  });
});
describe("OpenUI createParser & SSR rendering (0 errors + SVG/CSS guards)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("parses all 5 Argent components with 0 errors, 0 unresolved, 0 orphaned", () => {
    const program = [
      '$s1 = ""', '$s2 = ""', '$s3 = ""', '$s4 = ""', '$s5 = ""',
      "root = Surface([w1, w2, w3, w4, w5])",
      'w1 = WeeklyEnvelopes(["Courses:80:46", "Sorties:40:28", "Transport:25:4"], $s1, "fr")',
      'w2 = BillSplit("Chez Paulette", ["Toi", "Léa", "Sam"], ["Pizza margherita:13:1,0,0"], 5, $s2, "fr")',
      'w3 = SubDial(["Salle de sport:1:29.90", "Streaming vidéo:4:13.49"], $s3, "fr")',
      'w4 = SavingsJar("Vélo", 600, 240, 25, $s4, "fr")',
      'w5 = UnitPriceScale("Pâtes, petit paquet:2.49:500:g", "Pâtes, grand paquet:4.29:1:kg", $s5, "fr")',
    ].join("\n");
    expectCleanParse(program);
    const minimalProgram = [
      '$s1 = ""', '$s2 = ""', '$s3 = ""', '$s4 = ""', '$s5 = ""',
      "root = Surface([w1, w2, w3, w4, w5])",
      "w1 = WeeklyEnvelopes([], $s1)",
      'w2 = BillSplit("Bistrot", [], [], 0, $s2)',
      "w3 = SubDial([], $s3)",
      'w4 = SavingsJar("Vacances", 1200, 300, 50, $s4)',
      'w5 = UnitPriceScale("Riz A:2.10:500:g", "Riz B:3.80:1:kg", $s5)',
    ].join("\n");
    expectCleanParse(minimalProgram);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: testLibrary }));
    expect(html).toContain('data-outil-id="enveloppes"');
    expect(html).toContain('data-outil-id="addition"');
    expect(html).toContain('data-outil-id="abonnements"');
    expect(html).toContain('data-outil-id="tirelire"');
    expect(html).toContain('data-outil-id="kilo"');
    expect(html).toContain('data-ink="prussian"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("€/j");
    expect(html).not.toMatch(/>\s*(?:−|-)\s*(?:5|10|20)\s*</);
    // Error #4 guard: clipPath strictly on untransformed parent <g>, wrapping transformed <g class="jr-fill"> and clipped coin layer
    expect(html).toMatch(/<g clip-path="url\(#jr-c-[^"]+\)"><g class="jr-fill" style="transform:translateY\([^)]+\)">/);
    expect(html).not.toMatch(/<g[^>]*class="jr-fill"[^>]*clip-path/);
    expect(html).toMatch(/<g clip-path="url\(#jr-c-[^"]+\)"><g class="jr-fill"[^>]*>[\s\S]*?<\/g><g class="jr-coins"><\/g><\/g>/);
    expect(html).toContain('stroke="#FFF7D6"');
    expect(html).toMatch(/class="sb-save num"[^>]*data-visible="false"/);
  });

  it("hydrates persisted JSON $state via lang-core store and loadLastToolState", () => {
    const hydratedProgram = [
      `$s1 = ${JSON.stringify(JSON.stringify({ envelopes: [{ id: "e1", name: "Courses", budget: 80, left: 32 }], last: { idx: 0, amount: 14 } }))}`,
      `$s2 = ${JSON.stringify(JSON.stringify({ items: [{ id: "i1", name: "Salade", price: 12, who: [true, true, false] }], tip: 10, payer: 1 }))}`,
      `$s3 = ${JSON.stringify(JSON.stringify({ subs: [{ id: "u1", name: "Cloud", day: 15, price: 4.99, on: false }] }))}`,
      `$s4 = ${JSON.stringify(JSON.stringify({ goal: "Cargo", saved: 450, weekly: 50 }))}`,
      `$s5 = ${JSON.stringify(JSON.stringify({ a: { name: "Café", price: 3.2, qty: 250, unit: "g" }, b: { name: "Café XL", price: 9.6, qty: 1, unit: "kg" } }))}`,
      "root = Surface([w1, w2, w3, w4, w5])",
      'w1 = WeeklyEnvelopes(["Courses:80:46"], $s1, "fr")',
      'w2 = BillSplit("Chez Paulette", ["Toi", "Léa", "Sam"], ["Salade:12"], 0, $s2, "fr")',
      'w3 = SubDial(["Cloud:15:4.99"], $s3, "fr")',
      'w4 = SavingsJar("Vélo", 600, 240, 25, $s4, "fr")',
      'w5 = UnitPriceScale("A:1:1:kg", "B:2:1:kg", $s5, "fr")',
    ].join("\n");
    const parsed = createParser(schema, "Surface").parse(hydratedProgram);
    expect(parsed.meta.errors).toEqual([]);
    const store = createStore();
    store.initialize(parsed.stateDeclarations ?? {}, {});
    const envState = resolveArgentState(store.get("$s1"), "sig1", "enveloppes", validateEnvelopesState, () => ({ envelopes: [], last: null }));
    expect(envState.envelopes[0]?.left).toBe(32);
    expect(envState.last).toEqual({ idx: 0, amount: 14 });
    const billState = resolveArgentState(store.get("$s2"), "sig2", "addition", (r) => validateBillState(r, 3), () => ({ items: [] as readonly { id: string; name: string; price: number; who: readonly boolean[] }[], tip: 0, payer: 0 }));
    expect(billState.tip).toBe(10); expect(billState.payer).toBe(1);
    const subState = resolveArgentState(store.get("$s3"), "sig3", "abonnements", validateSubState, () => ({ subs: [] }));
    expect(subState.subs[0]?.on).toBe(false);
    const jarState = resolveArgentState(store.get("$s4"), "sig4", "tirelire", validateSavingsState, () => ({ goal: "Vélo", saved: 0, weekly: 5 }));
    expect(jarState).toEqual({ goal: "Cargo", saved: 450, weekly: 50 });
    const scaleState = resolveArgentState(store.get("$s5"), "sig5", "kilo", validateScaleState, () => ({
      a: { name: "A", price: 1, qty: 1, unit: "kg" as const }, b: { name: "B", price: 2, qty: 1, unit: "kg" as const },
    }));
    expect(scaleState.a.name).toBe("Café");
    // Local memory fallback matches propsSig and ignores mismatched propsSig
    saveLastToolState("tirelire", { sig: "sig-bike", data: { goal: "Vélo", saved: 310, weekly: 35 } });
    const restored = resolveArgentState("", "sig-bike", "tirelire", validateSavingsState, () => ({ goal: "Vélo", saved: 240, weekly: 25 }));
    expect(restored.saved).toBe(310);
    const fresh = resolveArgentState("", "sig-other", "tirelire", validateSavingsState, () => ({ goal: "Auto", saved: 100, weekly: 25 }));
    expect(fresh.goal).toBe("Auto");
    expect(fresh.saved).toBe(100);
    // English SSR rendering check (chrome-free object copy)
    const enHtml = renderToStaticMarkup(createElement(Renderer, { response: 'root = Surface([w4])\n$s = ""\nw4 = SavingsJar("Bike", 600, 240, 25, $s, "en")', library: testLibrary }));
    expect(enHtml).toContain("Bike");
    expect(enHtml).toContain("Per week");
  });

  it("enforces Error #7 z-index flap sync, 12px SVG floor, and zero native blue in outils-argent.css", () => {
    const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
    const css = read("src/styles/outils-argent.css");
    const subTsx = read("src/openui/components/outils/argent/SubDial.tsx");
    const enTsx = read("src/openui/components/outils/argent/WeeklyEnvelopes.tsx");
    const jarTsx = read("src/openui/components/outils/argent/SavingsJar.tsx");
    const scaleTsx = read("src/openui/components/outils/argent/UnitPriceScale.tsx");
    const billTsx = read("src/openui/components/outils/argent/BillSplit.tsx");
    expect(css).toContain(".bl-pan text { font-size: 12px;");
    expect(css).not.toMatch(/font-size:\s*11px/);
    expect(css).toMatch(/\.en-flap\s*\{[^}]*transition:\s*transform 300ms[^}]*z-index 0s 150ms/s);
    expect(css).toMatch(/\.en-env\.is-open \.en-flap\s*\{[^}]*rotateX\(180deg\)[^}]*z-index:\s*0/s);
    expect(css).toMatch(/\.en-row\s*\{[^}]*margin-top:\s*4[0-9]px/s);
    expect(css).toMatch(/\.en-name\s*\{[^}]*min-height:\s*(?:2[89]|3[0-9])px/s);
    expect(css).toMatch(/\.en-name-wrap[\s\S]*?::after\s*\{[^}]*transform:\s*scaleX\(0\)[^}]*transition:\s*transform 280ms var\(--ease-settle\)/s);
    expect(css).toMatch(/\.obj \.en-env\[data-selected="true"\]\s*\{[^}]*box-shadow:\s*none/s);
    expect(css).not.toMatch(/#0066cc|rgb\(\s*0\s*,\s*102\s*,\s*204\s*\)/i);
    expect(subTsx).toMatch(/dialPolar\(dialAngle\(d\),\s*(?:59|6[0-9])\)/);
    expect(subTsx).toMatch(/r="82"/);
    expect(enTsx).toContain('target?.closest(".en-env, .en-spend, .outil-ctx-menu")');
    expect(enTsx).toMatch(/className="en-name"[\s\S]*?onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
    expect(enTsx).toContain("inert={readOnly ? true : undefined}");
    expect(jarTsx).toContain("<SkyNumberInput");
    expect(jarTsx).toContain("inert={readOnly ? true : undefined}");
    expect(subTsx).toContain('data-visible={annualSaved > 0.004 ? "true" : "false"}');
    expect(css).toMatch(/\.sb-save\s*\{[^}]*min-height:\s*20px[^}]*line-height:\s*20px[^}]*opacity:\s*0[^}]*transition:\s*opacity 180ms var\(--ease-settle\)/s);
    expect(css).toContain('.sb-save[data-visible="true"]');
    expect(css).not.toContain(".sb-save:empty");
    expect(jarTsx).toMatch(/<g clipPath=\{`url\(#jr-c-\$\{uid\}\)`\}>\s*<g ref=\{fillRef\}[\s\S]*?<\/g>\s*<g ref=\{coinsDropRef\}/);
    expect(jarTsx).toContain("<linearGradient");
    expect(jarTsx).toContain("#F7DC88");
    expect(jarTsx).toContain("#A66E14");
    expect(jarTsx).toContain("liftLid");
    expect(scaleTsx).toContain('closest("input, button, label")');
    expect(css).toContain(".obj :where(.en-pocket, .rc-w, .rc-person)");
    expect(css).toContain(".obj :where(.en-name, .jr-name, .bl-name, .bl-price, .bl-q)");
    const rovingRules = [/\.rc-tip\s*\{[^}]*position:\s*relative/s, /\.rc-tot\s*\{[^}]*position:\s*relative/s, /\.sb-list-wrap\s*\{[^}]*position:\s*relative/s,
      /\.rc-tip > :not\(\.forma-roving-pill\)\s*\{[^}]*position:\s*relative;\s*z-index:\s*1/s, /\.rc-person\s*\{[^}]*position:\s*relative;\s*z-index:\s*1/s,
      /\.sb-list li \.switch\s*\{[^}]*position:\s*relative;\s*z-index:\s*1/s, /\.rc-tip \.chip:hover\s*\{[^}]*background:\s*transparent/s];
    rovingRules.forEach((rule) => expect(css).toMatch(rule));
    expect(css).toContain('.obj .bl-tag[data-k][data-selected="true"]');
    expect([enTsx.includes('className="en-row" data-no-drag=""'), enTsx.includes('className="en-spend" data-no-drag=""'), billTsx.includes('className="rc-items" data-no-drag=""'),
      subTsx.includes('sb-list-wrap"') && subTsx.includes('data-no-drag=""'), jarTsx.includes('className="jr-rate" data-no-drag=""'), scaleTsx.includes('className="bl-tags" data-no-drag=""')].every(Boolean)).toBe(true);
  });
});
