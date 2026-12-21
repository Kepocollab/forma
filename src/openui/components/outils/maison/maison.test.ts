import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  addSharedTimer,
  appendSharedShoppingItems,
  clearLastToolState,
  getSharedShoppingItems,
  getSharedTimers,
  resetOutilBudgetForTests,
  setOutilClock,
} from "../cadre";
import {
  ChoreWheel,
  DEFAULT_RECIPE_INGREDIENTS,
  DISHES,
  LoanTags,
  MAISON_COMPONENTS,
  OVERDUE_DAYS,
  RecipeCard,
  ShoppingList,
  WeeklyMenu,
  assignChores,
  catOf,
  cordY,
  defaultMenu,
  fmtRecipeQty,
  formatLoanReminder,
  ingredientsOf,
  mergeSharedIntoShopping,
  parseLoanEntry,
  parseMenuMeals,
  parseRecipeIngredient,
  parseShoppingItem,
  parseShoppingPaste,
  scaleRecipeQty,
} from "./index";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test root surface for Maison OpenUI parser verification.",
  props: z.object({
    children: z.array(
      z.union([
        ShoppingList.ref,
        WeeklyMenu.ref,
        RecipeCard.ref,
        ChoreWheel.ref,
        LoanTags.ref,
      ]),
    ),
  }),
  component: ({ props, renderNode }) =>
    createElement("div", null, ...(props.children ?? []).map((n, i) => createElement("div", { key: i }, renderNode(n)))),
});

const maisonTestLibrary = createLibrary({
  id: "maison-test",
  root: "Surface",
  components: [TestSurface, ...MAISON_COMPONENTS],
});

const schema = maisonTestLibrary.toJSONSchema();

function expectCleanParse(program: string): void {
  const result = createParser(schema, "Surface").parse(program);
  expect(result.meta.errors).toEqual([]);
  expect(result.meta.unresolved).toEqual([]);
  expect(result.meta.orphaned).toEqual([]);
  expect(result.root?.typeName).toBe("Surface");
}

describe("Maison pure logic (ported from t-maison.js tests)", () => {
  it("ShoppingList: auto-categorizes aisles and parses quantities", () => {
    expect(catOf("lait demi-écrémé")).toBe("Frais");
    expect(catOf("Lait de coco")).toBe("Épicerie");
    const baguettes = parseShoppingItem("2 baguettes");
    expect(`${baguettes.q} ${catOf(baguettes.name)}`).toBe("2 Boulangerie");
    expect(catOf("Pommes de terre")).toBe("Fruits & légumes");
    expect(catOf("truc")).toBe("Divers");
  });

  it("ShoppingList: parses multi-line or comma-separated pasted lists cleanly", () => {
    const parsed = parseShoppingPaste("2 avocats\nLait, Pain\n• 3 tomates");
    expect(parsed).toEqual([
      { q: 2, name: "Avocats" },
      { q: 1, name: "Lait" },
      { q: 1, name: "Pain" },
      { q: 3, name: "Tomates" },
    ]);
    expect(parsed.map((p) => catOf(p.name))).toEqual([
      "Fruits & légumes",
      "Frais",
      "Boulangerie",
      "Fruits & légumes",
    ]);
  });

  it("WeeklyMenu: collects unique upcoming ingredients and ignores past days & restes", () => {
    const tuesdayMenu = defaultMenu(1);
    const ing = ingredientsOf(tuesdayMenu, 1);
    expect(ing).toHaveLength(18);
    expect(DISHES.restes[1]).toHaveLength(0);
    expect(ing.includes("Courgettes")).toBe(false);

    const custom = parseMenuMeals(["Mar. soir : Curry de lentilles", "Mer. midi : Pâtes au pesto"], 1);
    expect(custom[1]?.[1]).toBe("curry");
    expect(custom[2]?.[0]).toBe("pesto");
  });

  it("RecipeCard: scales ingredients with culinary rounding and formats fractions", () => {
    expect(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[0]!, 6)).toBe(375);
    expect(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[1]!, 3)).toBe(3);
    expect(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[1]!, 1)).toBe(1);
    expect(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[2]!, 1)).toBe(13);
    expect(fmtRecipeQty(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[4]!, 2))).toBe("½");
    expect(fmtRecipeQty(scaleRecipeQty(DEFAULT_RECIPE_INGREDIENTS[4]!, 6))).toBe("1 ½");

    expect(parseRecipeIngredient("100 g chocolat")).toEqual({
      baseQty: 100,
      unit: "g",
      name: "chocolat",
      kind: "g",
    });
  });

  it("ChoreWheel: rotates assignments cyclically across weeks", () => {
    expect(assignChores(0)[0]?.[1]).toBe("Vaisselle");
    expect(assignChores(1)[0]?.[1]).toBe("Linge");
    expect(assignChores(1)[3]?.[1]).toBe("Vaisselle");
    expect(assignChores(4)[2]?.[1]).toBe(assignChores(0)[2]?.[1]);
  });

  it("LoanTags: detects >21d overdue, evaluates catenary cord, parses paste & formats reminder", () => {
    expect(23 > OVERDUE_DAYS).toBe(true);
    expect(9 > OVERDUE_DAYS).toBe(false);
    expect(cordY(0.5)).toBe(38);

    expect(parseLoanEntry("Perceuse:Sam")).toEqual({ item: "Perceuse", person: "Sam", days: 0, dir: "out" });
    expect(parseLoanEntry("Tente:Noé:4:in")).toEqual({ item: "Tente", person: "Noé", days: 4, dir: "in" });
    expect(
      formatLoanReminder({ id: "1", item: "Perceuse", person: "Sam", days: 23, dir: "out" }, "fr"),
    ).toContain("Sam");
  });
});

describe("Maison OpenUI parser (createParser 0 errors)", () => {
  it("parses all 5 Maison OpenUI components cleanly", () => {
    expectCleanParse([
      '$s = ""',
      "root = Surface([w1, w2, w3, w4, w5])",
      'w1 = ShoppingList("Courses", ["3 avocats", "Lait"], $s, "fr")',
      'w2 = WeeklyMenu(["Mar. soir : Curry de lentilles"], $s, "fr")',
      'w3 = RecipeCard("Crêpes", 4, ["250 g farine", "4 œufs"], ["Mélanger"], $s, "fr")',
      'w4 = ChoreWheel(["Toi", "Léa", "Sam", "Noé"], ["Vaisselle", "Linge", "Poubelles", "Ménage"], $s, "fr")',
      'w5 = LoanTags(["Perceuse:Sam:23:out"], $s, "fr")',
    ].join("\n"));
  });
});

describe("Maison Renderer & cross-tool shared entities", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    ["courses", "menu", "recette", "corvees", "prets"].forEach((id) => clearLastToolState(id));
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("renders all 5 components inside OutilFrame (terra ink, zero <select>)", () => {
    const program = [
      '$s1 = ""',
      '$s2 = ""',
      '$s3 = ""',
      '$s4 = ""',
      '$s5 = ""',
      "root = Surface([c, m, r, w, l])",
      'c = ShoppingList("Courses", [], $s1, "fr")',
      'm = WeeklyMenu([], $s2, "fr")',
      'r = RecipeCard("Crêpes", 4, [], [], $s3, "fr")',
      'w = ChoreWheel([], [], $s4, "fr")',
      'l = LoanTags([], $s5, "fr")',
    ].join("\n");

    const html = renderToStaticMarkup(
      createElement(Renderer, { response: program, library: maisonTestLibrary, isStreaming: false }),
    );
    expect(html).toContain('data-outil-id="courses"');
    expect(html).toContain('data-outil-id="menu"');
    expect(html).toContain('data-outil-id="recette"');
    expect(html).toContain('data-outil-id="corvees"');
    expect(html).toContain('data-outil-id="prets"');
    expect(html).toContain('data-ink="terra"');
    expect(html).not.toContain("<select");
    expect(html).toContain("30 min");
    expect(html).toContain("Perceuse");
    expect(html).toContain("Ajouter les ingrédients à la liste");
  });

  it("links WeeklyMenu -> ShoppingList via shared shopping store with menu badge & aisle sort", () => {
    const ing = ingredientsOf(defaultMenu(1), 1);
    appendSharedShoppingItems(ing.map((label) => ({ label, category: catOf(label), source: "menu" })));
    const shared = getSharedShoppingItems();
    expect(shared).toHaveLength(18);
    expect(shared.some((s) => s.label === "Basilic" && s.source === "menu")).toBe(true);

    const merged = mergeSharedIntoShopping({ items: [], absorbedIds: [], seq: 0 }, shared);
    expect(merged).not.toBeNull();
    const basilic = merged!.next.items.find((i) => i.name === "Basilic");
    expect(basilic?.cat).toBe("Fruits & légumes");
    expect(basilic?.src).toBe("menu");

    const rendered = renderToStaticMarkup(
      createElement(Renderer, {
        response: '$s = ""\nroot = Surface([ShoppingList("Courses", [], $s, "fr")])',
        library: maisonTestLibrary,
        isStreaming: false,
      }),
    );
    expect(rendered).toContain("Basilic");
    expect(rendered).toContain('class="cl-src">menu<');
  });

  it("scales default 4-person RecipeCard ingredients when servings prop is 6", () => {
    const rendered = renderToStaticMarkup(
      createElement(Renderer, {
        response: '$s = ""\nroot = Surface([RecipeCard("Crêpes", 6, [], [], $s, "fr")])',
        library: maisonTestLibrary,
        isStreaming: false,
      }),
    );
    expect(rendered).toContain('aria-label="375"');
    expect(rendered).toContain('aria-label="1 ½"');
  });

  it("links RecipeCard -> KitchenTimer via shared timer store (30 min)", () => {
    const created = addSharedTimer({ label: "Crêpes", seconds: 30 * 60, source: "recette" });
    expect(created.seconds).toBe(1800);
    expect(created.source).toBe("recette");
    expect(getSharedTimers()).toHaveLength(1);
    expect(getSharedTimers()[0]?.label).toBe("Crêpes");
  });

  it("renders ×1 stepper quantity on single-unit ShoppingList items (Error #22) and 2x2 LoanTags mobile CSS (Error #19)", () => {
    const html = renderToStaticMarkup(
      createElement(Renderer, {
        response: '$s = ""\nroot = Surface([ShoppingList("Courses", ["Lait", "3 avocats"], $s, "fr")])',
        library: maisonTestLibrary,
        isStreaming: false,
      }),
    );
    expect(html).toContain('aria-label="×1"');
    expect(html).toContain('aria-label="×3"');
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    expect(css).toMatch(/@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.ln-tags\s*\{[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  });

  it("keeps ShoppingList steppers fluid (fixed flow, soft reveal) and clears the bottom aisle title", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    expect(css).toMatch(/\.cl-b\s*\{[^}]*width:\s*28px;[^}]*opacity:\s*0;[^}]*transform:\s*scale\(0\.82\);[^}]*pointer-events:\s*none;[^}]*transition:\s*opacity 180ms var\(--ease-settle\), transform 220ms var\(--ease-settle\), background-color 140ms var\(--ease-tactile\)/);
    expect(css).not.toMatch(/\.cl-b\s*\{[^}]*visibility:\s*hidden/);
    expect(css).toMatch(/\.cl-it:focus-within \.cl-b,\s*\.cl-it\[data-selected="true"\] \.cl-b\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*scale\(1\);[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/@media \(hover: hover\)[\s\S]*?\.cl-it:hover \.cl-b\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*scale\(1\);[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.cl-it \.cl-b:active\s*\{[^}]*transform:\s*scale\(0\.9\)/);
    expect(css).toMatch(/@media \(hover: none\)[^{]*\{\s*\.cl-b\s*\{[^}]*opacity:\s*1/);
    expect(css).toMatch(/\.cl-body\s*\{[^}]*padding-bottom:\s*14px;[^}]*scroll-padding-bottom:\s*14px/);
    expect(css).toMatch(/\.cl-foot\s*\{[^}]*min-height:\s*32px/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?:is\([^)]*\.cl\b[^)]*\)\s*\*[\s\S]*?animation:\s*none !important;\s*transition:\s*none !important;/);
  });

  it("keeps popover, keyboard-focus and form-validation contracts (Vague 2 audit)", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    expect(css).toMatch(/\.mn-pop\s*\{[^}]*width:\s*min\(204px,\s*calc\(100vw\s*-\s*16px\)\)/);
    expect(css).toMatch(/\.wh-inner:focus-visible\s+\.wh-disc\s*\{[^}]*stroke-width:\s*2\.8/);
    const loanSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/LoanTags.tsx"), "utf8");
    expect(loanSrc).toContain("noValidate");
    expect(loanSrc).toContain('matchMedia("(max-width: 480px)")');
    const menuSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/WeeklyMenu.tsx"), "utf8");
    const popSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/WeeklyMenuPopover.tsx"), "utf8");
    expect(popSrc).toContain("createPortal");
    expect(menuSrc).toContain("cellEl.getBoundingClientRect()");
  });
});
