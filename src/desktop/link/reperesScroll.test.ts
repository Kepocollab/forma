import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matchLiveBlock, placeKey } from "./reperesScroll";
import { placeKey as placeKeyFromHook } from "./useReperes";
import { matchLiveBlock as matchFromSync } from "./useRepereSync";

const src = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
const lineCount = (text: string): number => text.trimEnd().split("\n").length;

function block(id: string, text: string): Element {
  return {
    getAttribute: (name: string) => (name === "data-link-text" ? text : name === "data-link-block" ? id : null),
  } as unknown as Element;
}

describe("placeKey: stable page and folder identity across scroll", () => {
  it("is empty for blank input and keeps local folder paths as-is", () => {
    expect(placeKey("")).toBe("");
    expect(placeKey("   ")).toBe("");
    expect(placeKey("  C:\\Projects\\Docs  ")).toBe("C:\\Projects\\Docs");
    expect(placeKey("C:/Projects/Docs")).toBe("C:/Projects/Docs");
    expect(placeKey("/workspace/My Folder/")).toBe("/workspace/My Folder/");
    expect(placeKey("~/Docs")).toBe("~/Docs");
    expect(placeKey("Ce PC / Documents")).toBe("Ce PC / Documents");
  });

  it("ignores #hashes and transient media/tracking params while keeping meaningful ones", () => {
    const withNoise = placeKey("https://www.youtube.com/watch?v=abc&t=42s&si=track&pp=share#comments");
    expect(withNoise).toBe("www.youtube.com/watch?v=abc");
    expect(placeKey("www.youtube.com/watch?v=abc&t=42s#frag")).toBe(withNoise);
    expect(placeKey("www.youtube.com/watch?feature=share&v=abc")).toBe(withNoise);
    expect(placeKey("example.com/article?id=7&utm_source=x&utm_medium=y&utm_campaign=z&fbclid=f&gclid=g")).toBe("example.com/article?id=7");
    expect(placeKey("example.com/search?b=2&a=1")).toBe("example.com/search?a=1&b=2");
    expect(placeKey("example.com/search?b=2&a=1")).toBe(placeKey("example.com/search?a=1&b=2&utm_source=newsletter"));
  });

  it("normalizes host casing and trailing slashes, keeping the root slash", () => {
    expect(placeKey("HTTPS://Example.COM/Path/")).toBe("example.com/Path");
    expect(placeKey("https://EXAMPLE.com/")).toBe("example.com/");
    expect(placeKey("example.com")).toBe("example.com/");
  });

  it("distinguishes genuine navigations (video, path, host, Explorer folder)", () => {
    expect(placeKey("youtube.com/watch?v=abc&t=1")).not.toBe(placeKey("youtube.com/watch?v=xyz&t=1"));
    expect(placeKey("youtube.com/watch?v=abc")).not.toBe(placeKey("youtube.com/shorts?v=abc"));
    expect(placeKey("a.example.com/page")).not.toBe(placeKey("b.example.com/page"));
    expect(placeKey("C:\\Projects\\A")).not.toBe(placeKey("C:\\Projects\\B"));
    expect(placeKey("/workspace/Documents")).not.toBe(placeKey("/workspace/Desktop"));
  });

  it("is re-exported from useReperes without loading issues", () => {
    expect(placeKeyFromHook).toBe(placeKey);
  });
});

describe("matchLiveBlock: re-finding a live Chrome block after scroll renumbering", () => {
  it("matches exact normalized data-link-text even after cbN ids change", () => {
    const first = block("cb1", "Second paragraph of the article");
    const second = block("cb2", "Another block");
    expect(matchLiveBlock([first, second], "  Second   paragraph of the article ")).toBe(first);
    const short = block("cb1", "Prix");
    expect(matchLiveBlock([short], " prix ")).toBe(short);
  });

  it("tolerates minor text drift or truncation once the text is at least 12 chars", () => {
    const long = block("cb1", "Total amount: 1 234 € including delivery");
    expect(matchLiveBlock([long], "Total amount: 1 234 €")).toBe(long);
    const article = block("cb2", "A long paragraph about pricing and shipping details");
    expect(matchLiveBlock([block("cb1", "Header"), article], "A long paragraph about pricing…")).toBe(article);
    const shortRaw = block("cb1", "Total: 1 234 €");
    expect(matchLiveBlock([shortRaw], "Total: 1 234 € — livraison incluse")).toBe(shortRaw);
  });

  it("does not fuzzy-match tiny text and returns null when scrolled out of the viewport", () => {
    expect(matchLiveBlock([block("cb1", "Hello world")], "Hello")).toBeNull();
    expect(matchLiveBlock([block("cb1", "Pricing")], "Pric")).toBeNull();
    expect(matchLiveBlock([block("cb1", "Top of page"), block("cb2", "Footer")], "Target block that scrolled away")).toBeNull();
    expect(matchLiveBlock([block("cb1", "Any long enough block text")], undefined)).toBeNull();
    expect(matchLiveBlock([block("cb1", "Any long enough block text")], "")).toBeNull();
    expect(matchLiveBlock([], "Any long enough block text")).toBeNull();
  });

  it("is re-exported from useRepereSync", () => {
    expect(matchFromSync).toBe(matchLiveBlock);
  });
});

describe("repères scroll, thinking card removal and dismiss locks", () => {
  const overlay = src("src/desktop/link/ReperesOverlay.tsx");
  const card = src("src/desktop/link/RepereCard.tsx");
  const css = src("src/styles/reperes.css");
  const hook = src("src/desktop/link/useReperes.ts");
  const sync = src("src/desktop/link/useRepereSync.ts");

  it("removes the redundant ThinkingCard box from overlay, card and styles", () => {
    expect(overlay).not.toContain("ThinkingCard");
    expect(overlay).not.toContain("rp-think");
    expect(overlay).not.toContain("Réflexion");
    expect(overlay).not.toContain("Je regarde");
    expect(overlay).toContain("const fresh = state.marks.filter((m) => !m.stale);");
    expect(overlay).toMatch(/const card = hasAnswer && fresh\.length > 0/);
    expect(card).not.toContain("ThinkingCard");
    expect(card).not.toContain("rp-think");
    expect(card).not.toContain("Je regarde");
    expect(card).not.toContain("looking");
    expect(css).not.toContain(".rp-think");
    expect(css).not.toContain("rp-dot");
  });

  it("keeps the dock × visible whenever there is an answer and labels both closes for tests", () => {
    expect(overlay).toContain("const hasAnswer = state.status !== \"idle\";");
    expect(overlay).toMatch(/hasAnswer\s*\?\s*<button[^>]*data-testid="repere-dock-close"/);
    expect(overlay).toContain("onClose={dismiss}");
    expect(overlay).toMatch(/data-testid="repere-dock-close" onClick=\{dismiss\}/);
    expect(card).toContain('data-testid="repere-close"');
    expect(card).toContain("rp-close");
    expect(css).toContain(".rp-close");
    expect(css).toContain(".rp-ib-close");
    expect(css).not.toMatch(/focus[^{]*\{[^}]*var\(--signal\)/);
  });

  it("plays a smooth 200ms GPU exit animation before clearing on dismiss", () => {
    expect(overlay).toContain("const [dismissing, setDismissing] = useState(false);");
    expect(overlay).toContain("prefers-reduced-motion: reduce");
    expect(overlay).toContain("setDismissing(true)");
    expect(overlay).toMatch(/\}, 200\);/);
    expect(overlay).toMatch(/cancelDismiss\(\);\s*\}, \[state\.seq/);
    expect((overlay.match(/data-closing=\{dismissing \? "true" : undefined\}/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(overlay).not.toContain("rp-verdict");
    expect(css).toContain('.rp-card[data-closing="true"]');
    expect(css).toContain('.rp-pin[data-closing="true"]');
    expect(css).toContain('.rp-mark[data-closing="true"]');
    expect(css).toContain('.rp-q[data-closing="true"]');
    expect(css).not.toContain(".rp-verdict");
    expect(css).toContain("rp-card-out 200ms");
    expect(css).toContain("@keyframes rp-card-out");
    expect(css).toMatch(/transform: translate3d\(0, 6px, 0\) scale\(/);
  });

  it("never auto-scans on link, scroll or navigation — scans only on explicit user ask", () => {
    expect(hook).not.toContain("glanceNow");
    expect(hook).not.toContain("scheduleGlance");
    expect(hook).not.toContain("MutationObserver");
    expect(hook).toContain('runQuery(question, snap)');
    const linkLayer = src("src/desktop/link/LinkLayer.tsx");
    expect(linkLayer).not.toContain("lk-scan");
  });

  it("uses placeKey for navigation detection and captures anchor text for live Chrome blocks", () => {
    expect(hook).toContain('let place = placeKey(providerOf(windowId)?.place ?? "")');
    expect(hook).toContain('const next = placeKey(providerOf(windowId)?.place ?? "")');
    expect(hook).toContain("anchorText: block.text");
    expect(hook).toContain("anchorRatioX: ratioX");
    expect(hook).toContain("anchorRatioY: ratio");
    expect(hook).toContain("readonly anchorText?: string; readonly anchorRatioX?: number; readonly anchorRatioY?: number;");
  });

  it("re-matches live Chrome blocks on scroll, tracks wheel bias and parks off-screen pins", () => {
    expect(sync).toContain('rootEl.querySelectorAll("[data-link-block]")');
    expect(sync).toContain("matchLiveBlock(liveBlocks, m.anchorText, { used: usedLive, hintX: m.anchorRatioX, hintY: m.anchorRatioY, winRect: W })");
    expect(sync).toContain('let raf = 0, last = 0, stopped = false, scrollBias: "up" | "down" = "up";');
    expect(sync).toContain('rootEl.addEventListener("wheel", onWheel');
    expect(sync).toContain('rootEl.removeEventListener("wheel", onWheel)');
    expect(sync).toContain("W.y - 40 : W.y + W.h + 40");
    expect(sync).toContain('markLayout("line", parked, W, contentHead)');
  });

  it("disambiguates duplicate-label live blocks via claimed set and spatial proximity", () => {
    const mk = (id: string, text: string, left: number, top: number): Element => ({
      getAttribute: (name: string) => (name === "data-link-text" ? text : name === "data-link-block" ? id : null),
      getBoundingClientRect: () => ({ left, top, width: 120, height: 80, right: left + 120, bottom: top + 80 }),
    }) as unknown as Element;
    const a = mk("cb1", "Photo ville", 100, 100);
    const b = mk("cb2", "Photo ville", 300, 100);
    const c = mk("cb3", "Photo ville", 100, 260);
    const winRect = { x: 0, y: 0, w: 500, h: 400 };
    const used = new Set<Element>();
    const m1 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.6, hintY: 0.25, winRect });
    expect(m1).toBe(b);
    used.add(m1!);
    const m2 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.2, hintY: 0.65, winRect });
    expect(m2).toBe(c);
    used.add(m2!);
    const m3 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.2, hintY: 0.25, winRect });
    expect(m3).toBe(a);
  });

  it("draws media visuals with a crisp element frame and tracks live window z-index", () => {
    expect(sync).toContain('kindAttr === "media"');
    expect(sync).toContain('const kindAttr = target.getAttribute("data-link-kind"), field = target.matches(FIELD) || kindAttr === "field" || kindAttr === "media";');
    expect(sync).toContain("const draggingWin = isDraggingWindow(), baseZ = win.z;");
    expect(sync).toContain("if (m.z === v) return;");
    expect(sync).toContain("setZIndex(mk, baseZ + 1); setZIndex(pin, baseZ + 2);");
    expect(sync).toContain("setZIndex(dk, baseZ + 2);");
    expect(sync).toContain("setZIndex(sc, baseZ + 1);");
    expect(sync).toContain("setZIndex(card, baseZ + 2);");
    expect(sync).toContain('window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });');
    expect(sync).toContain('window.removeEventListener("pointerdown", onPointerDown, { capture: true });');
  });

  it("glides live Chrome marks with predictive wheel offset damped at 120 Hz and resets on fresh scrollY", () => {
    expect(sync).toContain('rootEl.querySelector(".wd-ch-live-blocks")');
    expect(sync).toContain("wheelDy = Math.max(-limit, Math.min(limit, wheelDy + e.deltaY));");
    expect(sync).toContain("if (scrollAttr !== null && scrollAttr !== lastScrollY) { lastScrollY = scrollAttr; wheelDy = 0; }");
    expect(sync).toContain('"data-scroll-y"');
    expect(sync).toContain("const rawBox = boxOf(r), box = matched ? { ...rawBox, y: rawBox.y - wheelDy } : rawBox;");
    expect(sync).toContain("1 - Math.exp(-dt * 26)");
    expect(sync).toContain("Math.hypot(dpx, dpy) > 360");
    expect(sync).toContain("if (!isLive || reduced || !layout.pin) smooth.delete(i);");
    expect(sync).toContain("if (settling || draggingWin || moving) schedule();");
  });

  it("keeps hook modules and edited surface files within the 270/300-line hygiene caps", () => {
    expect(lineCount(hook)).toBeLessThanOrEqual(270);
    expect(lineCount(sync)).toBeLessThanOrEqual(270);
    expect(lineCount(src("src/desktop/link/ReperesOverlay.tsx"))).toBeLessThanOrEqual(300);
    expect(lineCount(src("src/desktop/link/RepereCard.tsx"))).toBeLessThanOrEqual(300);
    expect(lineCount(src("src/desktop/link/reperesScroll.ts"))).toBeLessThanOrEqual(300);
    expect(lineCount(css)).toBeLessThanOrEqual(300);
    for (const text of [hook, sync, card, overlay, src("src/desktop/link/reperesScroll.ts")]) {
      expect(text).not.toMatch(/(?::\s*any\b|as\s+any\b|<any>)/);
      expect(text).not.toContain("@ts-ignore");
    }
  });
});
