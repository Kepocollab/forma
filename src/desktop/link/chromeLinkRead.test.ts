import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { providerOf } from "./linkProviders";
import { collectBlocks } from "./windowBlocks";

const read = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
const lineCount = (text: string): number => text.trimEnd().split("\n").length;

interface FakeRect { left: number; top: number; width: number; height: number }
interface RectLike extends FakeRect { right: number; bottom: number }

function matchesPart(el: DomEl, rawPart: string): boolean {
  let rest = rawPart.trim();
  for (const m of Array.from(rest.matchAll(/:has\(([^)]+)\)/g))) {
    if (!el.querySelectorAll(m[1] ?? "").length) return false;
    rest = rest.replace(m[0], "");
  }
  for (const m of Array.from(rest.matchAll(/:not\(([^)]+)\)/g))) {
    if (matchesPart(el, m[1] ?? "")) return false;
    rest = rest.replace(m[0], "");
  }
  const tag = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tag) { if (el.tagName !== tag[0].toUpperCase()) return false; rest = rest.slice(tag[0].length); }
  const attrRe = /\[([\w-]+)(?:(\^=|\*=|=)["']?([^"'\]]*)["']?)?\]/g;
  let attr: RegExpExecArray | null;
  while ((attr = attrRe.exec(rest))) {
    const name = attr[1] ?? "", op = attr[2] ?? "", expected = attr[3] ?? "", actual = el.getAttribute(name);
    if (!op) { if (actual === null) return false; continue; }
    if (actual === null) return false;
    if (op === "=" && actual !== expected) return false;
    if (op === "^=" && !actual.startsWith(expected)) return false;
    if (op === "*=" && !actual.includes(expected)) return false;
  }
  return true;
}

class DomEl {
  readonly tagName: string;
  readonly attrs: Record<string, string>;
  readonly rect: FakeRect;
  readonly children: DomEl[] = [];
  parentElement: DomEl | null = null;
  value = "";
  checked = false;
  text: string;
  constructor(tag: string, attrs: Record<string, string> = {}, rect: Partial<FakeRect> = {}, text = "") {
    this.tagName = tag.toUpperCase(); this.attrs = attrs;
    this.rect = { left: rect.left ?? 0, top: rect.top ?? 0, width: rect.width ?? 120, height: rect.height ?? 60 };
    this.text = text;
  }
  append(...kids: DomEl[]): this { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  get innerText(): string { return (this.text ? [this.text] : []).concat(this.children.map((c) => c.innerText)).join(" "); }
  get textContent(): string { return this.innerText; }
  getAttribute(name: string): string | null { return Object.hasOwn(this.attrs, name) ? this.attrs[name] ?? null : null; }
  getBoundingClientRect(): RectLike { const r = this.rect; return { ...r, right: r.left + r.width, bottom: r.top + r.height }; }
  contains(other: DomEl | null): boolean { for (let n = other; n; n = n.parentElement) if (n === this) return true; return false; }
  matches(selector: string): boolean { return selector.split(",").some((part) => matchesPart(this, part)); }
  querySelectorAll(selector: string): DomEl[] {
    const out: DomEl[] = [];
    const walk = (el: DomEl): void => { for (const child of el.children) { if (child.matches(selector)) out.push(child); walk(child); } };
    walk(this);
    return out;
  }
  querySelector(selector: string): DomEl | null { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector: string): DomEl | null { for (let n: DomEl | null = this; n; n = n.parentElement) if (n.matches(selector)) return n; return null; }
  remove(): void { if (!this.parentElement) return; const i = this.parentElement.children.indexOf(this); if (i >= 0) this.parentElement.children.splice(i, 1); this.parentElement = null; }
  cloneNode(deep = false): DomEl {
    const copy = new DomEl(this.tagName, { ...this.attrs }, { ...this.rect }, this.text);
    if (deep) copy.append(...this.children.map((c) => c.cloneNode(true)));
    return copy;
  }
}

interface ExtractExprs { blocks: string; extract: string }
function loadExprs(): ExtractExprs {
  const source = read("server/chromePageExtract.mjs").replace(/export\s+const\s+/g, "const ");
  const fn = new Function(`${source}; return { blocks: PAGE_BLOCKS_EXPR, extract: PAGE_EXTRACT_EXPR };`) as unknown as () => ExtractExprs;
  return fn();
}
interface FakeDocument {
  documentElement: { clientWidth: number; clientHeight: number };
  body: DomEl | null;
  querySelector: (selector: string) => DomEl | null;
  querySelectorAll: (selector: string) => DomEl[];
  scrollX: number;
  scrollY: number;
}
type EvalResult = { blocks?: Array<Record<string, unknown>>; text?: string; scrollX?: number; scrollY?: number };
function evalPageExpr(expr: string, doc: FakeDocument): EvalResult {
  const win = { innerWidth: 1000, innerHeight: 800, scrollX: doc.scrollX, scrollY: doc.scrollY };
  const style = (el?: DomEl) => ({ display: el?.attrs["data-test-display"] ?? "block", visibility: el?.attrs["data-test-visibility"] ?? "visible", opacity: el?.attrs["data-test-opacity"] ?? "1" });
  const fn = new Function("window", "document", "getComputedStyle", `return ${expr};`) as unknown as (
    w: typeof win, d: FakeDocument, g: (el?: DomEl) => { display: string; visibility: string; opacity: string },
  ) => EvalResult;
  return fn(win, doc, style);
}

describe("Chrome avatar-link page text reading", () => {
  it("extracts visible page text and blocks in realChromeBridge and exposes them via Chrome link provider", () => {
    const bridge = read("server/realChromeBridge.mjs"), extract = read("server/chromePageExtract.mjs");
    const hook = read("src/desktop/useRealChrome.ts"), app = read("src/desktop/WindowsChromeApp.tsx");
    const blocks = read("src/desktop/link/windowBlocks.ts"), agent = read("src/desktop/link/linkAgent.ts");

    expect(bridge).toContain("PAGE_EXTRACT_EXPR");
    expect(bridge).toContain("PAGE_BLOCKS_EXPR");
    expect(bridge).toContain("./chromePageExtract.mjs");
    expect(bridge).toContain("tab.pageText");
    expect(bridge).toContain("tab.pageBlocks");
    expect(bridge).toContain("pageBlocks: Array.isArray(pageBlocks)");
    expect(bridge).toContain('o.kind === "media"');
    expect(bridge).toContain("scheduleMeta(active, 280)");
    expect(bridge).toContain("scheduleScrollSync(active)");
    expect(bridge).toContain("}, 60)");
    expect(bridge).toContain("}, 110)");
    expect(bridge).toContain("scrollY: 0");
    expect(bridge).toContain("scrollY: Number(scrollY) || 0");
    expect(bridge).toContain("tab.scrollY = Number(val.scrollY) || 0");
    expect(extract).toContain('input[type="password"]');
    expect(extract).toContain("PAGE_BLOCKS_EXPR");
    expect(extract).toContain('a:has(img)');
    expect(extract).toContain('a:has(video)');
    expect(extract).toContain("blocks");
    expect(extract).toContain("clamp");
    expect(extract).toContain("kind");
    expect(extract).toContain("data-private");
    expect(extract).toContain("isMedia ? 'media'");
    expect(extract).toContain("scrollX: Math.round(window.scrollX || 0), scrollY: Math.round(window.scrollY || 0)");
    expect(hook).toContain("pageText: string");
    expect(hook).toContain("pageBlocks: readonly RealChromeBlock[]");
    expect(hook).toContain("interface RealChromeBlock");
    expect(hook).toContain('"field" | "line" | "zone" | "media"');
    expect(hook).toContain("scrollY: number");
    expect(hook).toContain("scrollY,");
    expect(app).toContain('useLinkProvider("chrome"');
    expect(app).toContain("realActive?.pageText");
    expect(app).toContain("realActive?.pageBlocks");
    expect(app).toContain("scrollY={realActive?.scrollY ?? 0}");
    expect(app).toContain("data-scroll-y={scrollY}");
    expect(app).toContain("wd-ch-live-blocks");
    expect(app).toContain("data-link-block={b.id}");
    expect(app).toContain("focusedRef.current");
    expect(blocks).toContain("[data-link-block]");
    expect(blocks).toContain("Bearer");
    expect(blocks).toContain("data-link-kind");
    expect(blocks).toContain("[Visuel]");
    expect(agent).toContain("extracted web page text");
    expect(agent).toContain("4800");
    expect(agent).toContain("[Visuel]");
    expect(providerOf("non-existent")).toBeUndefined();
  });

  it("extracts visual media blocks with semantic labels, dedupes nested visuals and returns scroll position", () => {
    const page = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    const photo = new DomEl("img", { src: "photo.jpg", alt: "Casque audio sans fil" }, { left: 60, top: 80, width: 320, height: 240 });
    const figure = new DomEl("figure", {}, { left: 60, top: 360, width: 340, height: 280 });
    const figureImg = new DomEl("img", { src: "keyboard.jpg", alt: "Clavier mécanique" }, { left: 60, top: 360, width: 340, height: 210 });
    const figcaption = new DomEl("figcaption", {}, { left: 60, top: 575, width: 340, height: 60 }, "Clavier testé en studio");
    figure.append(figureImg, figcaption);
    const chart = new DomEl("figure", {}, { left: 440, top: 80, width: 260, height: 220 });
    const canvas = new DomEl("canvas", {}, { left: 440, top: 80, width: 260, height: 170 });
    const cap = new DomEl("figcaption", {}, { left: 440, top: 255, width: 260, height: 40 }, "Ventes du trimestre");
    chart.append(canvas, cap);
    const card = new DomEl("div", {}, { left: 440, top: 340, width: 280, height: 240 });
    const link = new DomEl("a", { href: "/product" }, { left: 440, top: 340, width: 280, height: 200 });
    const thumb = new DomEl("img", { src: "shoe.jpg", alt: "Baskets rouges" }, { left: 440, top: 340, width: 280, height: 200 });
    link.append(thumb);
    const heading = new DomEl("h3", {}, { left: 440, top: 550, width: 280, height: 30 }, "Promo baskets");
    card.append(link, heading);
    const roleImg = new DomEl("div", { role: "img", "aria-label": "Carte météo" }, { left: 740, top: 80, width: 200, height: 150 });
    const icon = new DomEl("img", { src: "logo.png", alt: "Logo" }, { left: 10, top: 10, width: 32, height: 32 });
    const h1 = new DomEl("h1", {}, { left: 20, top: 20, width: 300, height: 44 }, "Boutique tech");
    const links: DomEl[] = [];
    for (let i = 0; i < 30; i++) links.push(new DomEl("a", { href: `/l${i}` }, { left: 20, top: 600 + i * 5, width: 90, height: 18 }, `Lien ${i}`));
    page.append(icon, h1, photo, chart, figure, card, roleImg, ...links);
    const body = new DomEl("body");
    body.append(page);
    const doc: FakeDocument = {
      documentElement: { clientWidth: 1000, clientHeight: 800 }, body, scrollX: 12.4, scrollY: 237.6,
      querySelector: () => null, querySelectorAll: (selector) => body.querySelectorAll(selector),
    };
    const exprs = loadExprs();
    const result = evalPageExpr(exprs.blocks, doc);
    const blocks = result.blocks ?? [];
    expect(exprs.blocks).not.toContain("cloneNode");
    expect(exprs.extract).toContain("cloneNode");
    expect(result.scrollX).toBe(12);
    expect(result.scrollY).toBe(238);
    expect(blocks.length).toBeLessThanOrEqual(24);
    const media = blocks.filter((b) => b.kind === "media");
    expect(media.map((b) => b.text).sort()).toEqual(["Baskets rouges", "Carte météo", "Casque audio sans fil", "Clavier mécanique", "Ventes du trimestre"]);
    expect(blocks.filter((b) => b.text === "Carte météo")).toHaveLength(1);
    expect(blocks.filter((b) => b.text === "Clavier mécanique")).toHaveLength(1);
    expect(blocks.some((b) => b.text === "Logo")).toBe(false);
    expect(blocks.some((b) => b.text === "Boutique tech")).toBe(false);
    const photoBlock = blocks.find((b) => b.text === "Casque audio sans fil");
    expect(photoBlock).toMatchObject({ x: 0.06, y: 0.1, w: 0.32, h: 0.3, kind: "media" });
    const fullDoc: FakeDocument = { ...doc, body: null };
    const full = evalPageExpr(exprs.extract, fullDoc);
    expect(full.scrollY).toBe(238);
    expect((full.blocks ?? []).filter((b) => b.kind === "media")).toHaveLength(5);
  });

  it("prefixes live media blocks with [Visuel] without double-prefixing", () => {
    const root = new DomEl("div");
    root.append(
      new DomEl("span", { "data-link-block": "cb1", "data-link-kind": "media", "data-link-text": "Casque audio" }),
      new DomEl("span", { "data-link-block": "cb2", "data-link-kind": "media", "data-link-text": "[Visuel] Déjà préfixé" }),
      new DomEl("span", { "data-link-block": "cb3", "data-link-kind": "zone", "data-link-text": "Paragraphe normal" }),
    );
    const live = collectBlocks(root as unknown as Element, () => true);
    expect(live.blocks.map((b) => b.text)).toEqual(["[Visuel] Casque audio", "[Visuel] Déjà préfixé", "Paragraphe normal"]);
    expect(live.text).toBe("[b1] [Visuel] Casque audio\n[b2] [Visuel] Déjà préfixé\n[b3] Paragraphe normal");
  });

  it("extracts readable img src filename stems when alt is missing and reads active dialogs outside main", () => {
    const body = new DomEl("body");
    const main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 }, "Contenu principal de la page. ".repeat(6));
    const img1 = new DomEl("img", { src: "https://cdn.example/250px-Tour_Eiffel_nuit.jpg" }, { left: 40, top: 60, width: 240, height: 160 });
    const img2 = new DomEl("img", { src: "https://cdn.example/250px-Musee_Louvre.jpg" }, { left: 320, top: 60, width: 240, height: 160 });
    main.append(img1, img2);
    const dialog = new DomEl("div", { role: "dialog" }, { left: 200, top: 180, width: 420, height: 220 }, "Accepter les préférences de cookies");
    const hiddenDialog = new DomEl("div", { role: "dialog", "data-test-display": "none" }, { left: 200, top: 180, width: 420, height: 220 }, "Dialogue masqué secret");
    body.append(main, dialog, hiddenDialog);
    const doc: FakeDocument = {
      documentElement: { clientWidth: 1000, clientHeight: 800 }, body, scrollX: 0, scrollY: 0,
      querySelector: (sel) => body.querySelector(sel), querySelectorAll: (sel) => body.querySelectorAll(sel),
    };
    const exprs = loadExprs();
    const res = evalPageExpr(exprs.extract, doc);
    const labels = (res.blocks ?? []).filter((b) => b.kind === "media").map((b) => b.text).sort();
    expect(labels).toEqual(["Musee Louvre", "Tour Eiffel nuit"]);
    expect(res.text).toContain("Accepter les préférences de cookies");
    expect(res.text).not.toContain("Dialogue masqué secret");
    const body2 = new DomEl("body"), main2 = new DomEl("main", {}, { left: 0, top: 0, width: 800, height: 200 }, "Court");
    const hidden2 = new DomEl("div", { role: "dialog", "data-test-display": "none" }, { left: 10, top: 10, width: 200, height: 100 }, "Caché dans le body");
    body2.append(main2, new DomEl("p", {}, { left: 10, top: 220, width: 400, height: 40 }, "Texte utile hors main"), hidden2);
    const shortRoot = evalPageExpr(exprs.extract, { ...doc, body: body2, querySelector: (s) => body2.querySelector(s), querySelectorAll: (s) => body2.querySelectorAll(s) });
    expect(shortRoot.text).toContain("Texte utile hors main");
    expect(shortRoot.text).not.toContain("Caché dans le body");
  });

  it("clears stale page state on navigation and runs a post-hydration refresh in realChromeBridge", () => {
    const bridge = read("server/realChromeBridge.mjs");
    expect(bridge).toContain("clearTabPage(tab)");
    expect(bridge).toContain("tab.navSeq = (tab.navSeq || 0) + 1");
    expect(bridge).toContain("scheduleHydrate(tab, 900)");
  });

  it("keeps generic Chrome extraction free of per-site overfitting", () => {
    const extract = read("server/chromePageExtract.mjs");
    expect(extract).not.toMatch(/youtube\.com|amazon\.|google\.|tiktok\./i);
  });

  it("keeps every touched bridge and link file within the 300-line hygiene cap without any or ts-ignore", () => {
    const files = [
      "server/chromePageExtract.mjs", "server/realChromeBridge.mjs", "src/desktop/useRealChrome.ts", "src/desktop/WindowsChromeApp.tsx",
      "src/desktop/link/windowBlocks.ts", "src/desktop/link/linkAgent.ts", "src/desktop/link/useRepereSync.ts",
    ];
    for (const file of files) expect(lineCount(read(file))).toBeLessThanOrEqual(300);
    for (const file of ["src/desktop/useRealChrome.ts", "src/desktop/WindowsChromeApp.tsx", "src/desktop/link/windowBlocks.ts", "src/desktop/link/linkAgent.ts", "src/desktop/link/useRepereSync.ts"]) {
      const text = read(file);
      expect(text).not.toMatch(/(?::\s*any\b|as\s+any\b|<any>)/);
      expect(text).not.toContain("@ts-ignore");
    }
  });

  it("keeps terminal auto-scroll resume threshold at 40 px", () => {
    const terminal = read("src/desktop/terminal/DesktopTerminal.tsx");
    expect(terminal).toContain("AUTO_SCROLL_EPS = 40");
    expect(terminal).toContain("<= AUTO_SCROLL_EPS");
  });

  it("keeps linked avatar visible when maximized, provides reply close X, removes blue focus box and preset suggestions", () => {
    const ctrl = read("src/desktop/link/useLinkController.ts"), overlay = read("src/desktop/link/ReperesOverlay.tsx");
    const card = read("src/desktop/link/RepereCard.tsx"), css = read("src/styles/reperes.css");

    expect(ctrl).toContain("Math.max(84, cur.base.y + 84)");
    expect(ctrl).toContain("w.z !== lastZ");
    expect(overlay).toContain("onClose={dismiss}");
    expect(overlay).not.toContain("StarterCard");
    expect(card).not.toContain("StarterCard");
    expect(card).toContain("rp-close");
    expect(css).not.toMatch(/focus[^{]*\{[^}]*var\(--signal\)/);
    expect(css).not.toContain(".rp-sugg");
    expect(css).toContain(".rp-dock input:focus");
    expect(ctrl).toContain("skin.current?.s.destroy()");

    const termCss = read("src/styles/terminal.css");
    expect(termCss).toContain("overflow-y: auto");
    expect(termCss).not.toMatch(/\.ft-scroll\s*\{[^}]*justify-content:\s*flex-end/);
    expect(termCss).not.toMatch(/\.ft-scroll\s*\{[^}]*overflow:\s*hidden/);
  });
});
