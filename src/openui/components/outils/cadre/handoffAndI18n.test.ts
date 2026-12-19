import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { applyTraitAccessoryAction, resetTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { readZoom, readZoomStep, ZOOM_STEPS } from "@/components/companion/trait/avatarZoom";
import { clampSpotToViewport, resolveCompanionCenter } from "@/desktop/companionOrigin";
import { classifyDesktopPrompt } from "@/desktop/companionSpeech";
import { MarkCard } from "@/desktop/link/RepereCard";
import { OpenUiCodeSheet } from "@/desktop/OpenUiCodeSheet";
import { buildOutilMenuItems, OutilContextMenu } from "./OutilContextMenu";
import {
  applyDrawSize, computeActorSafeMargins, computeOutsideCardSpot, hydrateActorOutfit,
  isNotebookDrawingActive, readCompanionBox, readCompanionSpot, setDrawingActorLock, type CompanionSpot,
} from "./traitHandoff";
import { computeSafeTraitPerch } from "./traitDrawEngine";

afterEach(() => {
  resetTraitOutfit();
});

describe("Trait handoff continuity, Chef margins & outside-card perch", () => {
  it("reserves full top & side headroom for Chef toque + whisk at 1.45x zoom (0px clipping)", () => {
    const bare = computeActorSafeMargins(43.5);
    applyTraitAccessoryAction({ kind: "equip", items: ["hat-chef", "tool-whisk"], selfChosen: false, clearOthers: true });
    const chef = computeActorSafeMargins(43.5);
    // Chef toque reaches ~1.88 * R (~82px) above center at 1.45x zoom; top margin must exceed that cleanly.
    expect(chef.top).toBeGreaterThanOrEqual(96);
    expect(chef.top).toBeGreaterThan(bare.top);
    expect(chef.side).toBeGreaterThanOrEqual(88);
    expect(chef.side).toBeGreaterThan(bare.side);
  });

  it("nudges Trait cleanly OUTSIDE a newly drawn Monid/Recipe card when home overlaps, and keeps clear spots intact", () => {
    const vp = { width: 1440, height: 900 };
    const card = { left: 500, top: 220, right: 940, bottom: 560 };
    const overlapping: CompanionSpot = {
      x: 640, y: 310, zoom: 1.45, size: 60, rot: 0,
      face: { eyes: "neutral", mouth: "smile", brows: "none" },
    };
    const safe = computeOutsideCardSpot(card, overlapping, vp, false);
    expect(safe.moved).toBe(true);
    const radius = (overlapping.size * overlapping.zoom) / 2;
    const clearLeft = safe.x <= card.left - radius;
    const clearRight = safe.x >= card.right + radius;
    expect(clearLeft || clearRight).toBe(true);

    const alreadyClear: CompanionSpot = { ...overlapping, x: 260, y: 292 };
    const unchanged = computeOutsideCardSpot(card, alreadyClear, vp, false);
    expect(unchanged.moved).toBe(false);
    expect(unchanged.x).toBe(260);
    expect(unchanged.y).toBe(292);
  });

  it("parks fallback computeSafeTraitPerch cleanly above the card top edge instead of on the title", () => {
    const perch = computeSafeTraitPerch({ left: 480, top: 200, right: 960, width: 480 }, { width: 1440, height: 900 });
    expect(perch.y).toBeLessThan(200);
  });

  it("reserves headroom for hat-wizard and side clearance for wand-magic at 1.45x zoom", () => {
    applyTraitAccessoryAction({ kind: "equip", items: ["hat-wizard", "wand-magic"], selfChosen: false, clearOthers: true });
    const m = computeActorSafeMargins(43.5);
    expect(m.top).toBeGreaterThanOrEqual(96);
    expect(m.side).toBeGreaterThanOrEqual(96);
  });

  it("returns exact perch coordinates (0px jump) when linked=true even near the top edge", () => {
    const vp = { width: 1440, height: 900 };
    const card = { left: 200, top: 80, right: 700, bottom: 520 };
    const perched: CompanionSpot = {
      x: 520, y: 44, zoom: 1.45, size: 60, rot: 0,
      face: { eyes: "neutral", mouth: "smile", brows: "none" },
    };
    const res = computeOutsideCardSpot(card, perched, vp, true);
    expect(res).toEqual({ x: 520, y: 44, moved: false });
  });

  it("uses below-card fallback when left/right/top are blocked", () => {
    const vp = { width: 420, height: 844 };
    const card = { left: 10, top: 20, right: 410, bottom: 420 };
    const spot: CompanionSpot = {
      x: 210, y: 200, zoom: 1, size: 52, rot: 0,
      face: { eyes: "neutral", mouth: "smile", brows: "none" },
    };
    const res = computeOutsideCardSpot(card, spot, vp, false);
    expect(res.moved).toBe(true);
    expect(res.y).toBeGreaterThan(card.bottom);
  });

  it("reads exact center/zoom/rot across ZOOM_STEPS 0.7..1.45, sets --draw-size, and hydrates outfits", () => {
    const prevDoc = globalThis.document;
    const prevGcs = globalThis.getComputedStyle;
    const vars: Record<string, string> = {};
    const slots = {
      eyes: { innerHTML: "" },
      head: { innerHTML: "" },
      hand: { innerHTML: "" },
    };
    const stage = {
      dataset: { eyes: "happy", mouth: "grin", brows: "focus" } as Record<string, string>,
      querySelector: (sel: string) => {
        if (sel === ".trait-slot-eyes") return slots.eyes;
        if (sel === ".trait-slot-head") return slots.head;
        if (sel === ".trait-slot-hand") return slots.hand;
        return null;
      },
    };
    const body = { getBoundingClientRect: () => ({ left: 400, top: 300, width: 0, height: 0 }) };
    const rootLayer = {};
    const orb = {
      getBoundingClientRect: () => ({ left: 370, top: 270, width: 60, height: 60 }),
      querySelector: (sel: string) => (sel === ".trait-body" ? body : sel === ".trait-root-layer" ? rootLayer : sel === ".trait-stage" ? stage : null),
    };
    let tf = "matrix(1, 0, 0, 1, 0, 0)";
    try {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
          documentElement: { dataset: {} as Record<string, string> },
          querySelector: (sel: string) => (sel === '[data-testid="desktop-companion-orb"]' ? orb : null),
        },
      });
      Object.defineProperty(globalThis, "getComputedStyle", {
        configurable: true,
        value: () => ({ transform: tf }),
      });

      for (const z of ZOOM_STEPS) {
        tf = `matrix(${z}, 0, 0, ${z}, 3.5, -5.5)`;
        const spot = readCompanionSpot();
        expect(spot).not.toBeNull();
        expect(spot!.x).toBeCloseTo(403.5, 4);
        expect(spot!.y).toBeCloseTo(294.5, 4);
        expect(spot!.zoom).toBeCloseTo(z, 4);
        expect(spot!.size).toBe(60);
        expect(spot!.face).toEqual({ eyes: "happy", mouth: "grin", brows: "focus" });

        const box = readCompanionBox();
        expect(box?.w).toBeCloseTo(60 * z, 4);
        expect(box?.x).toBeCloseTo(spot!.x - (60 * z) / 2, 4);

        applyDrawSize({ style: { setProperty: (k: string, v: string) => { vars[k] = v; } } } as unknown as HTMLElement, spot);
        expect(vars["--draw-size"]).toBe(`${(60 * z).toFixed(2)}px`);
        expect(vars["--draw-zoom"]).toBe(String(z));
      }

      // matrix3d with rotation
      tf = "matrix3d(0, 1.2, 0, 0, -1.2, 0, 0, 0, 0, 0, 1, 0, 2, -4, 0, 1)";
      const m3 = readCompanionSpot();
      expect(m3?.zoom).toBeCloseTo(1.2, 4);
      expect(m3?.rot).toBeCloseTo(90, 3);
      expect(m3?.x).toBeCloseTo(402, 4);
      expect(m3?.y).toBeCloseTo(296, 4);

      applyTraitAccessoryAction({ kind: "equip", items: ["glasses-round", "hat-chef", "tool-whisk"], selfChosen: false, clearOthers: true });
      const fakeRoot = { querySelector: (sel: string) => (sel === ".trait-stage" ? stage : null) } as unknown as HTMLElement;
      hydrateActorOutfit(fakeRoot);
      expect(slots.eyes.innerHTML).toContain("glasses-round");
      expect(slots.head.innerHTML).toContain("hat-chef");
      expect(slots.hand.innerHTML).toContain("tool-whisk");
      expect(stage.dataset.eyeAcc).toBe("glasses-round");

      resetTraitOutfit();
      hydrateActorOutfit(fakeRoot);
      expect(slots.eyes.innerHTML).toBe("");
      expect(slots.head.innerHTML).toBe("");
      expect(slots.hand.innerHTML).toBe("");
      expect(stage.dataset.eyeAcc).toBeUndefined();

      // Ref-counted drawing lock prevents early reveal when notebook and outil overlap
      setDrawingActorLock("notebook", true);
      expect(isNotebookDrawingActive()).toBe(true);
      expect(globalThis.document.documentElement.dataset.formaNotebookDrawing).toBe("true");
      setDrawingActorLock("outil", true);
      expect(globalThis.document.documentElement.dataset.formaOutilDrawing).toBe("true");
      setDrawingActorLock("outil", false);
      expect(globalThis.document.documentElement.dataset.formaOutilDrawing).toBeUndefined();
      expect(globalThis.document.documentElement.dataset.formaNotebookDrawing).toBe("true");
      setDrawingActorLock("notebook", false);
      expect(isNotebookDrawingActive()).toBe(false);
      expect(globalThis.document.documentElement.dataset.formaNotebookDrawing).toBeUndefined();
    } finally {
      setDrawingActorLock("outil", false);
      setDrawingActorLock("notebook", false);
      Object.defineProperty(globalThis, "document", { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, "getComputedStyle", { configurable: true, value: prevGcs });
    }
  });

  it("clamps off-screen post-resize spots inside viewport and keeps legacy resolveCompanionCenter contract", () => {
    const clamped = clampSpotToViewport({ x: -179, y: 403 }, { w: 420, h: 844 }, { top: 47, side: 47, bottom: 47 });
    expect(clamped).toEqual({ x: 47, y: 403 });
    expect(resolveCompanionCenter({ x: 500, y: 300 }, { w: 1200, h: 800 }, { left: 400, top: 200, right: 600, bottom: 400 }, false)).toEqual({ x: 672, y: 256 });
    const withMargins = resolveCompanionCenter(
      { x: 500, y: 300 }, { w: 1200, h: 800 }, { left: 400, top: 200, right: 600, bottom: 400 }, false,
      { top: 101, side: 99, bottom: 64, radius: 43.5 },
    );
    expect(withMargins.x).toBeGreaterThanOrEqual(600 + 68);
  });
});

describe("100% English parity, Burn The Chat quiet mantra, Repère continuity & OpenUI inspector", () => {
  it("renders 100% English OutilContextMenu items when lang === 'en' with zero French strings", () => {
    const enItems = buildOutilMenuItems({
      scale: 1, hasSelection: true, canPaste: true, canInspectCode: true, canSave: true, canClose: true, lang: "en",
    });
    expect(enItems.map((i) => i.label)).toEqual(["Larger", "Smaller", "Copy", "Paste", "OpenUI Lang", "Save", "Close"]);
    const html = renderToStaticMarkup(
      createElement(OutilContextMenu, {
        open: true, x: 40, y: 50, scale: 1, lang: "en", hasSelection: true, canPaste: true,
        onInspectCode: () => undefined, onSave: () => undefined, onCloseWidget: () => undefined, onClose: () => undefined,
      }),
    );
    expect(html).toContain("Save");
    expect(html).toContain("Close");
    expect(html).toContain("OpenUI Lang");
    expect(html).not.toMatch(/Sauvegarder|Fermer|Agrandir|Rétrécir|Copier|Coller/);
  });

  it("classifies 'Burn the chat.' as a quiet silent intent (zero thinking dots or error bubble after combustion)", () => {
    expect(classifyDesktopPrompt("Burn the chat.", "en")).toEqual({ kind: "greeting", reply: "", silent: true, quiet: true });
    expect(classifyDesktopPrompt("Brûle le chat !", "fr")).toEqual({ kind: "greeting", reply: "", silent: true, quiet: true });
  });

  it("keeps RepereCard header outside the keyed rp-step wrapper for flicker-free stepping", () => {
    const html = renderToStaticMarkup(
      createElement(MarkCard, {
        lang: "en",
        mark: { anchor: "b1", form: "point", tone: "err", title: "Cause", body: "JSON parser ate rawBody", el: null, status: "open" },
        index: 0, count: 3,
        onStep: () => undefined, onAct: () => undefined, onUndo: () => undefined, onClose: () => undefined,
      }),
    );
    expect(html).toContain('<div class="rp-k"');
    expect(html).toContain('<div class="rp-step"');
    expect(html.indexOf("rp-k")).toBeLessThan(html.indexOf("rp-step"));
  });

  it("renders real streaming OpenUI Lang tokens and reactive $notebook state summary", () => {
    const nbState = JSON.stringify({
      paperStyle: "lined", activeIdx: 0,
      pages: [{ id: "p1", title: "Fix webhook", freeText: "", rows: [
        { id: "r1", kind: "task", text: "Keep raw stream", done: true },
        { id: "r2", kind: "task", text: "Verify HMAC", done: true },
        { id: "r3", kind: "task", text: "Add test", done: false },
      ] }],
    });
    const html = renderToStaticMarkup(
      createElement(OpenUiCodeSheet, {
        open: true, streaming: true, lang: "en", onClose: () => undefined,
        code: '$notebook = ""\nnb = NotebookBoard("Fix webhook", "lined", ["[ ] Keep raw stream"], $notebook, "en")\nroot = Surface([nb])',
        state: { $notebook: nbState },
      }),
    );
    expect(html).toContain('data-testid="openui-code-sheet"');
    expect(html).toContain('data-streaming="true"');
    expect(html).toContain("oui-tok-comp");
    expect(html).toContain("NotebookBoard");
    expect(html).toContain("2/3 checked");
  });

  it("locks RecipeCard ruled lines, step circles, text & timer chips to --line-step and defaults Trait zoom to step 2 (1.0x)", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles/outils-maison.css"), "utf8");
    expect(css).toContain(".obj.rp > .rp-card { --line-step: 28px;");
    expect(css).toContain(".rp-cols { display: grid;");
    expect(css).toContain("repeating-linear-gradient(180deg, transparent 0 calc(var(--line-step) - 1px)");
    expect(css).toContain("width: var(--line-step); height: var(--line-step);");
    expect(css).toContain("line-height: var(--line-step);");
    expect(css).toContain(".rp-timer { flex: none; position: relative; isolation: isolate; display: inline-flex; align-items: center; gap: 4px; height: 24px; min-height: 24px; margin: 2px 0;");
    expect(css).toContain("background: var(--chip);");
    expect(readZoomStep()).toBe(2);
    expect(readZoom()).toBe(1);
    expect(ZOOM_STEPS[2]).toBe(1);
  });
});
