import { createParser } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { formaLibrary } from "@/openui/library";
import { extractDomBlocksInRect } from "./lassoDomCapture";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import { buildLassoSystemPrompt } from "./lassoPrompt";
import type { LassoPoint, LassoRect, LassoRegionCapture } from "./lassoTypes";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);

type MockStyle = Partial<Record<"display" | "visibility" | "opacity" | "overflow" | "overflowX" | "overflowY" | "zIndex", string>>;
interface FakeNode {
  nodeType: number; tagName: string; textContent: string; parentElement: FakeNode | null; children: FakeNode[];
  attrs: Record<string, string>; classes: string[]; rect: LassoRect; style: MockStyle; value?: string;
  classList: { contains(c: string): boolean }; getAttribute(n: string): string | null;
  matches(sel: string): boolean; closest(sel: string): FakeNode | null;
  querySelector(sel: string): FakeNode | null; querySelectorAll(sel: string): FakeNode[];
  getBoundingClientRect(): DOMRect;
}

function matchAtom(el: FakeNode, s: string): boolean {
  if (s.startsWith(".")) return el.classes.includes(s.slice(1));
  if (s.startsWith("[")) {
    const eq = /^\[([^\]=~*]+)(?:([~*]?=)"([^"]*)")?\]$/.exec(s);
    if (!eq) return false;
    const val = el.attrs[eq[1]!];
    if (!eq[2]) return Object.hasOwn(el.attrs, eq[1]!);
    return eq[2] === "=" ? val === eq[3] : eq[2] === "*=" ? (val ?? "").includes(eq[3]!) : (val ?? "").split(/\s+/).includes(eq[3]!);
  }
  const tagCls = /^([a-z]+)\.([a-z0-9_-]+)$/i.exec(s);
  if (tagCls) return el.tagName === tagCls[1]!.toUpperCase() && el.classes.includes(tagCls[2]!);
  const tagAttr = /^([a-z]+)\[([^\]]+)\]$/i.exec(s);
  return tagAttr ? el.tagName === tagAttr[1]!.toUpperCase() && matchAtom(el, `[${tagAttr[2]}]`) : el.tagName === s.toUpperCase();
}

function matchSingle(el: FakeNode, sel: string): boolean {
  const s = sel.trim();
  if (s.includes(" ")) {
    const parts = s.split(/\s+/), last = parts.pop()!;
    if (!matchSingle(el, last)) return false;
    for (let cur = el.parentElement; cur; cur = cur.parentElement) if (matchSingle(cur, parts.join(" "))) return true;
    return false;
  }
  const compound = s.match(/(?:^[a-z]+|\.[a-z0-9_-]+|\[[^\]]+\])/gi);
  if (compound && compound.join("") === s && compound.length > 1) return compound.every((part) => matchAtom(el, part));
  return matchAtom(el, s);
}

function mkEl(tag: string, opts: {
  attrs?: Record<string, string>; classes?: string[]; rect?: LassoRect; style?: MockStyle;
  value?: string; text?: string; children?: FakeNode[];
} = {}): FakeNode {
  const rect = opts.rect ?? { x: 0, y: 0, w: 200, h: 40 }, attrs = opts.attrs ?? {}, classes = opts.classes ?? [];
  const el: FakeNode = {
    nodeType: 1, tagName: tag.toUpperCase(), textContent: opts.text ?? "", parentElement: null, children: [],
    attrs, classes, rect, style: opts.style ?? { display: tag === "span" ? "inline" : "block" }, value: opts.value,
    classList: { contains: (c: string) => classes.includes(c) },
    getAttribute: (n: string) => (Object.hasOwn(attrs, n) ? attrs[n] ?? null : null),
    matches: (sel: string) => sel.split(",").some((p) => matchSingle(el, p)),
    closest: (sel: string) => { for (let cur: FakeNode | null = el; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur; return null; },
    querySelector: (sel: string) => el.querySelectorAll(sel)[0] ?? null,
    querySelectorAll: (sel: string) => {
      const out: FakeNode[] = [];
      const walk = (n: FakeNode) => { for (const c of n.children) if (c.nodeType === 1) { if (c.matches(sel)) out.push(c); walk(c); } };
      walk(el); return out;
    },
    getBoundingClientRect: () => ({ left: rect.x, top: rect.y, right: rect.x + rect.w, bottom: rect.y + rect.h, width: rect.w, height: rect.h, x: rect.x, y: rect.y, toJSON: () => ({}) } as DOMRect),
  };
  if (opts.text) el.children.push({ ...el, nodeType: 3, tagName: "#TEXT", parentElement: el, children: [], textContent: opts.text });
  for (const c of opts.children ?? []) { c.parentElement = el; el.children.push(c); }
  return el;
}

function mkDoc(body: FakeNode, inkMap?: Map<FakeNode, LassoRect>): Document {
  return {
    title: "TRAIT", body: body as unknown as HTMLElement,
    getElementById: (id: string) => body.querySelectorAll(`[id="${id}"]`)[0] ?? null,
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    ...(inkMap ? {
      createRange: () => {
        let target: FakeNode | null = null;
        return {
          selectNodeContents: (el: FakeNode) => { target = el; },
          getClientRects: () => {
            const r = target ? inkMap.get(target) : undefined;
            return r ? [{ left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h, width: r.w, height: r.h }] : [];
          },
        } as unknown as Range;
      },
    } : {}),
    createTreeWalker: (root: FakeNode, _mask: number, filter?: { acceptNode: (n: FakeNode) => number }) => {
      const flat: FakeNode[] = [];
      const visit = (n: FakeNode) => {
        for (const c of n.children) {
          if (c.nodeType === 1 && filter && filter.acceptNode(c) === 2) continue;
          flat.push(c); if (c.nodeType === 1) visit(c);
        }
      };
      visit(root);
      let idx = 0;
      return { nextNode: () => (idx < flat.length ? flat[idx++] : null) };
    },
  } as unknown as Document;
}

function ellipsePoints(r: LassoRect, steps = 32): LassoPoint[] {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, rx = r.w / 2 + 3, ry = r.h / 2 + 3;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, t: i * 4, w: 3 };
  });
}

function makeRegion(id: string, lines: readonly string[], title?: string, firstRole?: string): LassoRegionCapture {
  const textBlocks = lines.map((text, i) => ({
    id: `b${i + 1}`, text, rect: { x: 20, y: 20 + i * 28, w: 320, h: 24 }, ...(i === 0 && firstRole ? { role: firstRole } : {}),
  }));
  return {
    id, rect: { x: 10, y: 10, w: 360, h: Math.max(80, lines.length * 32) }, points: [], textBlocks,
    textSummary: textBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"), maskedCount: 0, privateHit: false, sourceKind: "dom",
    windowMeta: { app: "Explorer", ...(title ? { title } : {}) },
  };
}

function assertValidOpenUi(code: string): void {
  const check = validateOpenUiProgram(code), parsed = parser.parse(code);
  expect(check.errors).toEqual([]); expect(check.ok).toBe(true);
  expect(parsed.meta.errors).toEqual([]); expect(parsed.meta.unresolved).toEqual([]); expect(parsed.meta.orphaned).toEqual([]);
  expect(parsed.root?.typeName).toBe("Surface");
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Wave 1 Lasso QA fixes — Explorer preview occlusion, Chrome omnibox, ellipse Total row & OpenUI", () => {
  it("LS-01/02/11: scopes to open Explorer preview pane (>=50%) and occludes hidden tiles under it (<50%)", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const explorer = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "explorer", "data-doc-title": "File Explorer" }, rect: { x: 40, y: 40, w: 860, h: 520 }, children: [
      mkEl("aside", { classes: ["wd-ex-nav"], rect: { x: 40, y: 120, w: 150, h: 400 }, children: [
        mkEl("button", { text: "This PC", rect: { x: 50, y: 140, w: 120, h: 28 } }),
        mkEl("button", { text: "Downloads", rect: { x: 50, y: 176, w: 120, h: 28 } }),
      ] }),
      mkEl("div", { classes: ["wd-ex-grid"], rect: { x: 190, y: 120, w: 710, h: 400 }, children: [
        mkEl("div", { classes: ["wd-ex-tile"], text: "Visible_Left.md", rect: { x: 210, y: 160, w: 120, h: 40 } }),
        mkEl("div", { classes: ["wd-ex-tile"], text: "Budget_Q4.txt", rect: { x: 460, y: 180, w: 120, h: 40 } }),
        mkEl("div", { classes: ["wd-ex-tile"], text: "Paris_Map.url", rect: { x: 600, y: 180, w: 120, h: 40 } }),
      ] }),
      mkEl("div", { classes: ["wd-ex-preview-slot"], attrs: { "data-open": "true" }, rect: { x: 420, y: 120, w: 480, h: 400 }, style: { display: "block", zIndex: "20" }, children: [
        mkEl("aside", { classes: ["wd-ex-preview"], attrs: { "data-testid": "explorer-preview-pane", "data-open": "true" }, rect: { x: 420, y: 120, w: 480, h: 400 }, children: [
          mkEl("header", { classes: ["wd-ex-pv-head"], rect: { x: 420, y: 120, w: 480, h: 36 }, children: [
            mkEl("span", { classes: ["wd-ex-pv-name"], text: "Budget_Q4.csv", rect: { x: 436, y: 128, w: 140, h: 20 } }),
          ] }),
          mkEl("p", { text: "Hosting 120 Design 480", rect: { x: 440, y: 180, w: 300, h: 36 } }),
        ] }),
      ] }),
    ] });
    const doc = mkDoc(mkEl("body", { children: [explorer] }));
    // >=50% inside preview pane -> exclusive scope, zero hidden tiles or nav leak.
    const inside = extractDomBlocksInRect({ x: 435, y: 170, w: 320, h: 80 }, { root: doc, includeImage: false });
    expect(inside.windowMeta?.title).toBe("Budget_Q4.csv");
    expect(inside.textSummary).toContain("Hosting 120 Design 480");
    expect(inside.textSummary).not.toContain("Budget_Q4.txt");
    expect(inside.textSummary).not.toContain("Paris_Map.url");
    expect(inside.textSummary).not.toContain("This PC");
    // <50% overlap -> keeps visible tile on left while still excluding tiles occluded by preview pane.
    const partial = extractDomBlocksInRect({ x: 200, y: 150, w: 340, h: 90 }, { root: doc, includeImage: false });
    expect(partial.textSummary).toContain("Visible_Left.md");
    expect(partial.textSummary).not.toContain("Budget_Q4.txt");
  });

  it("LS-15: excludes Chrome omnibox & toolbar completely when tracing NewTab shortcuts or Blocked card", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const chrome = mkEl("article", { classes: ["wd-win"], attrs: { "data-app": "chrome", "data-link-title": "Google Chrome" }, rect: { x: 0, y: 0, w: 900, h: 600 }, children: [
      mkEl("div", { classes: ["wd-ch-tabstrip"], rect: { x: 0, y: 0, w: 900, h: 36 }, children: [
        mkEl("div", { classes: ["wd-ch-tab"], attrs: { "data-active": "true" }, rect: { x: 10, y: 4, w: 180, h: 30 }, children: [
          mkEl("span", { classes: ["wd-ch-tab-title"], text: "New tab", rect: { x: 20, y: 8, w: 100, h: 20 } }),
        ] }),
      ] }),
      mkEl("div", { classes: ["wd-ch-toolbar"], rect: { x: 0, y: 36, w: 900, h: 42 }, children: [
        mkEl("form", { classes: ["wd-ch-omnibox"], rect: { x: 90, y: 42, w: 680, h: 30 }, children: [
          mkEl("input", { classes: ["wd-ch-url"], attrs: { "aria-label": "Address" }, value: "https://omnibox-leak-sentinel.test", rect: { x: 96, y: 44, w: 660, h: 24 } }),
        ] }),
      ] }),
      mkEl("div", { classes: ["wd-ch-newtab-page"], rect: { x: 0, y: 78, w: 900, h: 522 }, children: [
        mkEl("div", { classes: ["wd-ch-shortcuts"], rect: { x: 220, y: 260, w: 420, h: 90 }, children: [
          mkEl("button", { text: "Wikipedia", rect: { x: 230, y: 270, w: 110, h: 70 } }),
          mkEl("button", { text: "OpenStreetMap", rect: { x: 360, y: 270, w: 130, h: 70 } }),
          mkEl("button", { text: "Example", rect: { x: 510, y: 270, w: 110, h: 70 } }),
        ] }),
      ] }),
    ] });
    const cap = extractDomBlocksInRect({ x: 220, y: 260, w: 420, h: 90 }, { root: mkDoc(mkEl("body", { children: [chrome] })), includeImage: false });
    expect(cap.textBlocks.map((b) => b.text)).toEqual(["Wikipedia", "OpenStreetMap", "Example"]);
    expect(cap.windowMeta?.place).toBeUndefined();
    expect(cap.textSummary).not.toContain("omnibox-leak-sentinel.test");
    expect(cap.textSummary).not.toContain("New tab");
  });

  it("LS-01/10/22 & LS-06: recalls bottom tfoot Total row in full-table ellipse without breaking 32x30 single-cell 480", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const inkMap = new Map<FakeNode, LassoRect>();
    const rowsData: ReadonlyArray<readonly [string, string, string, string]> = [
      ["Category", "Planned ($)", "Actual ($)", "Delta"],
      ["Hosting", "120", "118", "-2"], ["Design", "480", "520", "+40"], ["Typography", "90", "90", "0"],
      ["Tools", "140", "135", "-5"], ["Misc", "60", "42", "-18"], ["Total", "890", "905", "+15"],
    ];
    const colX = [100, 220, 310, 400] as const, colW = [120, 90, 90, 60] as const;
    const mkRow = (cells: readonly string[], rIdx: number, tag: "th" | "td") => mkEl("tr", {
      rect: { x: 100, y: 100 + rIdx * 32, w: 360, h: 32 },
      children: cells.map((text, c) => {
        const cellRect = { x: colX[c]!, y: 100 + rIdx * 32, w: colW[c]!, h: 32 };
        const cell = mkEl(tag, { text, rect: cellRect });
        // Realistic tight text ink: left-aligned col 0, right-aligned numeric cols (pushing corner ink outside ellipse curve).
        const inkW = Math.min(colW[c]! - 12, Math.max(18, text.length * 7));
        inkMap.set(cell, { x: c === 0 ? cellRect.x + 6 : cellRect.x + cellRect.w - inkW - 6, y: cellRect.y + 8, w: inkW, h: 16 });
        return cell;
      }),
    });
    const table = mkEl("table", { classes: ["wd-ex-table"], rect: { x: 100, y: 100, w: 360, h: 224 }, children: [
      mkEl("thead", { rect: { x: 100, y: 100, w: 360, h: 32 }, children: [mkRow(rowsData[0]!, 0, "th")] }),
      mkEl("tbody", { rect: { x: 100, y: 132, w: 360, h: 160 }, children: rowsData.slice(1, 6).map((r, i) => mkRow(r, i + 1, "td")) }),
      mkEl("tfoot", { rect: { x: 100, y: 292, w: 360, h: 32 }, children: [mkRow(rowsData[6]!, 6, "td")] }),
    ] });
    const doc = mkDoc(mkEl("body", { children: [table] }), inkMap);
    const tblRect = { x: 100, y: 100, w: 360, h: 224 };
    const fullCap = extractDomBlocksInRect(tblRect, { root: doc, points: ellipsePoints(tblRect), includeImage: false });
    expect(fullCap.textBlocks).toHaveLength(7);
    expect(fullCap.textBlocks[0]!.text).toBe("Category\tPlanned ($)\tActual ($)\tDelta");
    expect(fullCap.textBlocks[1]!.text).toBe("Hosting\t120\t118\t-2");
    expect(fullCap.textBlocks[6]!.text).toBe("Total\t890\t905\t+15");

    // LS-06: 32x30 small loop strictly over "480" ink (row 2 col 1: cell x=220..310, ink x=283..304, y=172..188).
    const smallRect = { x: 277, y: 165, w: 32, h: 30 };
    const singleCap = extractDomBlocksInRect(smallRect, { root: doc, points: ellipsePoints(smallRect, 20), includeImage: false });
    expect(singleCap.textBlocks.map((b) => b.text)).toEqual(["480"]);
  });

  it("LS-01/10/21/22, LS-06, LS-08 & LS-17: preserves Hosting/Total rows, edge titles, Starter $19 vs Team $99 & micro-card", () => {
    // Partial trailing Total row (3 cols in 4-col table) & row 1 Hosting both preserved.
    const partialTbl = makeRegion("r1", [
      "Category\tPlanned ($)\tActual ($)\tDelta",
      "Hosting\t120\t118\t-2", "Design\t480\t520\t+40", "Total\t890\t905",
    ], "Budget_Q4.csv");
    const tblCode = extractLassoLocalOpenUi([partialTbl], "en");
    assertValidOpenUi(tblCode);
    expect(tblCode).toContain("DataTable(");
    expect(tblCode).toContain('TableRow("row0", ["Hosting", "120", "118", "-2"])');
    expect(tblCode).toContain('TableRow("row2", ["Total", "890", "905", ""])');

    // LS-08: Edge card titles preserved over generic window title.
    const topEdge = extractLassoLocalOpenUi([makeRegion("r1", ["Top Edge Budget", "Cloud Hosting: $320", "CDN Bandwidth: $110"], "Top Edge Sheet")], "en");
    assertValidOpenUi(topEdge);
    expect(topEdge).toContain('"Top Edge Budget"'); expect(topEdge).toContain("320");
    const botEdge = extractLassoLocalOpenUi([makeRegion("r1", ["Bottom Edge Reserve", "Emergency Buffer: $640", "Audit Contingency: $210"], "Bottom Edge Sheet")], "en");
    assertValidOpenUi(botEdge);
    expect(botEdge).toContain('"Bottom Edge Reserve"'); expect(botEdge).toContain("640");

    // LS-17: Double Lasso Starter $19 vs Team $99 routes to 1×2 AxisCompare (never WeightedMatrix) preserving names & prices.
    const st = makeRegion("r1", ["Starter", "Price: $19/mo", "Seats: 1 seat", "Storage: 10 GB"], "Cloud Pricing Plans", "heading");
    const tm = makeRegion("r2", ["Team", "Price: $99/mo", "Seats: 20 seats", "Storage: 1000 GB"], "Cloud Pricing Plans", "heading");
    const cmpCode = extractLassoLocalOpenUi([st, tm], "en");
    assertValidOpenUi(cmpCode);
    expect(cmpCode).toContain("AxisCompare("); expect(cmpCode).not.toContain("WeightedMatrix(");
    expect(cmpCode).toContain('"Starter"'); expect(cmpCode).toContain("$19/mo");
    expect(cmpCode).toContain('"Team"'); expect(cmpCode).toContain("$99/mo");

    const stPlain = makeRegion("r1", ["Starter", "$19/mo", "1 seat"], "Pricing", "heading");
    const tmPlain = makeRegion("r2", ["Team", "$99/mo", "20 seats"], "Pricing", "heading");
    const plainCmp = extractLassoLocalOpenUi([stPlain, tmPlain], "en");
    assertValidOpenUi(plainCmp);
    expect(plainCmp).toContain("AxisCompare("); expect(plainCmp).not.toContain("WeightedMatrix(");
    expect(plainCmp).toContain('"Starter"'); expect(plainCmp).toContain("$19/mo");
    expect(plainCmp).toContain('"Team"'); expect(plainCmp).toContain("$99/mo");

    // LS-06 prompt rule instructs live models to emit micro-card instead of OutilFallback.
    expect(buildLassoSystemPrompt("fr", false)).toContain("MetricStrip([MetricTile(label, value)])");
  });
});
