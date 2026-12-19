import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { LivePreviewField } from "@/components/companion/LivePreviewField";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { NotebookBoard } from "@/openui/components/notebook/NotebookBoard";
import { buildToolStrictPrompt } from "@/openui/toolStrictPrompts";
import { BillSplit } from "../argent/BillSplit";
import { WeeklyMenu } from "../maison/WeeklyMenu";
import { HabitGrid } from "../vivant/HabitGrid";
import { PillBox } from "../vivant/PillBox";
import { buildDriveDocs, formatCalendarCopy, formatGmailCopy } from "../workspace/workspaceLogic";
import { clearLastToolState, resetOutilBudgetForTests, setOutilClock } from "./index";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test root surface for language parity verification.",
  props: z.object({
    children: z.array(z.union([BillSplit.ref, HabitGrid.ref, PillBox.ref, WeeklyMenu.ref, NotebookBoard.ref])),
  }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const parityLibrary = createLibrary({
  root: "Surface",
  components: [TestSurface, BillSplit, HabitGrid, PillBox, WeeklyMenu, NotebookBoard],
});

function makeHost(lang: "fr" | "en"): FormaHost {
  return {
    workspaceId: "parity-test",
    lang,
    readOnly: false,
    run: null,
    progress: null,
    stop: () => undefined,
    regenerate: () => undefined,
  };
}

function renderProgram(program: string, hostLang: "fr" | "en"): string {
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: makeHost(hostLang) },
      createElement(Renderer, { response: program, library: parityLibrary, publishObservability: false }),
    ),
  );
}

function extractReadableSub12FontSizes(css: string): string[] {
  const hits: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const selector = match[1]?.trim() ?? "";
    const body = match[2] ?? "";
    if (/\.wd-ex-mini-/.test(selector) || /\/\*.*\*\//.test(selector) && !selector.includes(".")) continue;
    for (const f of body.matchAll(/font-size\s*:\s*([0-9.]+)px/gi)) {
      const px = Number(f[1]);
      if (Number.isFinite(px) && px < 12) hits.push(`${selector} -> font-size:${px}px`);
    }
    for (const f of body.matchAll(/font\s*:[^;]*?\b([0-9.]+)px\s*\//gi)) {
      const px = Number(f[1]);
      if (Number.isFinite(px) && px < 12) hits.push(`${selector} -> font:${px}px/`);
    }
  }
  return hits;
}

describe("Simulated desktop 12px font floor", () => {
  it("keeps desktop icon labels, taskbar clock date, and explorer UI labels >= 12px", () => {
    const desktopCss = readFileSync(resolve(process.cwd(), "src/styles/windowsDesktop.css"), "utf8");
    const taskbarCss = readFileSync(resolve(process.cwd(), "src/styles/windowsTaskbar.css"), "utf8");
    const explorerCss = readFileSync(resolve(process.cwd(), "src/styles/windowsExplorer.css"), "utf8");

    expect(extractReadableSub12FontSizes(desktopCss)).toEqual([]);
    expect(extractReadableSub12FontSizes(taskbarCss)).toEqual([]);
    expect(extractReadableSub12FontSizes(explorerCss)).toEqual([]);

    expect(desktopCss).toMatch(/\.wd-icon\s*\{[^}]*font:\s*\d+\s+12px\/1\.25/);
    expect(taskbarCss).toMatch(/\.wd-clock-date\s*\{[^}]*font-size:\s*12px/);
  });
});

describe("Strict FR/EN language parity (explicit & inherited host lang)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    clearLastToolState("addition");
    clearLastToolState("habitudes");
    clearLastToolState("pilulier");
    clearLastToolState("menu");
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("renders BillSplit in English without Addition, Pourboire, or Chez Paulette (explicit and inherited)", () => {
    const explicit = renderProgram([
      '$s = ""',
      'w = BillSplit("Addition", [], ["Addition:12:1,1,1"], 0, $s, "en")',
      "root = Surface([w])",
    ].join("\n"), "fr");
    const inherited = renderProgram([
      '$s = ""',
      'w = BillSplit("", [], ["Addition:12:1,1,1"], 0, $s)',
      "root = Surface([w])",
    ].join("\n"), "en");

    for (const html of [explicit, inherited]) {
      expect(html).toContain('value="Bill"');
      expect(html).toContain(">Tip<");
      expect(html).not.toMatch(/Addition|Pourboire|Chez Paulette/);
    }
  });

  it("renders HabitGrid and PillBox day headers as M T W T F S S in EN (explicit and inherited)", () => {
    const expectedDays = /M<\/span><span[^>]*>T<\/span><span[^>]*>W<\/span><span[^>]*>T<\/span><span[^>]*>F<\/span><span[^>]*>S<\/span><span[^>]*>S<\/span>/;
    const explicit = renderProgram([
      '$h = ""',
      '$p = ""',
      'w1 = HabitGrid([], $h, "en")',
      'w2 = PillBox([], $p, "en")',
      "root = Surface([w1, w2])",
    ].join("\n"), "fr");
    const inherited = renderProgram([
      '$h = ""',
      '$p = ""',
      "w1 = HabitGrid([], $h)",
      "w2 = PillBox([], $p)",
      "root = Surface([w1, w2])",
    ].join("\n"), "en");

    for (const html of [explicit, inherited]) {
      const hbHeaders = html.match(/class="hb-dh[^"]*"[^>]*>([A-Z])<\/span>/g)?.map((s) => s.slice(-8, -7)) ?? [];
      expect(hbHeaders).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
      expect(html).toMatch(expectedDays);
      expect(html).not.toContain(">J<");
      expect(html).not.toContain(">V<");
    }
  });

  it("renders WeeklyMenu day labels in English (Mon..Sun) with zero French day abbreviations", () => {
    const inherited = renderProgram([
      '$m = ""',
      "w = WeeklyMenu([], $m)",
      "root = Surface([w])",
    ].join("\n"), "en");
    for (const day of ["Mon.", "Tue.", "Wed.", "Thu.", "Fri.", "Sat.", "Sun."]) {
      expect(inherited).toContain(day);
    }
    expect(inherited).not.toMatch(/Lun\.|Mar\.|Mer\.|Jeu\.|Ven\.|Sam\.|Dim\./);
  });

  it("renders NotebookBoard and LivePreviewField paper labels as Lined/Grid in EN and Ligné/Grille in FR", () => {
    const enNb = renderProgram([
      '$n1 = ""',
      '$n2 = ""',
      'w1 = NotebookBoard("Notes", "lined", ["• First"], $n1)',
      'w2 = NotebookBoard("Plan", "grid", ["• Box"], $n2, "en")',
      "root = Surface([w1, w2])",
    ].join("\n"), "en");
    expect(enNb).toContain(">Lined<");
    expect(enNb).toContain(">Grid<");
    expect(enNb).not.toMatch(/Ligné|Grille/);

    const enGallery = renderToStaticMarkup(createElement(LivePreviewField, { workspaces: [], lang: "en" }));
    expect(enGallery).toContain(">Lined<");
    expect(enGallery).toContain(">Grid<");
    expect(enGallery).not.toMatch(/Ligné|Grille/);

    const frNb = renderProgram([
      '$n1 = ""',
      '$n2 = ""',
      'w1 = NotebookBoard("Notes", "lined", ["• Un"], $n1, "fr")',
      'w2 = NotebookBoard("Plan", "grid", ["• Case"], $n2)',
      "root = Surface([w1, w2])",
    ].join("\n"), "fr");
    expect(frNb).toContain(">Ligné<");
    expect(frNb).toContain(">Grille<");
  });

  it("keeps FR parity for BillSplit, HabitGrid, PillBox, and WeeklyMenu", () => {
    const frHtml = renderProgram([
      '$b = ""',
      '$h = ""',
      '$p = ""',
      '$m = ""',
      'w1 = BillSplit("", [], [], 0, $b)',
      "w2 = HabitGrid([], $h)",
      "w3 = PillBox([], $p)",
      "w4 = WeeklyMenu([], $m)",
      "root = Surface([w1, w2, w3, w4])",
    ].join("\n"), "fr");
    expect(frHtml).toContain('value="Chez Paulette"');
    expect(frHtml).toContain(">Pourboire<");
    const hbHeaders = frHtml.match(/class="hb-dh[^"]*"[^>]*>([A-Z])<\/span>/g)?.map((s) => s.slice(-8, -7)) ?? [];
    expect(hbHeaders).toEqual(["L", "M", "M", "J", "V", "S", "D"]);
    expect(frHtml).toContain("Lun.");
    expect(frHtml).toContain("Dim.");
  });

  it("localizes workspace copy helpers and Git/GitHub strict prompts", () => {
    expect(formatGmailCopy({
      id: "1", folder: "inbox", from: "A", fromEmail: "a@b.c", time: "10:00",
      subject: "Hi", body: "Body", attachment: "file.pdf", unread: true, starred: false,
    }, "en")).toContain("Attachment: file.pdf");
    expect(formatCalendarCopy("Tue", [], "en")).toBe("Tue\nNo events.");
    expect(buildDriveDocs("", "en").some((d) => ["SHEET", "FOLDER", "PDF", "DOC"].includes(d.kicker))).toBe(true);
    expect(buildToolStrictPrompt("git-commit", "en")).toContain('"my-project"');
    expect(buildToolStrictPrompt("git-commit", "en")).not.toContain('"mon-projet"');
  });
});
