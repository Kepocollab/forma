/**
 * 100-prompt adversarial, ambiguous & opposite test suite + full 24-accessory render & store verification.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { classifyDesktopPrompt } from "@/desktop/companionSpeech";
import { TraitCompanion } from "../TraitCompanion";
import { ACCESSORIES, buildAccessoryMarkup } from "./catalog";
import { buildAccessoryReply } from "./accessoryReply";
import { applyTraitAccessoryAction, getTraitOutfit, resetTraitOutfit, subscribeTraitOutfit } from "./traitOutfitStore";
import { HUNDRED_CASES } from "./accessory100Cases";
import type { AccessoryAction } from "./types";

describe("100-prompt Trait accessory routing, self-choice & anti-hallucination suite", () => {
  beforeEach(() => {
    resetTraitOutfit();
  });

  it("contains exactly 100 distinct test prompts", () => {
    expect(HUNDRED_CASES).toHaveLength(100);
    const unique = new Set(HUNDRED_CASES.map((c) => c.prompt.toLowerCase()));
    expect(unique.size).toBe(100);
  });

  it.each(HUNDRED_CASES)("Case #$id ($lang): \"$prompt\" -> $expectKind", (tc) => {
    if (tc.expectAction === "swap") {
      applyTraitAccessoryAction({ kind: "equip", items: ["glasses-round", "hat-fedora", "tool-coffee"], selfChosen: false });
    }
    const before = getTraitOutfit();
    const intent = classifyDesktopPrompt(tc.prompt, tc.lang);

    expect(intent.kind).toBe(tc.expectKind);

    if (intent.kind === "accessory") {
      const action = intent.action;
      if (tc.expectAction) expect(action.kind).toBe(tc.expectAction);
      if (tc.expectItem) {
        expect(action.kind).toBe("equip");
        if (action.kind === "equip") expect(action.items).toContain(tc.expectItem);
      }
      if (tc.expectItemsCount) {
        expect(action.kind).toBe("equip");
        if (action.kind === "equip") expect(action.items).toHaveLength(tc.expectItemsCount);
      }
      if (tc.expectSelfChosen !== undefined && action.kind === "equip") {
        expect(action.selfChosen).toBe(tc.expectSelfChosen);
      }
      if (tc.expectRemoveCats && action.kind === "remove") {
        expect(action.categories).toEqual(tc.expectRemoveCats);
      }
      if (action.kind === "swap") {
        expect(action.item).not.toBe(before[action.category]);
      }
      const reply = buildAccessoryReply(action, tc.lang);
      expect(reply.length).toBeGreaterThan(8);
    }
  });
});

describe("All 24 Trait accessories render & store lifecycle", () => {
  beforeEach(() => {
    resetTraitOutfit();
  });

  it("renders all 3 accessory slots and the amber drawing nib inside <TraitCompanion />", () => {
    const html = renderToStaticMarkup(
      <TraitCompanion base="idle" tether="stay" label="Trait test" testId="trait-acc-test" />,
    );
    expect(html).toContain("trait-slot-eyes");
    expect(html).toContain("trait-slot-head");
    expect(html).toContain("trait-slot-hand");
    expect(html).toContain("draw-nib");
  });

  it("defines 41 crafted accessories (10 eyes, 19 head, 12 hand) with valid animated & static SVG markup", () => {
    expect(ACCESSORIES).toHaveLength(41);
    expect(ACCESSORIES.filter((a) => a.cat === "eyes")).toHaveLength(10);
    expect(ACCESSORIES.filter((a) => a.cat === "head")).toHaveLength(19);
    expect(ACCESSORIES.filter((a) => a.cat === "hand")).toHaveLength(12);
    for (const acc of ACCESSORIES) {
      expect(acc.strokes.length).toBeGreaterThan(0);
      const staticSvg = buildAccessoryMarkup(acc, false);
      const animSvg = buildAccessoryMarkup(acc, true);
      expect(staticSvg).toContain(`data-acc-id="${acc.id}"`);
      expect(animSvg).toContain('stroke-dashoffset="1"');
    }
  });

  it("applies all 41 accessories, 3-piece combos, swaps, and clean removals through the outfit bus", () => {
    const seen: AccessoryAction[] = [];
    const off = subscribeTraitOutfit((action) => { seen.push(action); });
    try {
      for (const acc of ACCESSORIES) {
        const next = applyTraitAccessoryAction({ kind: "equip", items: [acc.id], selfChosen: false });
        expect(next[acc.cat]).toBe(acc.id);
      }
      const combo = applyTraitAccessoryAction({
        kind: "equip",
        items: ["loupe-watchmaker", "crown-goal", "tool-compass"],
        selfChosen: false,
      });
      expect(combo).toEqual({ eyes: "loupe-watchmaker", head: "crown-goal", hand: "tool-compass" });

      const cleared = applyTraitAccessoryAction({ kind: "remove", categories: ["eyes", "head", "hand"] });
      expect(cleared).toEqual({ eyes: null, head: null, hand: null });
      expect(seen.length).toBe(ACCESSORIES.length + 2);
    } finally {
      off();
    }
  });

  it("changes look unlimited times in a row on repeated & follow-up requests without ever refusing", () => {
    const sequence = [
      "stylise-toi",
      "change ton look",
      "rechange",
      "encore",
      "un autre style",
      "change de chapeau",
      "change de chapeau",
      "stylise-toi",
      "switch it up",
    ];
    let prevJson = JSON.stringify(getTraitOutfit());
    for (const prompt of sequence) {
      const intent = classifyDesktopPrompt(prompt, "fr");
      expect(intent.kind).toBe("accessory");
      if (intent.kind === "accessory") {
        const next = applyTraitAccessoryAction(intent.action);
        const nextJson = JSON.stringify(next);
        expect(nextJson).not.toBe(prevJson);
        prevJson = nextJson;
      }
    }
    // When naked, generic "encore" must NOT hallucinate an outfit
    resetTraitOutfit();
    expect(classifyDesktopPrompt("encore", "fr").kind).not.toBe("accessory");
  });
});
