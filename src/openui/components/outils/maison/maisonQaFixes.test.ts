/* Regression tests for Maison QA fixes (EN-15 WeeklyMenuPopover portal & EN-18 LoanTags pointer-events). */
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { resetOutilBudgetForTests, setOutilClock } from "../cadre";
import { LoanTags, MAISON_COMPONENTS, WeeklyMenu } from "./index";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface for Maison QA regression checks.",
  props: z.object({ children: z.array(z.union([WeeklyMenu.ref, LoanTags.ref])) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const lib = createLibrary({ id: "maison-qa-fixes", root: "Surface", components: [TestSurface, ...MAISON_COMPONENTS] });

describe("Maison QA Wave 1 fixes (EN-15 & EN-18)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("EN-15: WeeklyMenuPopover uses document.body portal, viewport left/top, z-index 2147482900, and zero clipPath hit-blocking", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    const popSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/WeeklyMenuPopover.tsx"), "utf8");
    const menuSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/WeeklyMenu.tsx"), "utf8");

    expect(popSrc).toContain("createPortal(node, document.body)");
    expect(popSrc).toContain("popEl.style.left");
    expect(popSrc).toContain("popEl.style.top");
    expect(popSrc).toContain('data-no-drag=""');
    expect(popSrc).not.toContain("clipPath");
    expect(menuSrc).toContain("cellEl.getBoundingClientRect()");
    expect(css).toMatch(/\.mn-pop\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*2147482900;[^}]*pointer-events:\s*auto;/);
    expect(css).toContain(".mn-pop[data-closing]");

    const html = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = Surface([WeeklyMenu([], $s, "en")])', library: lib, isStreaming: false }),
    );
    expect(html).toContain("Mon");
    expect(html).toContain("Sun");
    expect(html).toContain('class="mn-grid forma-roving-host"');
  });

  it("EN-18: LoanTags prevents .ln-tags / .ln-cord from intercepting .ln-tag pointer events", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    const stageSrc = fs.readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/maison/LoanTagsStage.tsx"), "utf8");

    expect(css).toMatch(/\.ln-stage\s*\{[^}]*pointer-events:\s*none;/);
    expect(css).toMatch(/\.ln-cord\s*\{[^}]*pointer-events:\s*none;/);
    expect(css).toMatch(/\.ln-tags\s*\{[^}]*pointer-events:\s*none;/);
    expect(css).toMatch(/\.ln-tag\s*\{[^}]*z-index:\s*2;[^}]*pointer-events:\s*auto;/);
    expect(css).toMatch(/\.ln-tag::before\s*\{[^}]*pointer-events:\s*none;/);
    expect(stageSrc).toContain('data-no-drag=""');
    for (const rel of ["src/styles/motion.css", "src/styles/avatarSize.css"]) {
      const globalCss = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(globalCss).not.toMatch(/(?:^|[,\s{]):active\s*\{[^}]*transform:\s*none/m);
    }

    const html = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = Surface([LoanTags(["Drill:Sam:5:out"], $s, "en")])', library: lib, isStreaming: false }),
    );
    expect(html).toContain("Drill");
    expect(html).toContain("Sam");
    expect(html).toContain('data-no-drag=""');
    expect(html).toContain('class="ln-tag');
  });
});
