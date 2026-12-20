import fs from "node:fs";
import path from "node:path";
import { parseSync } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DesktopFileNode } from "../desktopTypes";
import { buildExplorerLinkSummary } from "../explorerLink";
import { createInitialFs } from "../explorerFs";
import { collectBlocks, reveal } from "./windowBlocks";

interface Rect { left: number; top: number; right: number; bottom: number; width: number; height: number }
interface FakeStyle { display: string; visibility: string; opacity?: string; clip?: string; clipPath?: string; fontSize?: string; color?: string; textIndent?: string; overflow?: string; overflowX?: string; overflowY?: string }
interface WalkerFilter { acceptNode(node: WalkerNode): number }
interface FakeDocument { createTreeWalker(root: FakeEl, what: number, filter: WalkerFilter): { nextNode(): WalkerNode | null }; querySelector(selector: string): FakeEl | null }

class FakeText { readonly nodeType = 3; parentElement: FakeEl | null = null; constructor(readonly textContent: string) {} }

function makeWalker(root: FakeEl, filter: WalkerFilter): { nextNode(): WalkerNode | null } {
  const queue: WalkerNode[] = [];
  const visit = (parent: FakeEl): void => {
    for (const child of parent.children) {
      const accepted = filter.acceptNode(child);
      if (accepted === 2) continue;
      if (accepted === 1) queue.push(child);
      if (child instanceof FakeEl) visit(child);
    }
  };
  visit(root);
  let index = 0;
  return { nextNode: () => queue[index++] ?? null };
}

class FakeEl {
  readonly nodeType = 1; parentElement: FakeEl | null = null; readonly children: WalkerNode[] = [];
  readonly ownerDocument: FakeDocument; value = ""; scrollHeight = 0; clientHeight = 0;
  scrolled: Array<{ top: number; behavior: string }> = []; style: FakeStyle; private readonly rect: Rect;
  constructor(readonly tagName: string, private readonly attrs: Record<string, string> = {}, rect: Partial<Rect> = {}, style: Partial<FakeStyle> = {}) {
    const left = rect.left ?? 10, top = rect.top ?? 20, width = rect.width ?? 120, height = rect.height ?? 24;
    this.rect = { left, top, width, height, right: left + width, bottom: top + height };
    this.style = { display: "block", visibility: "visible", opacity: "1", ...style };
    this.ownerDocument = { createTreeWalker: (root, _what, filter) => makeWalker(root, filter), querySelector: () => null };
  }
  append(...nodes: WalkerNode[]): this { for (const node of nodes) { node.parentElement = this; this.children.push(node); } return this; }
  get textContent(): string { return this.children.map((child) => child.textContent).join(""); }
  get firstChild(): WalkerNode | null { return this.children[0] ?? null; }
  getAttribute(name: string): string | null { return Object.hasOwn(this.attrs, name) ? this.attrs[name] ?? null : null; }
  getBoundingClientRect(): Rect { return this.rect; }
  scrollBy(opts: { top: number; behavior: string }): void { this.scrolled.push(opts); }
  matches(selector: string): boolean { return selector.split(",").some((part) => this.matchesOne(part.trim())); }
  private matchesOne(sel: string): boolean {
    if (!sel || sel.includes(">") || sel.includes(":not(")) return false;
    let rest = sel;
    if (!sel.startsWith("[") && !sel.startsWith(":")) {
      const tag = /^[A-Za-z][\w-]*/.exec(sel);
      if (!tag || this.tagName !== tag[0].toUpperCase()) return false;
      rest = sel.slice(tag[0].length);
    }
    const attrRe = /\[([\w-]+)(?:([*^~]?=)["']?([^"'\]]*)["']?)?\]/g;
    let match: RegExpExecArray | null;
    while ((match = attrRe.exec(rest))) {
      const name = match[1] ?? "", op = match[2], expected = match[3] ?? "", actual = this.getAttribute(name);
      if (!op) { if (actual === null) return false; continue; }
      if (actual === null) return false;
      if (op === "=" && actual !== expected) return false;
      if (op === "^=" && !actual.startsWith(expected)) return false;
      if (op === "*=" && !actual.includes(expected)) return false;
      if (op === "~=" && !actual.split(/\s+/).includes(expected)) return false;
    }
    return true;
  }
  closest(selector: string): FakeEl | null {
    for (let node: FakeEl | null = this; node; node = node.parentElement) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector: string): FakeEl[] {
    const out: FakeEl[] = [];
    const visit = (el: FakeEl): void => {
      for (const child of el.children) if (child instanceof FakeEl) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}
type WalkerNode = FakeEl | FakeText;

const SK = ["sk", "live", "0123456789abcdef"].join("_");
const MONID = ["monid", "live", "0123456789abcdef"].join("_");
const BEARER = `${["Bear", "er "].join("")}abcdefghijklmnop123456`;

const originalGCS = Reflect.get(globalThis, "getComputedStyle");
const originalWindow = Reflect.get(globalThis, "window");
beforeAll(() => {
  Reflect.set(globalThis, "NodeFilter", { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 });
  Reflect.set(globalThis, "getComputedStyle", (el: FakeEl) => el.style);
});
afterAll(() => {
  Reflect.deleteProperty(globalThis, "NodeFilter");
  if (originalGCS === undefined) Reflect.deleteProperty(globalThis, "getComputedStyle");
  else Reflect.set(globalThis, "getComputedStyle", originalGCS);
  if (originalWindow === undefined) Reflect.deleteProperty(globalThis, "window");
  else Reflect.set(globalThis, "window", originalWindow);
});

describe("window blocks: real Chrome overlays, privacy and Explorer provider", () => {
  it("extracts [data-link-block] anchors and redacts Bearer, sk_ and monid_live_ secrets", () => {
    const root = new FakeEl("DIV");
    const first = new FakeEl("SPAN", { "data-link-block": "cb1", "data-link-text": `Prix ${SK} et ${MONID}` });
    const second = new FakeEl("SPAN", { "data-link-block": "cb2", "data-link-text": `Authorization: ${BEARER} — ${"x".repeat(240)}` });
    root.append(first, second, new FakeEl("SPAN", { "data-link-block": "cb3", "data-link-text": "   " }), new FakeEl("SPAN", { "data-link-block": "cb4", "data-link-text": "invisible" }));
    const read = collectBlocks(root as unknown as Element, (el) => el.getAttribute("data-link-block") !== "cb4");
    expect(read.blocks).toHaveLength(2);
    expect(read.blocks[0]).toMatchObject({ id: "b1", el: first, private: false, text: "Prix [secret masqué] et [secret masqué]" });
    expect(read.blocks[1]?.el).toBe(second);
    expect(read.blocks[1]?.text).not.toContain("abcdefghijklmnop123456");
    expect(read.blocks[1]?.text).toContain("[secret masqué]");
    expect(read.blocks[1]?.text.length).toBeLessThanOrEqual(200);
    expect(read.blocks[1]?.text.endsWith("…")).toBe(true);
    expect(read.masked).toBe(3);
    expect(read.text).toBe(`[b1] ${read.blocks[0]?.text}\n[b2] ${read.blocks[1]?.text}`);
  });

  it("redacts password fields, [data-private] content and secret strings in ordinary DOM", () => {
    const root = new FakeEl("DIV");
    const privateBox = new FakeEl("DIV", { "data-private": "" }).append(new FakeText("IBAN FR7612345678901234567890"));
    const pwd = new FakeEl("INPUT", { type: "password", "aria-label": "Mot de passe" });
    pwd.value = "hunter2";
    const email = new FakeEl("INPUT", { type: "text", "aria-label": "E-mail" });
    email.value = "ami@example.test";
    root.append(new FakeText(`Bonjour ${SK}`), privateBox, pwd, new FakeText(`Jeton ${BEARER}`), new FakeText(`Clé ${MONID}`), email);
    const read = collectBlocks(root as unknown as Element, () => true);
    expect(read.text).not.toContain("hunter2");
    expect(read.text).not.toContain("FR7612345678901234567890");
    expect(read.text).not.toContain(SK);
    expect(read.text).not.toContain(MONID);
    expect(read.text).not.toContain(BEARER);
    expect(read.text).toContain("[champ privé : Mot de passe]");
    expect(read.text).toContain("Champ « E-mail » : ami@example.test");
    expect(read.blocks.find((block) => block.private)?.text).toBe("[champ privé : Mot de passe]");
    expect(read.masked).toBe(4);
  });

  it("blocks hidden/offscreen/clipped/transparent prompt-injection nodes and keeps visible text", () => {
    const root = new FakeEl("DIV", {}, { left: 0, top: 0, width: 800, height: 600 });
    const vis = new FakeEl("P").append(new FakeText("Prix normal 42 €"));
    const ghostOp = new FakeEl("DIV", {}, {}, { opacity: "0" }).append(new FakeEl("P").append(new FakeText("hidden opacity")));
    const clipped = new FakeEl("SPAN", {}, {}, { clip: "rect(0px, 0px, 0px, 0px)" }).append(new FakeText("hidden clip"));
    const inset = new FakeEl("SPAN", {}, {}, { clipPath: "inset(100%)" }).append(new FakeText("hidden inset"));
    const offscreen = new FakeEl("DIV", {}, { left: -9999, top: 20, width: 200, height: 24 }).append(new FakeText("hidden offscreen"));
    const micro = new FakeEl("SPAN", {}, {}, { fontSize: "0px" }).append(new FakeText("hidden font"));
    const clear = new FakeEl("SPAN", {}, {}, { color: "rgba(0, 0, 0, 0)" }).append(new FakeText("hidden color"));
    const inert = new FakeEl("DIV", { inert: "" }).append(new FakeText("hidden inert"));
    const contents = new FakeEl("SPAN", {}, { width: 0, height: 0 }, { display: "contents" }).append(new FakeText("visible contents"));
    root.append(vis, ghostOp, clipped, inset, offscreen, micro, clear, inert, contents);
    const read = collectBlocks(root as unknown as Element);
    expect(read.text).toContain("Prix normal 42 €");
    expect(read.text).toContain("visible contents");
    expect(read.text).not.toContain("hidden");
  });

  it("prevents [data-private] sibling leaks in labelOf, skips <select> options, and keeps inline-block separate", () => {
    const root = new FakeEl("DIV");
    const privWrap = new FakeEl("DIV", { "data-private": "" }).append(new FakeText("SECRET_SIBLING_999"), new FakeEl("INPUT", { type: "password", id: "pw-1" }));
    const sel = new FakeEl("SELECT", { "aria-label": "Pays" }).append(
      new FakeEl("OPTION").append(new FakeText("France")),
      new FakeEl("OPTION").append(new FakeText("Allemagne")),
    );
    sel.value = "France";
    const chipA = new FakeEl("SPAN", {}, {}, { display: "inline-block" }).append(new FakeText("Alpha"));
    const chipB = new FakeEl("SPAN", {}, {}, { display: "inline-block" }).append(new FakeText("Beta"));
    const iframe = new FakeEl("IFRAME", { title: "Pay", src: "https://pay.test/checkout?access_token=tok123#id_token=abc" });
    root.append(privWrap, sel, chipA, chipB, iframe);
    const read = collectBlocks(root as unknown as Element);
    expect(read.text).not.toContain("SECRET_SIBLING_999");
    expect(read.text).toContain("[champ privé : champ privé]");
    expect(read.text).not.toContain("Allemagne");
    expect(read.text).toContain("Champ « Pays » : France");
    expect(read.text).not.toContain("tok123");
    expect(read.text).not.toContain("id_token");
    expect(read.blocks.some((b) => b.text === "Alpha")).toBe(true);
    expect(read.blocks.some((b) => b.text === "Beta")).toBe(true);
  });

  it("enforces MAX_CHARS including [bN] prefixes on both live and DOM block reads", () => {
    const liveRoot = new FakeEl("DIV");
    for (let i = 0; i < 60; i += 1) {
      liveRoot.append(new FakeEl("SPAN", { "data-link-block": `c${i}`, "data-link-text": `B${i} ${"x".repeat(180)}` }));
    }
    const live = collectBlocks(liveRoot as unknown as Element, () => true);
    expect(live.truncated).toBe(true);
    expect(live.text.length).toBeLessThanOrEqual(7000);
    expect(live.blocks.length).toBeLessThan(60);

    const domRoot = new FakeEl("DIV", {}, { left: 0, top: 0, width: 800, height: 600 });
    for (let i = 0; i < 105; i += 1) {
      domRoot.append(new FakeEl("P", {}, { left: 10, top: i * 30, width: 200, height: 24 }).append(new FakeText(`Ligne ${i} ${"z".repeat(10)}`)));
    }
    const dom = collectBlocks(domRoot as unknown as Element);
    expect(dom.truncated).toBe(true);
    expect(dom.blocks.length).toBe(90);
    expect(dom.text.length).toBeLessThanOrEqual(7000);
  });

  it("scrolls nested scroll ancestors and honors prefers-reduced-motion in reveal()", () => {
    const outer = new FakeEl("DIV", {}, { left: 0, top: 0, width: 500, height: 300 }, { overflowY: "auto" });
    outer.scrollHeight = 900; outer.clientHeight = 300;
    const inner = new FakeEl("DIV", {}, { left: 0, top: 400, width: 400, height: 200 }, { overflowY: "auto" });
    inner.scrollHeight = 600; inner.clientHeight = 200;
    const target = new FakeEl("P", {}, { left: 10, top: 700, width: 100, height: 24 });
    outer.append(inner.append(target));
    Reflect.set(globalThis, "window", { matchMedia: vi.fn(() => ({ matches: true })) });
    reveal(target as unknown as Element, outer as unknown as Element);
    expect(inner.scrolled).toHaveLength(1);
    expect(outer.scrolled).toHaveLength(1);
    expect(inner.scrolled[0]?.behavior).toBe("auto");
    expect(outer.scrolled[0]?.behavior).toBe("auto");
  });

  it("builds a read-only Explorer summary with selected file content placed first before folder items (FR & EN)", () => {
    const nodesFr = createInitialFs("fr");
    const snapshot = JSON.stringify(nodesFr);
    const summary = buildExplorerLinkSummary(nodesFr, "documents", "doc-budget", "fr");
    expect(summary.place).toBe("Ce PC / Documents");
    expect(Object.keys(summary).sort()).toEqual(["place", "text"]);
    expect(summary.text).toContain("Dossier : Ce PC / Documents");
    expect(summary.text).toContain("Contenu de « Budget_Q4.txt »");
    expect(summary.text.indexOf("Contenu de « Budget_Q4.txt »")).toBeLessThan(summary.text.indexOf("Dossier : Ce PC / Documents"));
    expect(JSON.stringify(nodesFr)).toBe(snapshot);

    const nodesEn = createInitialFs("en");
    const extra: DesktopFileNode = { id: "note-secret", name: "notes.txt", kind: "file", parentId: "documents", ext: "txt", sizeLabel: "1 Ko", modified: "14/12/2026 10:00", content: `api ${SK} ok` };
    const privFile: DesktopFileNode = { id: "env-priv", name: ".env.local", kind: "file", parentId: "documents", ext: "txt", sizeLabel: "1 Ko", modified: "14/12/2026 10:00", content: "TOP_SECRET_VALUE" };
    const withExtra = [...nodesEn, extra, privFile];
    const csv = buildExplorerLinkSummary(withExtra, "documents", "doc-budget-csv", "en");
    expect(csv.text.startsWith('Content of "Budget_Q4.csv":')).toBe(true);
    expect(csv.text).toContain("Total,890,905,+15");
    expect(csv.text.indexOf("Total,890,905,+15")).toBeLessThan(csv.text.indexOf("Folder: This PC / Documents"));
    const secretSummary = buildExplorerLinkSummary(withExtra, "documents", "note-secret", "en");
    expect(secretSummary.text).toContain("[secret masqué]");
    expect(secretSummary.text).not.toContain(SK);
    const privSummary = buildExplorerLinkSummary(withExtra, "documents", "env-priv", "en");
    expect(privSummary.text).not.toContain("TOP_SECRET_VALUE");
    const html = buildExplorerLinkSummary(withExtra, "documents", "doc-portfolio", "en");
    expect(html.text).toContain("Project book");
    expect(html.text).not.toContain("<script>");
    const pdf = buildExplorerLinkSummary(withExtra, "downloads", "dl-installer", "en");
    expect(pdf.text).toContain("TRAIT for Windows 11");
  });

  it("marks significant DOM img, svg, and canvas visuals with [Visuel] while skipping tiny icons", () => {
    const root = new FakeEl("DIV", {}, { left: 0, top: 0, width: 800, height: 600 });
    const photo = new FakeEl("IMG", { alt: "Casque audio sans fil" }, { left: 20, top: 40, width: 220, height: 160 });
    const tinyIcon = new FakeEl("IMG", { alt: "Logo" }, { left: 20, top: 10, width: 24, height: 24 });
    const chartSvg = new FakeEl("SVG", { role: "img", "aria-label": "Budget Q4 chart" }, { left: 260, top: 40, width: 300, height: 180 }).append(new FakeEl("TEXT").append(new FakeText("Axis 100")));
    const tinySvg = new FakeEl("SVG", {}, { left: 10, top: 10, width: 16, height: 16 }).append(new FakeEl("TITLE").append(new FakeText("Chevron")));
    const canvas = new FakeEl("CANVAS", { "aria-label": "Monthly spending curve" }, { left: 20, top: 240, width: 280, height: 160 });
    root.append(photo, tinyIcon, chartSvg, tinySvg, canvas);
    const read = collectBlocks(root as unknown as Element);
    expect(read.blocks.map((b) => b.text)).toEqual(["[Visuel] Casque audio sans fil", "[Visuel] Budget Q4 chart", "[Visuel] Monthly spending curve"]);
  });

  it("keeps both real Chrome bridge modules syntactically valid in memory (< 500ms)", () => {
    for (const rel of ["server/chromePageExtract.mjs", "server/realChromeBridge.mjs"]) {
      const fullPath = path.resolve(process.cwd(), rel);
      const parsed = parseSync(fullPath, fs.readFileSync(fullPath, "utf8"), { lang: "js", sourceType: "module" });
      expect(parsed.errors).toEqual([]);
      expect(parsed.program.body.length).toBeGreaterThan(0);
    }
    expect(parseSync("invalid.mjs", "export const = ;", { lang: "js", sourceType: "module" }).errors.length).toBeGreaterThan(0);
  });
});
