import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

interface FakeRect { left: number; top: number; width: number; height: number }
interface RectLike extends FakeRect { right: number; bottom: number }
interface StyleLike {
  display: string; visibility: string; opacity: string;
  position?: string; overflow?: string; overflowX?: string; overflowY?: string;
}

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
  const attrRe = /\[([\w-]+)(?:(\^=|\*=|~=|=)["']?([^"'\]]*)["']?)?\]/g;
  let attr: RegExpExecArray | null;
  while ((attr = attrRe.exec(rest))) {
    const name = attr[1] ?? "", op = attr[2] ?? "", expected = attr[3] ?? "", actual = el.getAttribute(name);
    if (!op) { if (actual === null) return false; continue; }
    if (actual === null) return false;
    if (op === "=" && actual !== expected) return false;
    if (op === "^=" && !actual.startsWith(expected)) return false;
    if (op === "*=" && !actual.includes(expected)) return false;
    if (op === "~=" && !actual.split(/\s+/).includes(expected)) return false;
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
    walk(this); return out;
  }
  querySelector(selector: string): DomEl | null { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector: string): DomEl | null { for (let n: DomEl | null = this; n; n = n.parentElement) if (n.matches(selector)) return n; return null; }
}

interface ExtractExprs { blocks: string; extract: string }
function loadExprs(): ExtractExprs {
  const source = read("server/chromePageExtract.mjs").replace(/export\s+const\s+/g, "const ");
  const fn = new Function(`${source}; return { blocks: PAGE_BLOCKS_EXPR, extract: PAGE_EXTRACT_EXPR };`) as unknown as () => ExtractExprs;
  return fn();
}

interface VisualViewportLike { width: number; height: number; offsetLeft: number; offsetTop: number; scale: number; pageLeft: number; pageTop: number }
interface FakeDocument {
  documentElement: { clientWidth: number; clientHeight: number };
  body: DomEl | null;
  querySelector: (selector: string) => DomEl | null;
  querySelectorAll: (selector: string) => DomEl[];
  scrollX: number;
  scrollY: number;
}
type EvalResult = { blocks?: Array<Record<string, unknown>>; text?: string; scrollX?: number; scrollY?: number };

function evalPageExpr(expr: string, doc: FakeDocument, vv?: VisualViewportLike): EvalResult {
  const win = { innerWidth: 1000, innerHeight: 800, scrollX: doc.scrollX, scrollY: doc.scrollY, visualViewport: vv };
  const style = (el?: DomEl): StyleLike => ({
    display: el?.attrs["data-test-display"] ?? "block",
    visibility: el?.attrs["data-test-visibility"] ?? "visible",
    opacity: el?.attrs["data-test-opacity"] ?? "1",
    position: el?.attrs["data-test-pos"] ?? "static",
    overflow: el?.attrs["data-test-overflow"] ?? "",
    overflowX: el?.attrs["data-test-overflow-x"] ?? "",
    overflowY: el?.attrs["data-test-overflow-y"] ?? "",
  });
  const fn = new Function("window", "document", "getComputedStyle", `return ${expr};`) as unknown as (
    w: typeof win, d: FakeDocument, g: (el?: DomEl) => StyleLike,
  ) => EvalResult;
  return fn(win, doc, style);
}

function makeDoc(body: DomEl, scrollX = 0, scrollY = 0): FakeDocument {
  return {
    documentElement: { clientWidth: 1000, clientHeight: 800 }, body, scrollX, scrollY,
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
  };
}

describe("chromePageExtract Wave 2 accuracy & privacy", () => {
  it("clips w and h when elements scroll partially off the top or left viewport edge (P0-1)", () => {
    const body = new DomEl("body");
    const main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    const tall = new DomEl("p", {}, { left: -100, top: -200, width: 300, height: 400 }, "Paragraphe partiellement visible");
    main.append(tall);
    body.append(main);
    const res = evalPageExpr(loadExprs().blocks, makeDoc(body));
    const p = res.blocks?.find((b) => b.text === "Paragraphe partiellement visible");
    expect(p).toMatchObject({ x: 0, y: 0, w: 0.2, h: 0.25 });
  });

  it("excludes h1, header, nav, banner, and navigation from blocks while keeping h1 in text summary (P1-1)", () => {
    const body = new DomEl("body");
    const header = new DomEl("header", {}, { left: 0, top: 0, width: 1000, height: 70 });
    header.append(
      new DomEl("a", { href: "/" }, { left: 20, top: 15, width: 120, height: 30 }, "Lien header"),
      new DomEl("img", { src: "banner.jpg", alt: "Logo géant" }, { left: 200, top: 5, width: 180, height: 60 }),
    );
    const nav = new DomEl("nav", {}, { left: 0, top: 70, width: 1000, height: 40 });
    nav.append(new DomEl("a", { href: "/shop" }, { left: 20, top: 75, width: 100, height: 24 }, "Boutique nav"));
    const main = new DomEl("main", {}, { left: 0, top: 120, width: 1000, height: 680 });
    const h1 = new DomEl("h1", {}, { left: 20, top: 130, width: 400, height: 40 }, "Titre Principal Page");
    const h2 = new DomEl("h2", {}, { left: 20, top: 190, width: 320, height: 30 }, "Offre retenue");
    const card = new DomEl("article", {}, { left: 20, top: 240, width: 300, height: 180 });
    const artHdr = new DomEl("header", {}, { left: 20, top: 240, width: 300, height: 36 });
    artHdr.append(new DomEl("h3", {}, { left: 24, top: 244, width: 220, height: 26 }, "En-tête article"));
    card.append(artHdr);
    main.append(h1, h2, card);
    body.append(header, nav, main);
    const res = evalPageExpr(loadExprs().extract, makeDoc(body));
    const texts = (res.blocks ?? []).map((b) => String(b.text));
    expect(texts).not.toContain("Titre Principal Page");
    expect(texts).not.toContain("Lien header");
    expect(texts).not.toContain("Logo géant");
    expect(texts).not.toContain("Boutique nav");
    expect(texts).toContain("Offre retenue");
    expect(texts).toContain("En-tête article");
    expect(res.text).toContain("Titres: Titre Principal Page");
  });

  it("strips private/hidden/script nodes in portal dialogs outside main and redacts OTP & secrets (P0-3, P1-5)", () => {
    const body = new DomEl("body");
    const main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 }, "Contenu principal de la page. ".repeat(6));
    const secretNode = new DomEl("div", {}, { left: 10, top: 10, width: 200, height: 40 }, "clé AIza" + "A".repeat(35) + " et glpat-" + "b".repeat(22));
    const hiddenText = new DomEl("div", { "data-test-display": "none" }, { left: 10, top: 60, width: 200, height: 20 }, "MENU_CACHE_INTERNE");
    main.append(secretNode, hiddenText);
    const dlg = new DomEl("div", { role: "dialog" }, { left: 200, top: 180, width: 420, height: 220 }, "Vérification compte");
    dlg.append(
      new DomEl("span", { "data-private": "" }, { left: 220, top: 210, width: 120, height: 20 }, "SECRET_PRIV_999"),
      new DomEl("input", { autocomplete: "one-time-code", "aria-label": "Code OTP" }, { left: 220, top: 240, width: 120, height: 30 }),
      new DomEl("script", {}, { left: 0, top: 0, width: 10, height: 10 }, "window.__TOKEN='oops'"),
      new DomEl("div", { "aria-hidden": "true" }, { left: 0, top: 0, width: 10, height: 10 }, "SR_NOISE"),
      new DomEl("p", {}, { left: 220, top: 280, width: 320, height: 30 }, "Confirme le paiement 49 EUR"),
    );
    const hiddenDlg = new DomEl("div", { role: "dialog", "data-test-display": "none" }, { left: 0, top: 0, width: 300, height: 150 });
    hiddenDlg.append(new DomEl("h2", {}, { left: 10, top: 10, width: 200, height: 30 }, "TITRE_DIALOG_CACHE"));
    body.append(main, dlg, hiddenDlg);
    const res = evalPageExpr(loadExprs().extract, makeDoc(body));
    expect(res.text).toContain("Vérification compte");
    expect(res.text).toContain("Confirme le paiement 49 EUR");
    expect(res.text).toContain("[secret masqué]");
    expect(res.text).not.toContain("AIza" + "A".repeat(35));
    expect(res.text).not.toContain("glpat-" + "b".repeat(22));
    expect(res.text).not.toContain("MENU_CACHE_INTERNE");
    expect(res.text).not.toContain("SECRET_PRIV_999");
    expect(res.text).not.toContain("window.__TOKEN");
    expect(res.text).not.toContain("SR_NOISE");
    expect(res.text).not.toContain("TITRE_DIALOG_CACHE");
  });

  it("scores before capping, clips overflow containers, handles visualViewport and ignores icon-only a:has(img) (P1-4)", () => {
    const body = new DomEl("body");
    const main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    for (let i = 0; i < 180; i++) {
      main.append(new DomEl("a", { href: `/x${i}` }, { left: 10 + (i % 20) * 40, top: 10 + Math.floor(i / 20) * 20, width: 32, height: 16 }, `L${i}`));
    }
    const target = new DomEl("h2", {}, { left: 20, top: 520, width: 320, height: 32 }, "Prix garanti 99 EUR");
    const carousel = new DomEl("div", { "data-test-overflow": "hidden" }, { left: 20, top: 600, width: 200, height: 80 });
    const outside = new DomEl("p", {}, { left: 500, top: 610, width: 160, height: 30 }, "Carte hors carrousel");
    carousel.append(outside);
    const tinyWrap = new DomEl("a", { href: "/badge" }, { left: 400, top: 520, width: 240, height: 120 }, "Badge vérifié");
    tinyWrap.append(new DomEl("img", { src: "check.svg", alt: "Check" }, { left: 404, top: 524, width: 16, height: 16 }));
    main.append(target, carousel, tinyWrap);
    body.append(main);
    const vv: VisualViewportLike = { width: 800, height: 600, offsetLeft: 20, offsetTop: 10, scale: 1.25, pageLeft: 40, pageTop: 150 };
    const res = evalPageExpr(loadExprs().blocks, makeDoc(body), vv);
    const blocks = res.blocks ?? [];
    expect(blocks.some((b) => b.text === "Prix garanti 99 EUR")).toBe(true);
    expect(blocks.some((b) => b.text === "Carte hors carrousel")).toBe(false);
    expect(blocks.find((b) => b.text === "Badge vérifié")?.kind).not.toBe("media");
    expect(res.scrollX).toBe(40);
    expect(res.scrollY).toBe(150);
  });

  it("caps visual media blocks conservatively when text blocks are present and keeps paragraph with strong child", () => {
    const body = new DomEl("body");
    const main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    for (let i = 0; i < 12; i++) {
      main.append(new DomEl("img", { src: `p${i}.jpg`, alt: `Photo produit ${i}` }, { left: (i % 4) * 240, top: Math.floor(i / 4) * 180, width: 200, height: 150 }));
    }
    for (let i = 0; i < 8; i++) {
      main.append(new DomEl("p", {}, { left: 10, top: 600 + i * 20, width: 400, height: 18 }, `Détail technique ${i}`));
    }
    const longPara = new DomEl("p", {}, { left: 10, top: 560, width: 600, height: 32 }, "Texte long de démonstration ".repeat(9));
    longPara.append(new DomEl("strong", {}, { left: 10, top: 560, width: 40, height: 18 }, "Important"));
    main.append(longPara);
    body.append(main);
    const blocks = evalPageExpr(loadExprs().blocks, makeDoc(body)).blocks ?? [];
    expect(blocks.filter((b) => b.kind === "media").length).toBeLessThanOrEqual(8);
    expect(blocks.some((b) => String(b.text).startsWith("Texte long"))).toBe(true);
  });
});

describe("chromeBridgeTabs anti-race & navigation sync", () => {
  it("re-extracts blocks on activateTab, clears on frameNavigated/pushState, and ignores stale scroll races", async () => {
    const tabsUrl = pathToFileURL(path.resolve(process.cwd(), "server/chromeBridgeTabs.mjs")).href;
    const mod = (await import(/* @vite-ignore */ tabsUrl)) as unknown as {
      isScrollKey: (k: string) => boolean;
      createTabManager: (deps: Record<string, unknown>) => {
        tabs: Array<{ id: string; url: string; pageBlocks: Array<{ text: string }>; scrollY: number }>;
        createTab: (url: string, activate: boolean) => Promise<{ id: string; sessionId: string; url: string; pageBlocks: Array<{ text: string }>; scrollY: number }>;
        activateTab: (id: string) => Promise<void>;
        syncBlocks: (tab: unknown) => Promise<void>;
        handleCdpEvent: (method: string, params: Record<string, unknown>, sessionId: string) => void;
      };
    };
    expect(mod.isScrollKey("PageDown")).toBe(true);
    expect(mod.isScrollKey("a")).toBe(false);
    const evals: Array<(v: unknown) => void> = [];
    let pushes = 0;
    const mgr = mod.createTabManager({
      cdp: (method: string) => {
        if (method === "Target.createTarget") return Promise.resolve({ targetId: `t${Math.random()}` });
        if (method === "Target.attachToTarget") return Promise.resolve({ sessionId: `s${Math.random()}` });
        if (method === "Runtime.evaluate") return new Promise((resolve) => { evals.push(resolve); });
        return Promise.resolve({});
      },
      fire: () => {}, quiet: <T,>(p: Promise<T>) => p.catch(() => null), hostOf: (u: string) => u,
      pushState: () => { pushes += 1; }, stopStream: () => Promise.resolve(), startStream: () => Promise.resolve(),
      applyMetrics: () => Promise.resolve(), onWindowClosed: () => {},
    });
    const tabPromise = mgr.createTab("https://example.com/a", true);
    await new Promise((r) => setTimeout(r, 0));
    evals.shift()?.({ result: { value: "https://example.com/a|complete" } });
    await new Promise((r) => setTimeout(r, 0));
    evals.shift()?.({ result: { value: { blocks: [{ id: "cb1", text: "Initial", x: 0.1, y: 0.1, w: 0.2, h: 0.1, kind: "line" }], scrollY: 0 } } });
    const tab = await tabPromise;
    expect(tab.pageBlocks[0]?.text).toBe("Initial");
    // Out-of-order scroll sync: second resolves before first -> stale first must be dropped.
    const s1 = mgr.syncBlocks(tab);
    const s2 = mgr.syncBlocks(tab);
    evals.pop()?.({ result: { value: { blocks: [{ id: "cb1", text: "Newer", x: 0.1, y: 0.2, w: 0.2, h: 0.1, kind: "line" }], scrollY: 200 } } });
    evals.pop()?.({ result: { value: { blocks: [{ id: "cb1", text: "Stale", x: 0.1, y: 0.1, w: 0.2, h: 0.1, kind: "line" }], scrollY: 10 } } });
    await Promise.all([s1, s2]);
    expect(tab.pageBlocks[0]?.text).toBe("Newer");
    expect(tab.scrollY).toBe(200);
    const pushesBefore = pushes;
    mgr.handleCdpEvent("Page.navigatedWithinDocument", { url: "https://example.com/b" }, tab.sessionId);
    expect(tab.pageBlocks).toEqual([]);
    expect(pushes).toBe(pushesBefore + 1);
  });
});
