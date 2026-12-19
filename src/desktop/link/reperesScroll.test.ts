import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { arrowOffset, type MarkLayout } from "./repereGeometry";
import { deoverlapPins, normalizeWheelDeltaY, smoothAlpha, traitBoxFromRect } from "./repereSyncMath";
import { matchLiveBlock, matchLiveBlocksBatch, placeKey } from "./reperesScroll";
import { placeKey as placeKeyFromHook } from "./useReperes";
import { matchLiveBlock as matchFromSync } from "./useRepereSync";

const src = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
const lineCount = (text: string): number => text.trimEnd().split("\n").length;

function block(id: string, text: string, opts?: { kind?: string; left?: number; top?: number }): Element {
  const left = opts?.left ?? 0, top = opts?.top ?? 0;
  return {
    getAttribute: (name: string) =>
      name === "data-link-text" ? text : name === "data-link-block" ? id : name === "data-link-kind" ? (opts?.kind ?? null) : null,
    getBoundingClientRect: () => ({ left, top, width: 120, height: 80, right: left + 120, bottom: top + 80 }),
  } as unknown as Element;
}

describe("placeKey: stable page and folder identity across scroll", () => {
  it("keeps empty input, local paths, Explorer breadcrumbs (with /, ., #) intact", () => {
    expect(placeKey("")).toBe("");
    expect(placeKey("   ")).toBe("");
    expect(placeKey("  C:\\Projects\\Docs  ")).toBe("C:\\Projects\\Docs");
    expect(placeKey("C:/Projects/Docs")).toBe("C:/Projects/Docs");
    expect(placeKey("/workspace/My Folder/")).toBe("/workspace/My Folder/");
    expect(placeKey("~/Docs")).toBe("~/Docs");
    expect(placeKey("Ce PC / Documents")).toBe("Ce PC / Documents");
    expect(placeKey("Docs/Notes")).toBe("Docs/Notes");
    expect(placeKey("App.v2")).toBe("App.v2");
    expect(placeKey("Notes #1")).not.toBe(placeKey("Notes #2"));
    expect(placeKey("Ce PC / Projet #1")).not.toBe(placeKey("Ce PC / Projet #2"));
  });

  it("ignores #fragments and tracking params while keeping meaningful params and SPA hash routes", () => {
    const withNoise = placeKey("https://www.youtube.com/watch?v=abc&t=42s&si=track&pp=share#comments");
    expect(withNoise).toBe("www.youtube.com/watch?v=abc");
    expect(placeKey("www.youtube.com/watch?v=abc&t=42s#frag")).toBe(withNoise);
    expect(placeKey("www.youtube.com/watch?feature=share&v=abc")).toBe(withNoise);
    expect(placeKey("example.com/article?id=7&utm_source=x&fbclid=f&gclid=g&igshid=i&ref=r&_gl=1")).toBe("example.com/article?id=7");
    expect(placeKey("example.com/search?b=2&a=1")).toBe(placeKey("example.com/search?a=1&b=2&utm_source=newsletter"));
    expect(placeKey("example.com/page?t=billing")).not.toBe(placeKey("example.com/page?t=security"));
    expect(placeKey("https://app.example.com/#/inbox")).not.toBe(placeKey("https://app.example.com/#/settings"));
    expect(placeKey("https://app.example.com/?utm_source=x#/inbox")).toBe("app.example.com/#/inbox");
  });

  it("normalizes web hosts/slashes, preserves non-http schemes, and distinguishes navigations", () => {
    expect(placeKey("HTTPS://Example.COM/Path/")).toBe("example.com/Path");
    expect(placeKey("https://EXAMPLE.com/")).toBe("example.com/");
    expect(placeKey("example.com")).toBe("example.com/");
    expect(placeKey("chrome://settings")).not.toBe(placeKey("https://settings/"));
    expect(placeKey("file:///a/b.html")).not.toBe(placeKey("/a/b.html"));
    expect(placeKey("youtube.com/watch?v=abc&t=1")).not.toBe(placeKey("youtube.com/watch?v=xyz&t=1"));
    expect(placeKey("youtube.com/watch?v=abc")).not.toBe(placeKey("youtube.com/shorts?v=abc"));
    expect(placeKey("a.example.com/page")).not.toBe(placeKey("b.example.com/page"));
    expect(placeKeyFromHook).toBe(placeKey);
  });
});

describe("matchLiveBlock & matchLiveBlocksBatch: live Chrome re-matching", () => {
  it("matches exact/fuzzy normalized text and strips [Visuel] prefix for media blocks", () => {
    const first = block("cb1", "Second paragraph of the article");
    expect(matchLiveBlock([first, block("cb2", "Another block")], "  Second   paragraph of the article ")).toBe(first);
    const short = block("cb1", "Prix");
    expect(matchLiveBlock([short], " prix ")).toBe(short);
    const long = block("cb1", "Total amount: 1 234 € including delivery");
    expect(matchLiveBlock([long], "Total amount: 1 234 €")).toBe(long);
    const article = block("cb2", "A long paragraph about pricing and shipping details");
    expect(matchLiveBlock([block("cb1", "Header"), article], "A long paragraph about pricing…")).toBe(article);
    const shortRaw = block("cb1", "Total: 1 234 €");
    expect(matchLiveBlock([shortRaw], "Total: 1 234 € — livraison incluse")).toBe(shortRaw);
    const mediaShort = block("cb3", "Photo", { kind: "media" });
    const textSame = block("cb4", "Photo", { kind: "line" });
    expect(matchLiveBlock([textSame, mediaShort], "[Visuel] Photo")).toBe(mediaShort);
    expect(matchLiveBlock([textSame], "[Visuel] Photo")).toBeNull();
    const mediaLong = block("cb5", "Photo ville", { kind: "media" });
    expect(matchLiveBlock([block("cb6", "Photo ville", { kind: "zone" }), mediaLong], "[Visuel] Photo ville")).toBe(mediaLong);
  });

  it("rejects tiny text, never reuses claimed duplicates, and avoids greedy stealing", () => {
    expect(matchLiveBlock([block("cb1", "Hello world")], "Hello")).toBeNull();
    expect(matchLiveBlock([block("cb1", "Pricing")], "Pric")).toBeNull();
    expect(matchLiveBlock([], "Any long enough block text")).toBeNull();
    expect(matchLiveBlock([block("cb1", "Text")], undefined)).toBeNull();
    expect(matchFromSync).toBe(matchLiveBlock);

    const a = block("cb1", "Photo ville", { left: 100, top: 100 });
    const b = block("cb2", "Photo ville", { left: 300, top: 100 });
    const c = block("cb3", "Photo ville", { left: 100, top: 260 });
    const winRect = { x: 0, y: 0, w: 500, h: 400 };
    const used = new Set<Element>();
    const m1 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.6, hintY: 0.25, winRect });
    expect(m1).toBe(b); used.add(m1!);
    const m2 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.2, hintY: 0.65, winRect });
    expect(m2).toBe(c); used.add(m2!);
    const m3 = matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.2, hintY: 0.25, winRect });
    expect(m3).toBe(a); used.add(m3!);
    expect(matchLiveBlock([a, b, c], "Photo ville", { used, hintX: 0.2, hintY: 0.25, winRect })).toBeNull();

    // Mark 1 sits directly on surviving duplicate `b`, while mark 0's duplicate scrolled off.
    const batch = matchLiveBlocksBatch(
      [b],
      [
        { anchorText: "Photo ville", hintX: 0.1, hintY: 0.9 },
        { anchorText: "Photo ville", hintX: 0.6, hintY: 0.25 },
      ],
      winRect,
    );
    expect(batch[0]).toBeNull();
    expect(batch[1]).toBe(b);

    // Fresh mark beats stale mark for the same block.
    const staleBatch = matchLiveBlocksBatch(
      [b],
      [
        { anchorText: "Photo ville", hintX: 0.6, hintY: 0.25, stale: true },
        { anchorText: "Photo ville", hintX: 0.6, hintY: 0.25, stale: false },
      ],
      winRect,
    );
    expect(staleBatch[0]).toBeNull();
    expect(staleBatch[1]).toBe(b);
  });
});

describe("repereSyncMath: damping, wheel normalization, Trait box, arrow clamp & pin de-overlap", () => {
  it("converts ms dt properly in smoothAlpha instead of saturating to 1.0", () => {
    const at60 = smoothAlpha(16.7, 26);
    const at120 = smoothAlpha(8.3, 26);
    expect(at60).toBeGreaterThan(0.3);
    expect(at60).toBeLessThan(0.4);
    expect(at120).toBeGreaterThan(0.15);
    expect(at120).toBeLessThan(0.25);
    expect(smoothAlpha(0, 26)).toBe(0);
  });

  it("normalizes wheel deltas across pixel/line/page modes and ignores zero/NaN", () => {
    expect(normalizeWheelDeltaY(40, 0, 700)).toBe(40);
    expect(normalizeWheelDeltaY(3, 1, 700)).toBe(96);
    expect(normalizeWheelDeltaY(-1, 2, 600)).toBe(-600);
    expect(normalizeWheelDeltaY(0, 0, 600)).toBe(0);
    expect(normalizeWheelDeltaY(Number.NaN, 0, 600)).toBe(0);
  });

  it("centers both 0x0 and non-zero Trait rects and guards arrowOffset below 40px", () => {
    expect(traitBoxFromRect(null, 1)).toBeNull();
    expect(traitBoxFromRect({ left: 0, top: 0, width: 0, height: 0 }, 1)).toBeNull();
    expect(traitBoxFromRect({ left: 200, top: 150, width: 0, height: 0 }, 1, 56)).toEqual({ x: 172, y: 122, w: 56, h: 56 });
    expect(traitBoxFromRect({ left: 180, top: 135, width: 40, height: 30 }, 1, 60)).toEqual({ x: 170, y: 120, w: 60, h: 60 });
    expect(traitBoxFromRect({ left: 100, top: 100, width: 0, height: 0 }, 1.45, 56)?.w).toBe(81);

    expect(arrowOffset({ x: 0, y: 100, w: 80, h: 20 }, 90, 0)).toBeNull();
    expect(arrowOffset({ x: 0, y: 100, w: 80, h: 20 }, 90, 20)).toBeNull();
    expect(arrowOffset({ x: 0, y: 100, w: 80, h: 20 }, 90, 39)).toBeNull();
    expect(arrowOffset({ x: 0, y: 10, w: 80, h: 20 }, 100, 120)).toBe(18);
    expect(arrowOffset({ x: 0, y: 500, w: 80, h: 20 }, 100, 120)).toBe(94);
  });

  it("de-overlaps >4 row pins, left-edge zone pins, and narrow edge-up pins with zero collisions", () => {
    const assertDisjoint = (pins: readonly ({ x: number; y: number } | null)[], minDist = 26) => {
      const live = pins.filter((p): p is { x: number; y: number } => p !== null);
      for (let i = 0; i < live.length; i++) {
        for (let j = i + 1; j < live.length; j++) {
          const hit = Math.abs(live[i]!.x - live[j]!.x) < minDist && Math.abs(live[i]!.y - live[j]!.y) < minDist;
          expect(hit).toBe(false);
        }
      }
    };

    const row: MarkLayout[] = Array.from({ length: 8 }, () => ({ kind: "el", mark: null, pin: { x: 200, y: 120 }, edge: null }));
    assertDisjoint(deoverlapPins(row, { x: 0, y: 0, w: 600, h: 400 }, 42));

    const zones: MarkLayout[] = Array.from({ length: 6 }, () => ({ kind: "zone", mark: null, pin: { x: 4, y: 100 }, edge: null }));
    assertDisjoint(deoverlapPins(zones, { x: 0, y: 0, w: 320, h: 400 }, 42));

    const edges: MarkLayout[] = Array.from({ length: 8 }, () => ({ kind: "line", mark: null, pin: { x: 104, y: 44 }, edge: "up" }));
    const placedEdges = deoverlapPins(edges, { x: 0, y: 0, w: 160, h: 300 }, 42);
    assertDisjoint(placedEdges);
    for (const p of placedEdges) {
      expect(p).not.toBeNull();
      expect(p!.x).toBeGreaterThanOrEqual(6);
      expect(p!.y).toBeGreaterThanOrEqual(50);
    }
  });
});

describe("repères scroll, dismiss locks and hygiene caps", () => {
  const overlay = src("src/desktop/link/ReperesOverlay.tsx");
  const card = src("src/desktop/link/RepereCard.tsx");
  const css = src("src/styles/reperes.css");
  const hook = src("src/desktop/link/useReperes.ts");
  const sync = src("src/desktop/link/useRepereSync.ts");
  const scroll = src("src/desktop/link/reperesScroll.ts");
  const math = src("src/desktop/link/repereSyncMath.ts");

  it("keeps ThinkingCard removed, dock close visible, and smooth 200ms GPU exit intact", () => {
    expect(overlay).not.toContain("ThinkingCard");
    expect(overlay).toContain("const fresh = state.marks.filter((m) => !m.stale);");
    expect(overlay).toMatch(/const cardOpen = hasAnswer && fresh\.length > 0/);
    expect(overlay).toContain("usePanelPresence(cardVisible, 230)");
    expect(overlay).toMatch(/className="rp-card"[^>]*data-closing=\{cardClosing \? "true" : undefined\}/);
    expect(overlay).toMatch(/<button[^>]*data-testid="repere-dock-close"\s+onClick=\{hasAnswer \? dismiss : \(\) => setDockOpen\(false\)\}/);
    expect(overlay).toMatch(/className="rp-mark"[^>]*data-closing=\{dismissing \? "true" : undefined\}/);
    expect(overlay).toMatch(/className="rp-pin"[^>]*data-closing=\{dismissing \? "true" : undefined\}/);
    expect(overlay).toMatch(/className="rp-q"[^>]*data-closing=\{dismissing \? "true" : undefined\}/);
    expect((overlay.match(/data-closing=\{dismissing \? "true" : undefined\}/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(overlay).not.toContain("rp-verdict");
    expect(css).toContain('@keyframes rp-card-out');
    expect(css).not.toContain(".rp-think");
    expect(css).not.toContain(".rp-verdict");
    expect(css).not.toMatch(/focus[^{]*\{[^}]*var\(--signal\)/);
    expect(hook).not.toContain("glanceNow");
    expect(hook).toContain('let place = placeKey(providerOf(windowId)?.place ?? "")');
  });

  it("wires idle wheel reset, smoothAlpha, deoverlapPins, arrowOffset, .ft-body/.ft-win and dynamic observers", () => {
    expect(sync).toContain("WHEEL_IDLE_RESET_MS");
    expect(sync).toContain("normalizeWheelDeltaY");
    expect(sync).toContain("e.ctrlKey");
    expect(sync).toContain(".wd-ch-live-wrap");
    expect(sync).toContain("smoothAlpha(dt, 26)");
    expect(sync).toContain("deoverlapPins(layouts, W, contentHead)");
    expect(sync).toContain("arrowOffset(anchor, at.y, cardH)");
    expect(sync).toContain("readVisibleTraitBox(zoom)");
    expect(sync).toContain(".ft-body");
    expect(sync).toContain(".ft-win[data-dragging=\"true\"]");
    expect(sync).toContain("matchLiveBlocksBatch");
    expect(sync).toContain("inPortal ? 140 : win.z + 1");
    expect(sync).toContain("syncObservers(");
    expect(sync).not.toContain("Math.exp(-dt * 26)");
  });

  it("keeps all edited/new modules within hygiene line caps and free of any/@ts-ignore", () => {
    expect(lineCount(hook)).toBeLessThanOrEqual(270);
    expect(lineCount(sync)).toBeLessThanOrEqual(270);
    expect(lineCount(scroll)).toBeLessThanOrEqual(300);
    expect(lineCount(math)).toBeLessThanOrEqual(300);
    expect(lineCount(overlay)).toBeLessThanOrEqual(300);
    expect(lineCount(card)).toBeLessThanOrEqual(300);
    expect(lineCount(css)).toBeLessThanOrEqual(300);
    for (const text of [hook, sync, card, overlay, scroll, math]) {
      expect(text).not.toMatch(/(?::\s*any\b|as\s+any\b|<any>)/);
      expect(text).not.toContain("@ts-ignore");
    }
  });
});
