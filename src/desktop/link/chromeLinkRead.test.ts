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

function loadExprs(): { blocks: string; extract: string } {
  const source = read("server/chromePageExtract.mjs").replace(/export\s+const\s+/g, "const ");
  return (new Function(`${source}; return { blocks: PAGE_BLOCKS_EXPR, extract: PAGE_EXTRACT_EXPR };`) as () => { blocks: string; extract: string })();
}

function evalPageExpr(expr: string, body: DomEl | null, scrollX = 0, scrollY = 0) {
  const win = { innerWidth: 1000, innerHeight: 800, scrollX, scrollY };
  const doc = {
    documentElement: { clientWidth: 1000, clientHeight: 800 }, body, scrollX, scrollY,
    querySelector: (s: string) => body?.querySelector(s) ?? null,
    querySelectorAll: (s: string) => body?.querySelectorAll(s) ?? [],
  };
  const style = (el?: DomEl) => ({ display: el?.attrs["data-test-display"] ?? "block", visibility: el?.attrs["data-test-visibility"] ?? "visible", opacity: el?.attrs["data-test-opacity"] ?? "1" });
  return (new Function("window", "document", "getComputedStyle", `return ${expr};`) as (w: typeof win, d: typeof doc, g: typeof style) => { blocks?: Array<Record<string, unknown>>; text?: string; scrollX?: number; scrollY?: number })(win, doc, style);
}

describe("Chrome avatar-link page text reading", () => {
  it("wires bridge, tabs, live view, and Chrome link provider contracts", () => {
    const bridge = read("server/realChromeBridge.mjs"), tabs = read("server/chromeBridgeTabs.mjs");
    const hook = read("src/desktop/useRealChrome.ts"), app = read("src/desktop/WindowsChromeApp.tsx");
    const view = read("src/desktop/LiveChromeView.tsx"), native = read("src/desktop/native/NativeSimApps.tsx");

    expect(bridge).toContain("./chromeBridgeTabs.mjs");
    expect(bridge).toContain("scheduleScrollSync");
    expect(tabs).toContain("PAGE_EXTRACT_EXPR");
    expect(tabs).toContain("PAGE_BLOCKS_EXPR");
    expect(tabs).toContain("clearTabPage(tab)");
    expect(tabs).toContain("scheduleHydrate(tab, 900)");
    expect(tabs).toContain("syncBlocks(next)");
    expect(tabs).toContain("blockSeq");
    expect(hook).toContain("frameSize");
    expect(hook).toContain("awaitingTabFrame");
    expect(view).toContain("wd-ch-live-blocks");
    expect(view).toContain("wd-ch-live-stage");
    expect(view).toContain("fitStageStyle");
    expect(view).toContain("data-scroll-y={scrollY}");
    expect(view).toContain("data-link-block={b.id}");
    expect(view).toMatch(/wrap\.addEventListener\("wheel"[\s\S]*?\}, \[\]\);/);
    expect(app).toContain('useLinkProvider("chrome"');
    expect(app).toContain("forma:link-place-change");
    expect(app).toContain("focusedRef.current");
    expect(app).toContain("frameRef.current");
    expect(native).toContain("draggingWindow={draggingWin}");
    expect(providerOf("non-existent")).toBeUndefined();
  });

  it("extracts visual media blocks with semantic labels, dedupes nested visuals and returns scroll position", () => {
    const page = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    const photo = new DomEl("img", { src: "photo.jpg", alt: "Casque audio sans fil" }, { left: 60, top: 80, width: 320, height: 240 });
    const figure = new DomEl("figure", {}, { left: 60, top: 360, width: 340, height: 280 });
    figure.append(
      new DomEl("img", { src: "keyboard.jpg", alt: "Clavier mécanique" }, { left: 60, top: 360, width: 340, height: 210 }),
      new DomEl("figcaption", {}, { left: 60, top: 575, width: 340, height: 60 }, "Clavier testé en studio"),
    );
    const chart = new DomEl("figure", {}, { left: 440, top: 80, width: 260, height: 220 });
    chart.append(new DomEl("canvas", {}, { left: 440, top: 80, width: 260, height: 170 }), new DomEl("figcaption", {}, { left: 440, top: 255, width: 260, height: 40 }, "Ventes du trimestre"));
    const card = new DomEl("div", {}, { left: 440, top: 340, width: 280, height: 240 });
    const link = new DomEl("a", { href: "/product" }, { left: 440, top: 340, width: 280, height: 200 });
    link.append(new DomEl("img", { src: "shoe.jpg", alt: "Baskets rouges" }, { left: 440, top: 340, width: 280, height: 200 }));
    card.append(link, new DomEl("h3", {}, { left: 440, top: 550, width: 280, height: 30 }, "Promo baskets"));
    const roleImg = new DomEl("div", { role: "img", "aria-label": "Carte météo" }, { left: 740, top: 80, width: 200, height: 150 });
    const icon = new DomEl("img", { src: "logo.png", alt: "Logo" }, { left: 10, top: 10, width: 32, height: 32 });
    const h1 = new DomEl("h1", {}, { left: 20, top: 20, width: 300, height: 44 }, "Boutique tech");
    page.append(icon, h1, photo, chart, figure, card, roleImg);
    const body = new DomEl("body"); body.append(page);
    const exprs = loadExprs();
    const result = evalPageExpr(exprs.blocks, body, 12.4, 237.6);
    const blocks = result.blocks ?? [];
    expect(exprs.extract).not.toContain("cloneNode");
    expect(result.scrollX).toBe(12); expect(result.scrollY).toBe(238);
    expect(blocks.filter((b) => b.kind === "media").map((b) => b.text).sort()).toEqual(["Baskets rouges", "Carte météo", "Casque audio sans fil", "Clavier mécanique", "Ventes du trimestre"]);
    expect(blocks.some((b) => b.text === "Logo")).toBe(false);
    expect(blocks.some((b) => b.text === "Boutique tech")).toBe(false);
    expect(blocks.find((b) => b.text === "Casque audio sans fil")).toMatchObject({ x: 0.06, y: 0.1, w: 0.32, h: 0.3, kind: "media" });
    expect(evalPageExpr(exprs.extract, null, 0, 238).scrollY).toBe(238);
  });

  it("prefixes live media blocks with [Visuel] without double-prefixing and reads img src stems", () => {
    const root = new DomEl("div");
    root.append(
      new DomEl("span", { "data-link-block": "cb1", "data-link-kind": "media", "data-link-text": "Casque audio" }),
      new DomEl("span", { "data-link-block": "cb2", "data-link-kind": "media", "data-link-text": "[Visuel] Déjà préfixé" }),
      new DomEl("span", { "data-link-block": "cb3", "data-link-kind": "zone", "data-link-text": "Paragraphe normal" }),
    );
    const live = collectBlocks(root as unknown as Element, () => true);
    expect(live.blocks.map((b) => b.text)).toEqual(["[Visuel] Casque audio", "[Visuel] Déjà préfixé", "Paragraphe normal"]);
    const body = new DomEl("body"), main = new DomEl("main", {}, { left: 0, top: 0, width: 1000, height: 800 });
    main.append(new DomEl("img", { src: "https://cdn.example/250px-Tour_Eiffel_nuit.jpg" }, { left: 40, top: 60, width: 240, height: 160 }));
    body.append(main);
    const labels = (evalPageExpr(loadExprs().extract, body).blocks ?? []).filter((b) => b.kind === "media").map((b) => b.text);
    expect(labels).toEqual(["Tour Eiffel nuit"]);
  });

  it("keeps generic Chrome extraction free of per-site overfitting and enforces hygiene caps", () => {
    expect(read("server/chromePageExtract.mjs")).not.toMatch(/youtube\.com|amazon\.|google\.|tiktok\./i);
    const all = [
      "server/chromePageExtract.mjs", "server/chromeBridgeTabs.mjs", "server/realChromeBridge.mjs",
      "src/desktop/useRealChrome.ts", "src/desktop/LiveChromeView.tsx", "src/desktop/WindowsChromeApp.tsx",
      "src/desktop/native/NativeSimApps.tsx", "src/desktop/link/chromePageExtract.test.ts", "src/desktop/link/chromeLinkRead.test.ts",
    ];
    for (const file of all) expect(lineCount(read(file))).toBeLessThanOrEqual(300);
    const anyPattern = new RegExp("(?::\\s*a" + "ny\\b|as\\s+a" + "ny\\b|<a" + "ny>)");
    const tsIgnore = "@ts-ig" + "nore";
    for (const file of all.filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))) {
      const text = read(file);
      expect(text).not.toMatch(anyPattern);
      expect(text).not.toContain(tsIgnore);
    }
  });

  it("keeps terminal 40px auto-scroll and linked repère UI hygiene locks", () => {
    expect(read("src/desktop/terminal/DesktopTerminal.tsx")).toContain("AUTO_SCROLL_EPS = 40");
    const perch = read("src/desktop/link/linkPerch.ts"), overlay = read("src/desktop/link/ReperesOverlay.tsx");
    const card = read("src/desktop/link/RepereCard.tsx"), css = read("src/styles/reperes.css");
    expect(perch).toContain("Math.max(84, baseY + 84)");
    expect(overlay).toContain("onClose={dismiss}");
    expect(card).toContain("rp-close");
    expect(css).not.toMatch(/focus[^{]*\{[^}]*var\(--signal\)/);
    expect(css).toContain(".rp-dock input:focus");
  });
});
