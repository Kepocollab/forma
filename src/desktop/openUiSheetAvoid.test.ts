import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pickCodeSheetSide } from "./OpenUiCodeSheet";
import { readActiveToastRects, resolveCompanionCenter, spotHitsAvoidRect } from "./companionOrigin";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeEl(left: number, top: number, right: number, bottom: number) {
  return {
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
  };
}

describe("pickCodeSheetSide", () => {
  it("flips to left when a ShoppingList occupies bottom-right at 1280x800", () => {
    const shoppingList = { left: 860, top: 380, right: 1230, bottom: 720 };
    expect(pickCodeSheetSide(1280, 800, [shoppingList], false)).toBe("left");
  });

  it("stays right when bottom-right is clear or only top-left is occupied", () => {
    expect(pickCodeSheetSide(1280, 800, [], false)).toBe("right");
    const topLeftCard = { left: 120, top: 80, right: 480, bottom: 320 };
    expect(pickCodeSheetSide(1280, 800, [topLeftCard], false)).toBe("right");
  });

  it("stays right on narrow mobile viewports (< 640px)", () => {
    const fullBottom = { left: 12, top: 420, right: 408, bottom: 760 };
    expect(pickCodeSheetSide(420, 844, [fullBottom], false)).toBe("right");
    expect(pickCodeSheetSide(639, 800, [fullBottom], true)).toBe("right");
  });

  it("respects native left margin and bottom offset when comparing overlaps", () => {
    const rightWidget = { left: 880, top: 500, right: 980, bottom: 760 };
    const leftEdgeWidget = { left: 20, top: 500, right: 120, bottom: 760 };
    // Native: leftMargin=20 yields equal overlap (100px each) -> stays right; web: leftMargin=112 leaves 8px -> flips left.
    expect(pickCodeSheetSide(1000, 800, [rightWidget, leftEdgeWidget], true)).toBe("right");
    expect(pickCodeSheetSide(1000, 800, [rightWidget, leftEdgeWidget], false)).toBe("left");
    // Symmetric overlap on web keeps default right.
    const symLeft = { left: 112, top: 500, right: 312, bottom: 700 };
    const symRight = { left: 844, top: 500, right: 1044, bottom: 700 };
    expect(pickCodeSheetSide(1280, 800, [symLeft, symRight], false)).toBe("right");
  });

  it("keeps right when left overlap is greater than or equal to right overlap", () => {
    const bigLeft = { left: 120, top: 420, right: 500, bottom: 720 };
    const tinyRight = { left: 1220, top: 690, right: 1260, bottom: 730 };
    expect(pickCodeSheetSide(1280, 800, [bigLeft, tinyRight], false)).toBe("right");
  });
});

describe("companionOrigin avoids open OpenUiCodeSheet", () => {
  it("reads active .oui-sheet rects and nudges Trait clear of it", () => {
    const sheetEl = makeEl(844, 414, 1260, 734);
    let lastSelector = "";
    vi.stubGlobal("getComputedStyle", () => ({ display: "flex", visibility: "visible" }));
    vi.stubGlobal("document", {
      querySelectorAll: (sel: string) => {
        lastSelector = sel;
        return sel.includes(".oui-sheet:not([data-closing=\"true\"])") ? [sheetEl] : [];
      },
    });

    const rects = readActiveToastRects();
    expect(lastSelector).toContain('.forma-toast:not([data-closing="true"])');
    expect(lastSelector).toContain('.oui-sheet:not([data-closing="true"])');
    expect(rects).toEqual([{ left: 844, top: 414, right: 1260, bottom: 734 }]);

    const margins = { top: 47, side: 47, bottom: 47, radius: 30 };
    const spot = resolveCompanionCenter({ x: 1180, y: 690 }, { w: 1280, h: 800 }, null, false, margins);
    expect(spotHitsAvoidRect(spot, rects[0] ?? null, 30, 12)).toBe(false);
  });

  it("ignores closing .oui-sheet via selector contract", () => {
    const matched: string[] = [];
    vi.stubGlobal("getComputedStyle", () => ({ display: "flex", visibility: "visible" }));
    vi.stubGlobal("document", {
      querySelectorAll: (sel: string) => {
        matched.push(sel);
        return [];
      },
    });
    expect(readActiveToastRects()).toEqual([]);
    expect(matched[0]).toBe('.forma-toast:not([data-closing="true"]), .oui-sheet:not([data-closing="true"])');
  });
});

describe("openuiCodeSheet.css side and mobile clearance", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles/openuiCodeSheet.css"), "utf8");

  it("defines left-side positioning for web and native shells", () => {
    expect(css).toMatch(/\.oui-sheet\[data-side="left"\]\s*\{[^}]*left:\s*112px;[^}]*right:\s*auto;[^}]*transform-origin:\s*0%\s*100%;/);
    expect(css).toMatch(/html\[data-shell="native"\]\s+\.oui-sheet\[data-side="left"\]\s*\{[^}]*left:\s*20px;[^}]*right:\s*auto;/);
  });

  it("top-anchors mobile sheet clear of Trait resting perch", () => {
    const mobileBlock = css.match(/@media\s*\(max-width:\s*639px\)\s*\{([\s\S]*?)\n\}/);
    expect(mobileBlock).not.toBeNull();
    expect(mobileBlock?.[1]).toContain("top: max(12px, env(safe-area-inset-top))");
    expect(mobileBlock?.[1]).toContain("bottom: auto");
    expect(mobileBlock?.[1]).toContain("max-height: 32dvh");
  });
});
