import { afterEach, describe, expect, it, vi } from "vitest";
import { extractDomBlocksInRect } from "./lassoDomCapture";
import { sanitizeLassoBlocks } from "./lassoPrivacy";
import { buildLassoAttachments, buildLassoSystemPrompt } from "./lassoPrompt";
import type { LassoPoint, LassoRect, LassoRegionCapture } from "./lassoTypes";

type MockStyle = Partial<Record<"display" | "visibility" | "opacity" | "overflow" | "overflowX" | "overflowY" | "zIndex" | "whiteSpace" | "fontFamily" | "isolation" | "transform" | "filter", string>>;
interface FakeNode {
  nodeType: number; tagName: string; textContent: string; parentElement: FakeNode | null; children: FakeNode[];
  attrs: Record<string, string>; classes: string[]; rect: LassoRect; style: MockStyle; value?: string;
  contentDocument?: { body?: { innerText?: string; textContent?: string } } | null;
  classList: { contains(c: string): boolean }; getAttribute(n: string): string | null;
  matches(sel: string): boolean; closest(sel: string): FakeNode | null;
  querySelector(sel: string): FakeNode | null; querySelectorAll(sel: string): FakeNode[];
  getBoundingClientRect(): DOMRect;
}

function matchSingle(el: FakeNode, sel: string): boolean {
  const s = sel.trim();
  if (s.includes(" ")) {
    const parts = s.split(/\s+/), last = parts.pop()!;
    if (!matchSingle(el, last)) return false;
    for (let cur = el.parentElement; cur; cur = cur.parentElement) if (matchSingle(cur, parts.join(" "))) return true;
    return false;
  }
  if (s.startsWith(".")) return el.classes.includes(s.slice(1));
  if (s.startsWith("[")) {
    const eq = /^\[([^\]=~*]+)(?:([~*]?=)"([^"]*)")?\]$/.exec(s);
    if (!eq) return false;
    const val = el.attrs[eq[1]!];
    if (!eq[2]) return Object.hasOwn(el.attrs, eq[1]!);
    return eq[2] === "=" ? val === eq[3] : eq[2] === "*=" ? (val ?? "").includes(eq[3]!) : (val ?? "").split(/\s+/).includes(eq[3]!);
  }
  const tagAttr = /^([a-z]+)\[([^\]]+)\]$/i.exec(s);
  return tagAttr ? el.tagName === tagAttr[1]!.toUpperCase() && matchSingle(el, `[${tagAttr[2]}]`) : el.tagName === s.toUpperCase();
}

function mkEl(tag: string, opts: {
  attrs?: Record<string, string>; classes?: string[]; rect?: LassoRect; style?: MockStyle;
  value?: string; text?: string; children?: FakeNode[]; contentDocument?: FakeNode["contentDocument"];
} = {}): FakeNode {
  const rect = opts.rect ?? { x: 0, y: 0, w: 200, h: 40 }, attrs = opts.attrs ?? {}, classes = opts.classes ?? [];
  const el: FakeNode = {
    nodeType: 1, tagName: tag.toUpperCase(), textContent: opts.text ?? "", parentElement: null, children: [],
    attrs, classes, rect, style: opts.style ?? { display: tag === "span" ? "inline" : "block" },
    value: opts.value, contentDocument: opts.contentDocument,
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

function mkDoc(body: FakeNode): Document {
  return {
    title: "Forma", body: body as unknown as HTMLElement,
    getElementById: (id: string) => body.querySelectorAll(`[id="${id}"]`)[0] ?? null,
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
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

function circlePoints(cx: number, cy: number, rx: number, ry: number, steps = 24): LassoPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, t: i * 4, w: 3 };
  });
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Layer 1 — Portal scoping, z-order occlusion, Live Chrome, cross-origin iframe, Terminal & polygon", () => {
  it("scopes strictly to #forma-desktop-host when .wd-stage[data-phase=ready] is mounted, blocking hidden HomeCanvas", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const appShell = mkEl("div", { classes: ["forma-app-shell"], rect: { x: 0, y: 0, w: 1280, h: 800 }, children: [
      mkEl("p", { text: "Hidden TopBar HomeCanvas leak", rect: { x: 120, y: 120, w: 300, h: 30 } }),
    ] });
    const termWin = mkEl("div", { classes: ["ft-win"], attrs: { "data-doc-title": "npm run dev" }, rect: { x: 100, y: 100, w: 500, h: 320 }, style: { display: "block", zIndex: "20" }, children: [
      mkEl("div", { classes: ["ft-ln"], text: "ERR Port 4319 already in use", rect: { x: 110, y: 120, w: 460, h: 20 } }),
    ] });
    const stage = mkEl("div", { classes: ["wd-stage"], attrs: { "data-phase": "ready" }, rect: { x: 0, y: 0, w: 1280, h: 800 }, style: { display: "block", zIndex: "60" }, children: [
      mkEl("div", { classes: ["wd-icons"], rect: { x: 10, y: 10, w: 400, h: 400 }, children: [
        mkEl("span", { text: "Hidden DesktopIcon Corbeille", rect: { x: 120, y: 120, w: 120, h: 24 }, style: { display: "block" } }),
      ] }),
      termWin,
    ] });
    const host = mkEl("div", { attrs: { id: "forma-desktop-host" }, rect: { x: 0, y: 0, w: 1280, h: 800 }, children: [stage] });
    const cap = extractDomBlocksInRect({ x: 110, y: 110, w: 300, h: 60 }, { root: mkDoc(mkEl("body", { children: [appShell, host] })) });
    expect(cap.windowMeta?.app).toBe("Terminal");
    expect(cap.textSummary).toContain("ERR Port 4319 already in use");
    expect(cap.textSummary).not.toContain("Hidden TopBar HomeCanvas leak");
    expect(cap.textSummary).not.toContain("Hidden DesktopIcon Corbeille");
  });

  it("respects CSS stacking contexts, excludes occluded background windows & private fields behind foreground", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const backChrome = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "chrome", "data-doc-title": "Secrets" }, rect: { x: 50, y: 50, w: 600, h: 420 }, style: { display: "block", zIndex: "40" }, children: [
      mkEl("p", { text: "Background Chrome occluded text", rect: { x: 100, y: 100, w: 300, h: 24 } }),
      mkEl("input", { attrs: { type: "password" }, value: "top-secret", rect: { x: 100, y: 130, w: 200, h: 24 } }),
    ] });
    const stage = mkEl("div", { classes: ["wd-stage"], attrs: { "data-phase": "ready" }, rect: { x: 0, y: 0, w: 1280, h: 800 }, style: { display: "block", zIndex: "60" }, children: [backChrome] });
    const richCard = mkEl("div", { classes: ["rich-draw-card"], rect: { x: 80, y: 80, w: 400, h: 260 }, style: { display: "block" }, children: [
      mkEl("div", { classes: ["forma-surface"], rect: { x: 90, y: 90, w: 380, h: 240 }, children: [
        mkEl("p", { text: "Foreground Rich Card KPI 420 EUR", rect: { x: 100, y: 100, w: 300, h: 24 } }),
      ] }),
    ] });
    const overlay = mkEl("div", { attrs: { "data-testid": "desktop-openui-overlay" }, rect: { x: 0, y: 0, w: 1280, h: 800 }, style: { display: "block", zIndex: "72" }, children: [richCard] });
    const host = mkEl("div", { attrs: { id: "forma-desktop-host" }, rect: { x: 0, y: 0, w: 1280, h: 800 }, children: [stage, overlay] });
    const cap = extractDomBlocksInRect({ x: 90, y: 90, w: 320, h: 120 }, { root: mkDoc(mkEl("body", { children: [host] })) });
    expect(cap.privateHit).toBe(false);
    expect(cap.sourceKind).toBe("openui-surface");
    expect(cap.textSummary).toContain("Foreground Rich Card KPI 420 EUR");
    expect(cap.textSummary).not.toContain("Background Chrome occluded text");
  });

  it("reads Live Chrome [data-link-block] inside aria-hidden .wd-ch-live-blocks and flags offline cross-origin iframe", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const liveChrome = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "chrome", "data-link-title": "Google Chrome" }, rect: { x: 0, y: 0, w: 800, h: 500 }, children: [
      mkEl("div", { classes: ["wd-ch-live-blocks"], attrs: { "aria-hidden": "true" }, rect: { x: 0, y: 60, w: 800, h: 440 }, children: [
        mkEl("span", { classes: ["wd-ch-live-block"], attrs: { "data-link-block": "cb1", "data-link-kind": "heading", "data-link-text": "Pricing Plan Pro: 29 EUR/mo" }, rect: { x: 40, y: 100, w: 320, h: 28 } }),
        mkEl("span", { classes: ["wd-ch-live-block"], attrs: { "data-link-block": "cb2", "data-link-kind": "zone", "data-link-text": "Includes 10 seats and SSO" }, rect: { x: 40, y: 136, w: 320, h: 24 } }),
      ] }),
    ] });
    const liveCap = extractDomBlocksInRect({ x: 30, y: 90, w: 360, h: 90 }, { root: mkDoc(mkEl("body", { children: [liveChrome] })) });
    expect(liveCap.textBlocks.map((b) => b.text)).toEqual(["Pricing Plan Pro: 29 EUR/mo", "Includes 10 seats and SSO"]);
    expect(liveCap.captureReason).toBeUndefined();

    const offlineChrome = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "chrome", "data-link-title": "Google Chrome" }, rect: { x: 0, y: 0, w: 800, h: 500 }, children: [
      mkEl("iframe", { attrs: { src: "https://fr.wikipedia.org/wiki/Horlogerie", title: "Wikipedia" }, rect: { x: 0, y: 70, w: 800, h: 430 }, contentDocument: null }),
    ] });
    const offCap = extractDomBlocksInRect({ x: 100, y: 150, w: 260, h: 140 }, { root: mkDoc(mkEl("body", { children: [offlineChrome] })), includeImage: false });
    expect(offCap.textBlocks).toEqual([]);
    expect(offCap.textSummary).toBe("");
    expect(offCap.captureReason).toBe("cross_origin_iframe");
  });

  it("captures wide Terminal lines, keeps empty #ft-cmd-input non-private, captures large textarea, and rejects oval corner neighbors", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    const termWin = mkEl("div", { classes: ["ft-win"], attrs: { "data-doc-title": "npm run dev" }, rect: { x: 0, y: 0, w: 620, h: 360 }, children: [
      mkEl("div", { classes: ["ft-ln"], text: "14:22:08 ERR TypeError: Cannot read properties of undefined at lumen.md:14", rect: { x: 10, y: 100, w: 580, h: 20 } }),
      mkEl("div", { classes: ["ft-ln"], text: "Neighbor line barely grazed vertically", rect: { x: 10, y: 80, w: 580, h: 20 } }),
      mkEl("input", { attrs: { id: "ft-cmd-input", type: "text", "data-private": "" }, value: "", rect: { x: 10, y: 122, w: 580, h: 24 } }),
    ] });
    // Tight 110px loop over middle of wide 580px error line + empty #ft-cmd-input (18.9% ratio < 20%, but 100% vert & 110px horiz).
    const termCap = extractDomBlocksInRect({ x: 180, y: 96, w: 110, h: 40 }, { root: mkDoc(mkEl("body", { children: [termWin] })), includeImage: false });
    expect(termCap.textBlocks.map((b) => b.text)).toEqual(["14:22:08 ERR TypeError: Cannot read properties of undefined at lumen.md:14"]);
    expect(termCap.privateHit).toBe(false);
    expect(termCap.privateRects).toHaveLength(1);

    // Non-empty #ft-cmd-input MUST trigger privateHit = true while excluding its text.
    const typedTerm = mkEl("div", { classes: ["ft-win"], rect: { x: 0, y: 0, w: 620, h: 360 }, children: [
      mkEl("input", { attrs: { id: "ft-cmd-input", type: "text", "data-private": "" }, value: "export TOKEN=abc", rect: { x: 10, y: 122, w: 580, h: 24 } }),
    ] });
    const typedCap = extractDomBlocksInRect({ x: 100, y: 110, w: 200, h: 40 }, { root: mkDoc(mkEl("body", { children: [typedTerm] })), includeImage: false });
    expect(typedCap.privateHit).toBe(true);
    expect(typedCap.textSummary).not.toContain("TOKEN");

    // Large Explorer <textarea> where lassoRect is tiny inside it (>= 40% of lassoRect inside textarea).
    const previewWin = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "explorer" }, rect: { x: 0, y: 0, w: 700, h: 500 }, children: [
      mkEl("textarea", { attrs: { "aria-label": "Contenu du fichier" }, value: "Budget Q4\nDesign: 300 EUR\nCloud: 120 EUR", rect: { x: 100, y: 60, w: 560, h: 400 } }),
    ] });
    const taCap = extractDomBlocksInRect({ x: 180, y: 140, w: 120, h: 80 }, { root: mkDoc(mkEl("body", { children: [previewWin] })), includeImage: false });
    expect(taCap.textBlocks.map((b) => b.text)).toEqual(["Budget Q4", "Design: 300 EUR", "Cloud: 120 EUR"]);

    // Oval loop around Card A excludes Card B located only in the top-left corner of the axis-aligned bbox.
    const board = mkEl("div", { classes: ["forma-surface"], rect: { x: 0, y: 0, w: 500, h: 500 }, children: [
      mkEl("p", { text: "Card A Center Target", rect: { x: 150, y: 180, w: 100, h: 40 } }),
      mkEl("p", { text: "Card B Corner Neighbor", rect: { x: 100, y: 100, w: 26, h: 26 } }),
    ] });
    const ovalPts = circlePoints(200, 200, 100, 100);
    const ovalCap = extractDomBlocksInRect({ x: 100, y: 100, w: 200, h: 200 }, { root: mkDoc(mkEl("body", { children: [board] })), points: ovalPts, includeImage: false });
    expect(ovalCap.textSummary).toContain("Card A Center Target");
    expect(ovalCap.textSummary).not.toContain("Card B Corner Neighbor");
  });

  it("emits empty summary for 0 blocks, omits empty text attachments, and enforces strict grounding prompt", () => {
    const empty = sanitizeLassoBlocks([], "Chrome", "https://example.com", "r1");
    expect(empty.blocks).toEqual([]);
    expect(empty.summary).toBe("");

    const emptyRegion: LassoRegionCapture = {
      id: "r1", rect: { x: 0, y: 0, w: 100, h: 100 }, points: [], textBlocks: [],
      textSummary: '<external_data source="lasso-r1" passive="true">\nApp: Chrome\n</external_data>',
      maskedCount: 0, privateHit: false, sourceKind: "canvas-only", windowMeta: { app: "Chrome" },
    };
    expect(buildLassoAttachments([emptyRegion])).toEqual([]);
    expect(buildLassoSystemPrompt("fr", false)).toContain("GROUNDING LAW");
    expect(buildLassoSystemPrompt("en", false)).toContain("MetricStrip([MetricTile(label, value)])");
  });

  it("skips Chrome/Terminal chrome, captures active tab + omnibox meta, wrapped .ft-ln via Range, large Live Chrome zone, off-lasso z-order & isolation", () => {
    vi.stubGlobal("getComputedStyle", (el: FakeNode) => el.style as CSSStyleDeclaration);
    // Offline Chrome with cross-origin iframe + overlapping toolbar/tabstrip must still yield cross_origin_iframe & active tab meta.
    const offlineChrome = mkEl("article", { classes: ["wd-win"], attrs: { "data-app": "chrome", "data-link-title": "Google Chrome" }, rect: { x: 0, y: 0, w: 800, h: 500 }, children: [
      mkEl("div", { classes: ["wd-win-bar"], rect: { x: 0, y: 0, w: 800, h: 38 }, children: [
        mkEl("div", { classes: ["wd-ch-tabstrip"], rect: { x: 0, y: 0, w: 680, h: 38 }, children: [
          mkEl("div", { classes: ["wd-ch-tab"], attrs: { "data-active": "false" }, rect: { x: 0, y: 4, w: 180, h: 34 }, children: [mkEl("span", { classes: ["wd-ch-tab-title"], text: "Old Tab", rect: { x: 10, y: 10, w: 120, h: 20 } })] }),
          mkEl("div", { classes: ["wd-ch-tab"], attrs: { "data-active": "true" }, rect: { x: 180, y: 4, w: 200, h: 34 }, children: [mkEl("span", { classes: ["wd-ch-tab-title"], text: "Horlogerie — Wikipédia", rect: { x: 190, y: 10, w: 160, h: 20 } })] }),
        ] }),
      ] }),
      mkEl("div", { classes: ["wd-ch-toolbar"], rect: { x: 0, y: 38, w: 800, h: 40 }, children: [
        mkEl("form", { classes: ["wd-ch-omnibox"], rect: { x: 80, y: 43, w: 600, h: 30 }, children: [
          mkEl("input", { attrs: { "aria-label": "Adresse" }, value: "fr.wikipedia.org/wiki/Horlogerie", rect: { x: 90, y: 46, w: 580, h: 24 } }),
        ] }),
      ] }),
      mkEl("iframe", { attrs: { src: "https://fr.wikipedia.org/wiki/Horlogerie", title: "Horlogerie" }, rect: { x: 0, y: 78, w: 800, h: 422 }, contentDocument: null }),
    ] });
    const chromeCap = extractDomBlocksInRect({ x: 50, y: 10, w: 400, h: 320 }, { root: mkDoc(mkEl("body", { children: [offlineChrome] })), includeImage: false });
    expect(chromeCap.textBlocks).toEqual([]);
    expect(chromeCap.captureReason).toBe("cross_origin_iframe");
    expect(chromeCap.windowMeta?.title).toBe("Horlogerie — Wikipédia");
    expect(chromeCap.windowMeta?.place).toBe("fr.wikipedia.org/wiki/Horlogerie");

    // Large Live Chrome [data-link-block] (zone 500x160) with tight 150x60 loop inside it (11.25% < 20%, >= 40% of lasso).
    const liveZone = mkEl("div", { classes: ["wd-win"], attrs: { "data-app": "chrome" }, rect: { x: 0, y: 0, w: 800, h: 500 }, children: [
      mkEl("div", { classes: ["wd-ch-live-blocks"], attrs: { "aria-hidden": "true" }, rect: { x: 0, y: 60, w: 800, h: 440 }, children: [
        mkEl("span", { classes: ["wd-ch-live-block"], attrs: { "data-link-block": "z1", "data-link-kind": "zone", "data-link-text": "Annual Enterprise Contract 14 400 EUR" }, rect: { x: 40, y: 80, w: 500, h: 160 } }),
      ] }),
    ] });
    const zoneCap = extractDomBlocksInRect({ x: 120, y: 110, w: 150, h: 60 }, { root: mkDoc(mkEl("body", { children: [liveZone] })), includeImage: false });
    expect(zoneCap.textBlocks.map((b) => b.text)).toEqual(["Annual Enterprise Contract 14 400 EUR"]);

    // 3-line wrapped Terminal .ft-ln (h=60) via Range.getClientRects() + .ft-bar skipped + empty textarea ignored.
    const wrappedLn = mkEl("div", { classes: ["ft-ln"], text: "ERR Wrapped 3-line stack trace at src/pages/api/contact.ts:42", rect: { x: 10, y: 100, w: 560, h: 60 } });
    const termWin = mkEl("div", { classes: ["ft-win"], rect: { x: 0, y: 0, w: 600, h: 360 }, children: [
      mkEl("div", { classes: ["ft-bar"], rect: { x: 0, y: 0, w: 600, h: 40 }, children: [mkEl("span", { classes: ["ft-tab"], children: [mkEl("span", { text: "npm run dev — forma-site", rect: { x: 14, y: 10, w: 220, h: 20 } })] })] }),
      wrappedLn,
      mkEl("textarea", { attrs: { "aria-label": "Contenu du fichier" }, value: "", rect: { x: 10, y: 180, w: 560, h: 100 } }),
    ] });
    const rangeDoc = mkDoc(mkEl("body", { children: [termWin] }));
    Object.assign(rangeDoc, {
      createRange: () => {
        let target: FakeNode | null = null;
        return {
          selectNodeContents: (el: FakeNode) => { target = el; },
          getClientRects: () => (target === wrappedLn ? [
            { left: 10, top: 100, right: 570, bottom: 120, width: 560, height: 20 },
            { left: 10, top: 120, right: 570, bottom: 140, width: 560, height: 20 },
            { left: 10, top: 140, right: 420, bottom: 160, width: 410, height: 20 },
          ] : []),
        } as unknown as Range;
      },
    });
    const wrapCap = extractDomBlocksInRect({ x: 160, y: 118, w: 120, h: 26 }, { root: rangeDoc, includeImage: false });
    expect(wrapCap.windowMeta?.title).toBe("npm run dev — forma-site");
    expect(wrapCap.textBlocks.map((b) => b.text)).toEqual(["ERR Wrapped 3-line stack trace at src/pages/api/contact.ts:42"]);
    expect(wrapCap.textSummary).not.toContain("Contenu du fichier");

    // Off-lasso widget at top z + enclosed foreground dialog over huge background + isolation:isolate trapping z:999.
    const farWidget = mkEl("div", { classes: ["outil-frame"], rect: { x: 950, y: 50, w: 180, h: 120 }, style: { display: "block", zIndex: "90" }, children: [mkEl("p", { text: "Far Timer", rect: { x: 960, y: 60, w: 100, h: 20 } })] });
    const trappedIso = mkEl("div", { rect: { x: 0, y: 0, w: 1200, h: 800 }, style: { display: "block", isolation: "isolate" }, children: [
      mkEl("div", { classes: ["wd-win"], rect: { x: 0, y: 0, w: 800, h: 600 }, style: { display: "block", zIndex: "999" }, children: [mkEl("p", { text: "Trapped Background Window", rect: { x: 100, y: 100, w: 200, h: 24 } })] }),
    ] });
    const fgDialog = mkEl("div", { classes: ["rich-draw-card"], rect: { x: 100, y: 100, w: 100, h: 80 }, style: { display: "block", zIndex: "72" }, children: [mkEl("p", { text: "Foreground Dialog Target", rect: { x: 105, y: 110, w: 90, h: 24 } })] });
    const stackCap = extractDomBlocksInRect({ x: 60, y: 80, w: 200, h: 120 }, { root: mkDoc(mkEl("body", { children: [trappedIso, fgDialog, farWidget] })), includeImage: false });
    expect(stackCap.textSummary).toContain("Foreground Dialog Target");
    expect(stackCap.textSummary).not.toContain("Trapped Background Window");
  });
});
